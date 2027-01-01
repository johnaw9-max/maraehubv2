import React, { useState, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import { supabase } from '../lib/supabase';
import { INCOME_CATEGORIES, EXPENSE_CATEGORIES } from '../lib/financeCategories';
import { syncEntryForAmountChange, voidAllEntriesForRow, postTransferEntry } from '../lib/glPosting';
import { logAudit } from '../lib/audit';
import { computeAccountBalance, addDaysStr } from '../lib/bankAccountBalance';

// ─── HELPERS ─────────────────────────────────────────────────────────────────

function fmt(d) {
  if (!d) return '—';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtMoney(n) {
  const abs = Math.abs(n);
  return `$${abs.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const DATE_FORMATS = [
  { key: 'DD/MM/YYYY', label: 'DD/MM/YYYY — NZ, AU, UK banks' },
  { key: 'MM/DD/YYYY', label: 'MM/DD/YYYY — US banks' },
  { key: 'YYYY-MM-DD', label: 'YYYY-MM-DD — ISO' },
];

const EMPTY_MAPPING = {
  descriptionColumn: '', dateColumn: '', dateFormat: 'DD/MM/YYYY',
  amountMode: 'single', amountColumn: '', debitColumn: '', creditColumn: '',
};

function parseAmount(raw) {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) { negative = true; s = s.slice(1, -1); }
  s = s.replace(/[^0-9.-]/g, '');
  if (!s || s === '-') return null;
  const n = parseFloat(s);
  if (isNaN(n)) return null;
  return negative ? -Math.abs(n) : n;
}

function parseDate(raw, format) {
  if (!raw) return null;
  const parts = String(raw).trim().split(/[/-]/).map(p => p.trim());
  if (parts.length !== 3) return null;
  let y, m, d;
  if (format === 'YYYY-MM-DD') { [y, m, d] = parts; }
  else if (format === 'MM/DD/YYYY') { [m, d, y] = parts; }
  else { [d, m, y] = parts; }
  if (y.length === 2) y = String(2000 + parseInt(y, 10));
  const yNum = parseInt(y, 10), mNum = parseInt(m, 10), dNum = parseInt(d, 10);
  if (!yNum || !mNum || !dNum || mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return null;
  return `${yNum}-${String(mNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
}

// Reads the file's own column names and sample values and sets everything up,
// the way Xero does, so the trustee does not have to map anything. Returns null
// when it cannot be sure, and the normal mapping screen is used instead.
function detectMapping(headers, rows) {
  const norm = h => String(h).toLowerCase().trim();
  const find = (test) => headers.find(h => test(norm(h)));
  const dateColumn = find(h => h === 'date') || find(h => h === 'transaction date') || find(h => h.includes('date') && !h.includes('process') && !h.includes('post'));
  let amountColumn = find(h => h === 'amount') || find(h => /^(transaction )?amount\b/.test(h));
  let debitColumn = '', creditColumn = '';
  let amountMode = 'single';
  if (!amountColumn) {
    debitColumn = find(h => /^(debit|withdrawal|money out|paid out)/.test(h)) || '';
    creditColumn = find(h => /^(credit|deposit|money in|paid in)/.test(h)) || '';
    if (debitColumn && creditColumn) amountMode = 'debitCredit';
    else return null;
  }
  const wanted = ['payee', 'particulars', 'reference', 'description', 'details', 'narrative', 'memo', 'transaction details'];
  const descriptionColumns = wanted.map(w => headers.find(h => norm(h) === w)).filter(Boolean);
  if (!dateColumn || descriptionColumns.length === 0) return null;

  const samples = rows.slice(0, 25).map(r => String(r[dateColumn] || '').trim()).filter(Boolean);
  if (samples.length === 0) return null;
  const partsOf = v => v.split(/[/-]/).map(x => parseInt(x, 10));
  let dateFormat = 'DD/MM/YYYY';
  if (samples.every(v => /^\d{4}-\d{1,2}-\d{1,2}$/.test(v))) dateFormat = 'YYYY-MM-DD';
  else if (samples.some(v => partsOf(v)[1] > 12)) dateFormat = 'MM/DD/YYYY';
  if (!samples.every(v => parseDate(v, dateFormat))) return null;

  const mapping = {
    descriptionColumn: descriptionColumns[0], descriptionColumns,
    dateColumn, dateFormat, amountMode,
    amountColumn: amountColumn || '', debitColumn, creditColumn,
  };
  const good = rows.slice(0, 25).some(r => {
    if (amountMode === 'single') return parseAmount(r[amountColumn]) != null;
    return parseAmount(r[debitColumn]) != null || parseAmount(r[creditColumn]) != null;
  });
  return good ? mapping : null;
}

// Bank text with the numbers and punctuation taken out, so "ODC RATES 5770"
// and "ODC RATES 6737" count as the same payee next time.
function learnKey(text) {
  const k = String(text || '').toLowerCase().replace(/[0-9]+/g, ' ').replace(/[^a-z\u00C0-\u024F]+/g, ' ').replace(/\s+/g, ' ').trim();
  return k.length >= 4 ? k : '';
}

function mappingUsable(m, headers) {
  if (!m || !m.dateColumn || !m.descriptionColumn) return false;
  if (m.descriptionColumn === m.dateColumn) return false;
  if (!headers.includes(m.dateColumn) || !headers.includes(m.descriptionColumn)) return false;
  if (m.amountMode === 'debitCredit') return headers.includes(m.debitColumn) && headers.includes(m.creditColumn);
  return headers.includes(m.amountColumn);
}

// ─── SECTION HEADER (matches FinanceManager.js) ─────────────────────────────

function SectionHeader({ icon, title, count }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
      <span style={{ fontSize: 18 }}>{icon}</span>
      <span style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600, color: 'var(--brand)' }}>{title}</span>
      {count !== undefined && (
        <span style={{ fontSize: 12, background: 'var(--brand)', color: '#fff', borderRadius: 20, padding: '1px 9px', fontWeight: 600 }}>{count}</span>
      )}
    </div>
  );
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export default function BankReconciliation() {
  const fileRef = useRef();

  const [file, setFile] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [rawRows, setRawRows] = useState([]);
  const [parseError, setParseError] = useState('');

  const [settingsId, setSettingsId] = useState(null);
  const [savedMapping, setSavedMapping] = useState(null);

  const [mapping, setMapping] = useState(EMPTY_MAPPING);
  const [mappingConfirmed, setMappingConfirmed] = useState(false);
  const [showConfirmBar, setShowConfirmBar] = useState(false);
  const [mappingMismatch, setMappingMismatch] = useState(false);
  const [mappingError, setMappingError] = useState('');
  const [savingMapping, setSavingMapping] = useState(false);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [results, setResults] = useState(null);

  // "Add to Finance" — per-row draft state for the bank-only list, keyed by index
  const [rowDrafts, setRowDrafts] = useState({});
  const [addingKeys, setAddingKeys] = useState(new Set());
  const [justAddedKeys, setJustAddedKeys] = useState(new Set());
  const [removedKeys, setRemovedKeys] = useState(new Set());
  const [rowAddErrors, setRowAddErrors] = useState({});
  const [manualMatches, setManualMatches] = useState({});
  const [transferKeys, setTransferKeys] = useState({});
  const [detailsOpen, setDetailsOpen] = useState({});
  const [undoingKeys, setUndoingKeys] = useState(new Set());
  const [bulkRunning, setBulkRunning] = useState(false);
  const [stmtBalance, setStmtBalance] = useState('');
  const [bankAccounts, setBankAccounts] = useState([]);
  const [accountsAvailable, setAccountsAvailable] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [newAcct, setNewAcct] = useState({ name: '', opening: '', date: '' });
  const [acctError, setAcctError] = useState('');
  const [gstRegistered, setGstRegistered] = useState(false);
  const [booksBalance, setBooksBalance] = useState(null);
  const [cardTab, setCardTab] = useState({});
  const [matchSearch, setMatchSearch] = useState({});
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all');
  const [addedRefs, setAddedRefs] = useState({});

  // Save / resume / history
  const [activeFilename, setActiveFilename] = useState('');
  const [savingReconciliation, setSavingReconciliation] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedAt, setSavedAt] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [resumingId, setResumingId] = useState(null);
  const [resumeError, setResumeError] = useState('');

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('marae_settings').select('id, bank_csv_mapping, gst_registered').limit(1).single();
      if (data) {
        setSettingsId(data.id);
        setGstRegistered(data.gst_registered === true);
        if (data.bank_csv_mapping) setSavedMapping(data.bank_csv_mapping);
      }
    })();
  }, []);

  useEffect(() => { fetchHistory(); loadAccounts(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Bank accounts are optional. If this marae's database does not have them
  // yet, the screen works exactly as before.
  async function loadAccounts(selectId) {
    const { data, error } = await supabase.from('bank_accounts').select('id, name, opening_balance, opening_date, gl_account_id').eq('archived', false).order('name');
    if (error) { setAccountsAvailable(false); setBankAccounts([]); return; }
    setAccountsAvailable(true);
    setBankAccounts(data || []);
    if (selectId) { setAccountId(selectId); return; }
    if ((data || []).length === 1) setAccountId(data[0].id);
  }

  // Each bank account gets its own ledger account, Xero style. The first two
  // use the existing Bank - Cheque (600) and Bank - Savings (610); more get a
  // new account in the 600s. Returns null if the ledger is not set up, and the
  // bank account then works as before, on the main bank account.
  async function pickLedgerAccountForBank(name) {
    try {
      const { data: used } = await supabase.from('bank_accounts').select('gl_account_id').not('gl_account_id', 'is', null);
      const usedIds = new Set((used || []).map(r => r.gl_account_id));
      const { data: accts } = await supabase.from('gl_accounts').select('id, code').gte('code', 600).lte('code', 619);
      const byCode = new Map((accts || []).map(a => [a.code, a]));
      const order = [600, 610, 601, 602, 603, 604, 605, 606, 607, 608, 609, 611, 612, 613, 614, 615, 616, 617, 618, 619];
      for (const code of order) {
        const a = byCode.get(code);
        if (a && usedIds.has(a.id)) continue;
        if (a) return a.id;
        const { data: made, error } = await supabase.from('gl_accounts')
          .insert({ code, name: `Bank - ${name}`, account_type: 'Asset', normal_balance: 'Debit' }).select('id').single();
        if (!error && made) return made.id;
      }
    } catch (e) { /* ledger not set up */ }
    return null;
  }

  async function addBankAccount() {
    const name = newAcct.name.trim();
    if (!name) { setAcctError('Give the account a name.'); return; }
    const opening = newAcct.opening.trim() === '' ? 0 : parseFloat(newAcct.opening.replace(/[^0-9.-]/g, ''));
    if (isNaN(opening)) { setAcctError('The opening balance must be a number.'); return; }
    const glId = await pickLedgerAccountForBank(name);
    const { data, error } = await supabase.from('bank_accounts')
      .insert({ name, opening_balance: opening, opening_date: newAcct.date || null, ...(glId ? { gl_account_id: glId } : {}) }).select('id').single();
    if (error) { setAcctError(error.message); return; }
    setAcctError(''); setShowAddAccount(false); setNewAcct({ name: '', opening: '', date: '' });
    await loadAccounts(data.id);
  }

  async function fetchHistory() {
    setHistoryLoading(true);
    const { data } = await supabase
      .from('bank_reconciliations')
      .select('id, filename, statement_start_date, statement_end_date, reconciled_by, reconciled_at, matched_count, added_count, unresolved_count')
      .order('reconciled_at', { ascending: false });
    setHistory(data || []);
    setHistoryLoading(false);
  }

  // A valid saved mapping gets a one-line yes/no confirmation, never a silent
  // pre-fill. Anything else (no saved mapping, or it doesn't fit this file)
  // gets a completely blank form — nothing pre-filled for a trustee to forget
  // to check.
  function handleFile(f) {
    if (!f) return;
    setFile(f);
    setActiveFilename(f.name);
    setParseError('');
    setResults(null);
    setRunError('');
    setMappingConfirmed(false);
    setSaveError(''); setSavedAt(null);
    Papa.parse(f, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const hdrs = res.meta.fields || [];
        setHeaders(hdrs);
        setRawRows(res.data || []);
        const detected = detectMapping(hdrs, res.data || []);
        if (detected) {
          setMapping(detected);
          setShowConfirmBar(false);
          setMappingMismatch(false);
          setMappingConfirmed(true);
          runReconciliation({ rows: res.data || [], map: detected });
        } else if (savedMapping && mappingUsable(savedMapping, hdrs)) {
          setMapping(savedMapping);
          setShowConfirmBar(true);
          setMappingMismatch(false);
        } else {
          setMapping(EMPTY_MAPPING);
          setShowConfirmBar(false);
          setMappingMismatch(!!savedMapping);
        }
      },
      error: (err) => setParseError(err.message || 'Could not read this file.'),
    });
  }

  function acceptSavedMapping() {
    setShowConfirmBar(false);
    setMappingConfirmed(true);
    runReconciliation({ rows: rawRows, map: mapping });
  }

  function rejectSavedMapping() {
    setMapping(EMPTY_MAPPING);
    setShowConfirmBar(false);
  }

  async function handleConfirmMapping() {
    if (!mapping.dateColumn || !mapping.descriptionColumn) { setMappingError('Pick a Date column and a Description column.'); return; }
    if (mapping.amountMode === 'single' && !mapping.amountColumn) { setMappingError('Pick an Amount column.'); return; }
    if (mapping.amountMode === 'debitCredit' && (!mapping.debitColumn || !mapping.creditColumn)) { setMappingError('Pick both a Debit column and a Credit column.'); return; }
    setSavingMapping(true); setMappingError('');
    const payload = { bank_csv_mapping: mapping, updated_at: new Date().toISOString() };
    const { data, error } = settingsId
      ? await supabase.from('marae_settings').update(payload).eq('id', settingsId).select('id').single()
      : await supabase.from('marae_settings').insert(payload).select('id').single();
    if (error) { setMappingError(error.message); setSavingMapping(false); return; }
    if (!settingsId && data) setSettingsId(data.id);
    setSavedMapping(mapping);
    setMappingMismatch(false);
    setMappingConfirmed(true);
    setSavingMapping(false);
    runReconciliation({ rows: rawRows, map: mapping });
  }

  function changeMapping() {
    setMapping(EMPTY_MAPPING);
    setMappingConfirmed(false);
    setShowConfirmBar(false);
    setResults(null);
    setRunError('');
  }

  function normalizeRows(rows = rawRows, m = mapping) {
    const normalized = [];
    const unparsed = [];
    rows.forEach((row, i) => {
      const date = parseDate(row[m.dateColumn], m.dateFormat);
      let amount;
      if (m.amountMode === 'debitCredit') {
        const debit = parseAmount(row[m.debitColumn]);
        const credit = parseAmount(row[m.creditColumn]);
        amount = (credit ? Math.abs(credit) : 0) - (debit ? Math.abs(debit) : 0);
        if (!debit && !credit) amount = null;
      } else {
        amount = parseAmount(row[m.amountColumn]);
      }
      const description = (m.descriptionColumns && m.descriptionColumns.length
        ? m.descriptionColumns.map(c => (row[c] || '').toString().trim()).filter(Boolean).join(' · ')
        : (row[m.descriptionColumn] || '').toString().trim());
      if (!date || amount == null || amount === 0) {
        unparsed.push({ rowIndex: i, description, reason: !date ? 'Could not read date' : amount == null ? 'Could not read amount' : 'Zero amount' });
      } else {
        normalized.push({ date, amount, description });
      }
    });
    return { normalized, unparsed };
  }

  async function runReconciliation(override) {
    if (!override && !mappingConfirmed) return;
    setRunning(true); setRunError(''); setResults(null);
    setRowDrafts({}); setAddingKeys(new Set()); setJustAddedKeys(new Set()); setRemovedKeys(new Set()); setRowAddErrors({});
    setManualMatches({}); setCardTab({}); setMatchSearch({}); setSearch(''); setFilterMode('all'); setTransferKeys({}); setDetailsOpen({}); setUndoingKeys(new Set()); setStmtBalance(''); setBooksBalance(null);
    setAddedRefs({}); setSaveError(''); setSavedAt(null);
    const { normalized, unparsed } = override ? normalizeRows(override.rows, override.map) : normalizeRows();
    if (normalized.length === 0) {
      setRunError('No rows could be read with this mapping — check your column and date-format selections.');
      setRunning(false);
      return;
    }
    const sortedDates = normalized.map(r => r.date).sort();
    const minDate = sortedDates[0], maxDate = sortedDates[sortedDates.length - 1];

    const acctFilter = accountId ? `bank_account_id.is.null,bank_account_id.eq.${accountId}` : null;
    let incQ = supabase.from('finance_income').select('*').gte('date', minDate).lte('date', maxDate);
    let expQ = supabase.from('finance_expenses').select('*').gte('date', minDate).lte('date', maxDate);
    if (acctFilter) { incQ = incQ.or(acctFilter); expQ = expQ.or(acctFilter); }
    const [incRes, expRes] = await Promise.all([incQ, expQ]);
    if (incRes.error || expRes.error) {
      setRunError((incRes.error || expRes.error).message);
      setRunning(false);
      return;
    }

    const incomePool = (incRes.data || []).map(r => ({ ...r, _claimed: false }));
    const expensePool = (expRes.data || []).map(r => ({ ...r, _claimed: false }));

    const matched = [];
    const bankOnly = [];
    normalized.forEach(txn => {
      const cents = Math.round(Math.abs(txn.amount) * 100);
      const pool = txn.amount > 0 ? incomePool : expensePool;
      const hit = pool.find(r => !r._claimed && r.date === txn.date && Math.round(parseFloat(r.amount || 0) * 100) === cents);
      if (hit) { hit._claimed = true; matched.push({ bank: txn, book: hit }); }
      else bankOnly.push(txn);
    });

    const booksOnly = [
      ...incomePool.filter(r => !r._claimed).map(r => ({ ...r, _kind: 'income' })),
      ...expensePool.filter(r => !r._claimed).map(r => ({ ...r, _kind: 'expense' })),
    ];

    // Learn from earlier transactions: the same bank text, or the same payee
    // name, gets the same Who / What / Why filled in. The trustee still checks
    // each line and presses OK. A failed lookup just means no suggestions.
    const learn = { income: { byText: {}, names: [] }, expense: { byText: {}, names: [] } };
    try {
      const [hInc, hExp] = await Promise.all([
        supabase.from('finance_income').select('reference,category,description,payer,date').order('date', { ascending: false }).limit(1000),
        supabase.from('finance_expenses').select('reference,category,description,payee,date').order('date', { ascending: false }).limit(1000),
      ]);
      const feed = (rows, kind, nameField) => (rows || []).forEach(r => {
        const who = r[nameField] || '';
        const k = learnKey(r.reference);
        if (k && !learn[kind].byText[k]) learn[kind].byText[k] = { who, category: r.category, why: r.description || '' };
        const nk = learnKey(who);
        if (nk && !learn[kind].names.some(n => n.key === nk)) learn[kind].names.push({ key: nk, who, category: r.category, why: r.description || '' });
      });
      if (!hInc.error) feed(hInc.data, 'income', 'payer');
      if (!hExp.error) feed(hExp.data, 'expense', 'payee');
    } catch (e) { /* no suggestions */ }

    const initialDrafts = {};
    bankOnly.forEach((t, i) => {
      const kind = t.amount >= 0 ? 'income' : 'expense';
      const key = learnKey(t.description);
      if (!key) return;
      let hit = learn[kind].byText[key];
      let from = 'text';
      if (!hit) {
        let best = null;
        learn[kind].names.forEach(n => { if (key.includes(n.key) && (!best || n.key.length > best.key.length)) best = n; });
        if (best) { hit = best; from = 'name'; }
      }
      if (!hit) return;
      const cats = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
      initialDrafts[i] = { kind, category: cats.includes(hit.category) ? hit.category : 'Other', who: hit.who || '', why: hit.why || '', note: '', gst: 'none', suggested: true, from };
    });
    setRowDrafts(initialDrafts);

    setResults({ matched, bankOnly, booksOnly, unparsed, minDate, maxDate });
    setRunning(false);
    loadBooksBalance(maxDate, accountId);
  }

  // Balance in MaraeHub at the statement end date: this financial year's
  // opening balance plus confirmed income minus paid expenses to that date
  // (same sum the Finance tab uses for its balance check).
  async function loadBooksBalance(endDate, acctId) {
    try {
      if (acctId) {
        const acct = bankAccounts.find(a => a.id === acctId);
        const { data: a } = acct ? { data: acct } : await supabase.from('bank_accounts').select('id, name, opening_balance, opening_date, gl_account_id').eq('id', acctId).maybeSingle();
        if (!a) { setBooksBalance(null); return; }
        const [inc, exp, tr] = await Promise.all([
          supabase.from('finance_income').select('amount, date').eq('status', 'Confirmed').eq('bank_account_id', acctId).lte('date', endDate),
          supabase.from('finance_expenses').select('amount, date').eq('status', 'Paid').eq('bank_account_id', acctId).lte('date', endDate),
          supabase.from('bank_transfers').select('amount, transfer_date, from_account_id, to_account_id').or(`from_account_id.eq.${acctId},to_account_id.eq.${acctId}`).lte('transfer_date', endDate),
        ]);
        const total = computeAccountBalance({ accountId: acctId, openingBalance: a.opening_balance, openingDate: a.opening_date, endDate, income: inc.data || [], expenses: exp.data || [], transfers: tr.data || [] });
        // What the general ledger shows for this bank account (its own ledger
        // account), so a difference between Finance and the ledger is visible.
        let ledger = null;
        if (a.gl_account_id) {
          const { data: ln } = await supabase.from('gl_journal_lines')
            .select('debit, credit, gl_journal_entries!inner(entry_date)')
            .eq('account_id', a.gl_account_id).lte('gl_journal_entries.entry_date', endDate);
          if (ln) ledger = Math.round(((parseFloat(a.opening_balance) || 0) + ln.reduce((x, l) => x + parseFloat(l.debit || 0) - parseFloat(l.credit || 0), 0)) * 100) / 100;
        }
        setBooksBalance({ perAccount: true, hasOpening: true, endDate, total, ledger });
        return;
      }
      const d = new Date(endDate + 'T12:00:00');
      const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
      const from = `${fy}-04-01`;
      const [ob, inc, exp] = await Promise.all([
        supabase.from('finance_opening_balances').select('opening_balance').eq('financial_year', fy).maybeSingle(),
        supabase.from('finance_income').select('amount').eq('status', 'Confirmed').gte('date', from).lte('date', endDate),
        supabase.from('finance_expenses').select('amount').eq('status', 'Paid').gte('date', from).lte('date', endDate),
      ]);
      const sum = rows => (rows || []).reduce((a, r) => a + parseFloat(r.amount || 0), 0);
      const opening = ob.data ? parseFloat(ob.data.opening_balance || 0) : null;
      setBooksBalance({ fy, hasOpening: opening != null, total: (opening || 0) + sum(inc.data) - sum(exp.data), endDate });
    } catch (e) { setBooksBalance(null); }
  }

  function getDraft(i, t) {
    return rowDrafts[i] || { kind: t.amount >= 0 ? 'income' : 'expense', category: 'Other', who: '', why: '', note: '', gst: 'none', ref: '', splits: null, transferTo: '' };
  }

  function setDraft(i, t, patch) {
    setRowDrafts(prev => ({ ...prev, [i]: { ...getDraft(i, t), ...patch } }));
  }

  async function addBankRowToFinance(i, t) {
    const draft = getDraft(i, t);
    setAddingKeys(prev => new Set(prev).add(i));
    setRowAddErrors(prev => ({ ...prev, [i]: '' }));
    const table = draft.kind === 'income' ? 'finance_income' : 'finance_expenses';
    const who = (draft.who || '').trim();
    const why = (draft.why || '').trim();
    const payload = {
      date: t.date,
      description: why || t.description || '(no description)',
      amount: Math.abs(t.amount),
      category: draft.category,
      status: draft.kind === 'income' ? 'Confirmed' : 'Paid',
      reference: (draft.ref || '').trim() || t.description || null,
      ...(accountId ? { bank_account_id: accountId } : {}),
      notes: (draft.note || '').trim() ? `Added from bank reconciliation. ${(draft.note || '').trim()}` : 'Added from bank reconciliation',
      ...(draft.gst === 'incl' ? { gst_amount: Math.round(Math.abs(t.amount) * 3 / 23 * 100) / 100 } : {}),
      ...(who ? (draft.kind === 'income' ? { payer: who } : { payee: who }) : {}),
    };
    const { data, error } = await supabase.from(table).insert(payload).select('id').single();
    setAddingKeys(prev => { const s = new Set(prev); s.delete(i); return s; });
    if (error) {
      setRowAddErrors(prev => ({ ...prev, [i]: error.message }));
      return;
    }
    if (data) {
      await syncEntryForAmountChange({ ...payload, id: data.id }, draft.kind === 'income' ? 'income' : 'expense');
      setAddedRefs(prev => ({ ...prev, [i]: { table, id: data.id, ids: [data.id] } }));
    }
    setJustAddedKeys(prev => new Set(prev).add(i));
  }

  // Split one bank line across several categories. The parts must add up to
  // the bank amount exactly.
  async function addSplitToFinance(i, t) {
    const draft = getDraft(i, t);
    const parts = (draft.splits || []).filter(p => p.amount !== '' && p.amount != null);
    const cents = Math.round(Math.abs(t.amount) * 100);
    const partCents = parts.map(p => Math.round(parseFloat(p.amount) * 100));
    if (parts.length < 2 || partCents.some(c => !(c > 0)) || partCents.reduce((a, c) => a + c, 0) !== cents) {
      setRowAddErrors(prev => ({ ...prev, [i]: `The parts must add up to ${fmtMoney(t.amount)}.` }));
      return;
    }
    setAddingKeys(prev => new Set(prev).add(i));
    setRowAddErrors(prev => ({ ...prev, [i]: '' }));
    const table = draft.kind === 'income' ? 'finance_income' : 'finance_expenses';
    const who = (draft.who || '').trim();
    const ids = [];
    for (let k = 0; k < parts.length; k++) {
      const payload = {
        date: t.date,
        description: (parts[k].why || '').trim() || t.description || '(no description)',
        amount: partCents[k] / 100,
        category: parts[k].category || 'Other',
        status: draft.kind === 'income' ? 'Confirmed' : 'Paid',
        reference: t.description || null,
        ...(accountId ? { bank_account_id: accountId } : {}),
        notes: `Added from bank reconciliation (split ${k + 1} of ${parts.length})`,
        ...(who ? (draft.kind === 'income' ? { payer: who } : { payee: who }) : {}),
      };
      const { data, error } = await supabase.from(table).insert(payload).select('id').single();
      if (error) {
        setRowAddErrors(prev => ({ ...prev, [i]: `${error.message}${ids.length ? ' — earlier parts were added; use Undo.' : ''}` }));
        if (ids.length) setAddedRefs(prev => ({ ...prev, [i]: { table, id: ids[0], ids } }));
        setAddingKeys(prev => { const x = new Set(prev); x.delete(i); return x; });
        return;
      }
      ids.push(data.id);
      await syncEntryForAmountChange({ ...payload, id: data.id }, draft.kind === 'income' ? 'income' : 'expense');
    }
    setAddedRefs(prev => ({ ...prev, [i]: { table, id: ids[0], ids } }));
    setAddingKeys(prev => { const x = new Set(prev); x.delete(i); return x; });
    setJustAddedKeys(prev => new Set(prev).add(i));
  }

  // Undo an OK: voids the journal entries and deletes the Finance records
  // that this line created, the same way Finance deletes a record.
  async function undoAdded(i) {
    const ref = addedRefs[i];
    setUndoingKeys(prev => new Set(prev).add(i));
    if (ref) {
      for (const id of (ref.ids || [ref.id])) {
        const { data: row } = await supabase.from(ref.table).select('entity_id, description, amount').eq('id', id).maybeSingle();
        await voidAllEntriesForRow(ref.table, id, 'Undone from bank reconciliation');
        await supabase.from(ref.table).delete().eq('id', id);
        logAudit({
          entityId: row?.entity_id,
          action: 'delete',
          resourceType: ref.table === 'finance_income' ? 'finance_income' : 'finance_receipt',
          resourceId: id,
          resourceName: row?.description,
          metadata: { amount: row?.amount, source: 'bank reconciliation undo' },
        });
      }
    }
    setJustAddedKeys(prev => { const x = new Set(prev); x.delete(i); return x; });
    setRemovedKeys(prev => { const x = new Set(prev); x.delete(i); return x; });
    setAddedRefs(prev => { const x = { ...prev }; delete x[i]; return x; });
    setUndoingKeys(prev => { const x = new Set(prev); x.delete(i); return x; });
  }

  // A transfer between two of the marae's own accounts. The second statement
  // shows the other half of the same transfer, so it is matched to the first
  // instead of being counted twice.
  async function markTransfer(i, t, otherId, otherName) {
    setRowAddErrors(prev => ({ ...prev, [i]: '' }));
    if (!accountId || !otherId) {
      setTransferKeys(prev => ({ ...prev, [i]: { account: otherName || '' } }));
      return;
    }
    const amount = Math.abs(t.amount);
    const from = t.amount < 0 ? accountId : otherId;
    const to = t.amount < 0 ? otherId : accountId;
    const { data: found, error: findErr } = await supabase.from('bank_transfers').select('id')
      .eq('amount', amount).eq('from_account_id', from).eq('to_account_id', to)
      .gte('transfer_date', addDaysStr(t.date, -3)).lte('transfer_date', addDaysStr(t.date, 3)).limit(1);
    if (findErr) { setRowAddErrors(prev => ({ ...prev, [i]: findErr.message })); return; }
    if (found && found.length) {
      setTransferKeys(prev => ({ ...prev, [i]: { account: otherName, transferId: found[0].id, created: false } }));
      return;
    }
    const { data, error } = await supabase.from('bank_transfers')
      .insert({ transfer_date: t.date, amount, from_account_id: from, to_account_id: to, description: t.description || null })
      .select('id').single();
    if (error) { setRowAddErrors(prev => ({ ...prev, [i]: error.message })); return; }
    await postTransferEntry({ id: data.id, date: t.date, amount, fromBankAccountId: from, toBankAccountId: to, description: t.description });
    setTransferKeys(prev => ({ ...prev, [i]: { account: otherName, transferId: data.id, created: true } }));
  }

  async function undoTransfer(i) {
    const k = transferKeys[i];
    if (k && k.created && k.transferId) {
      await voidAllEntriesForRow('bank_transfers', k.transferId, 'Transfer undone from bank reconciliation');
      await supabase.from('bank_transfers').delete().eq('id', k.transferId);
    }
    setTransferKeys(prev => { const x = { ...prev }; delete x[i]; return x; });
  }

  async function bulkOkSuggested() {
    if (!results) return;
    const targets = results.bankOnly
      .map((t, i) => ({ t, i }))
      .filter(({ i }) => rowDrafts[i] && rowDrafts[i].suggested && !removedKeys.has(i) && !justAddedKeys.has(i) && !manualMatches[i] && !transferKeys[i]);
    if (targets.length === 0) return;
    if (!window.confirm(`Add ${targets.length} line${targets.length !== 1 ? 's' : ''} to Finance using the filled-in details? You can undo each one.`)) return;
    setBulkRunning(true);
    for (const { t, i } of targets) { await addBankRowToFinance(i, t); }
    setBulkRunning(false);
  }

  async function getCurrentUserName() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 'Unknown';
    const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', user.id).single();
    return profile?.full_name || user.email || 'Unknown';
  }

  function buildRowsSnapshot() {
    if (!results) return [];
    const rows = [];
    results.matched.forEach(({ bank, book }) => {
      rows.push({
        group: 'matched',
        date: bank.date, amount: bank.amount, description: bank.description,
        bookTable: bank.amount > 0 ? 'finance_income' : 'finance_expenses',
        bookId: book.id,
      });
    });
    results.bankOnly.forEach((t, i) => {
      if (transferKeys[i]) {
        rows.push({ group: 'transfer', date: t.date, amount: t.amount, description: t.description, account: transferKeys[i].account || '', transferId: transferKeys[i].transferId || null, created: !!transferKeys[i].created });
        return;
      }
      if (manualMatches[i]) {
        rows.push({
          group: 'matched',
          date: t.date, amount: t.amount, description: t.description,
          bookTable: t.amount > 0 ? 'finance_income' : 'finance_expenses',
          bookId: manualMatches[i].id,
        });
        return;
      }
      const added = removedKeys.has(i) || justAddedKeys.has(i);
      const draft = getDraft(i, t);
      rows.push({
        group: 'bank_only',
        date: t.date, amount: t.amount, description: t.description,
        added,
        addedTo: addedRefs[i] || null,
        draft: { kind: draft.kind, category: draft.category, who: draft.who || '', why: draft.why || '', ref: draft.ref || '' },
      });
    });
    const manualBookIds = new Set(Object.values(manualMatches).map(b => b.id));
    results.booksOnly.filter(r => !manualBookIds.has(r.id)).forEach(r => {
      rows.push({
        group: 'books_only',
        date: r.date, amount: parseFloat(r.amount || 0), description: r.description,
        category: r.category, kind: r._kind, payee: r.payee || null,
      });
    });
    if (String(stmtBalance).trim() !== '') rows.push({ group: 'balance', statementBalance: String(stmtBalance).trim() });
    if (accountId) rows.push({ group: 'account', id: accountId, name: (bankAccounts.find(a => a.id === accountId) || {}).name || '' });
    results.unparsed.forEach(u => {
      rows.push({ group: 'unparsed', description: u.description, reason: u.reason });
    });
    return rows;
  }

  async function saveReconciliation() {
    if (!results) return;
    setSavingReconciliation(true); setSaveError('');
    const rows = buildRowsSnapshot();
    const bankOnlyRows = rows.filter(r => r.group === 'bank_only');
    const matchedCount = rows.filter(r => r.group === 'matched').length;
    const addedCount = bankOnlyRows.filter(r => r.added).length;
    const unresolvedCount = bankOnlyRows.filter(r => !r.added).length;
    const reconciledBy = await getCurrentUserName();
    const payload = {
      filename: activeFilename || 'Untitled statement',
      statement_start_date: results.minDate,
      statement_end_date: results.maxDate,
      reconciled_by: reconciledBy,
      reconciled_at: new Date().toISOString(),
      matched_count: matchedCount,
      added_count: addedCount,
      unresolved_count: unresolvedCount,
      rows,
    };
    const { error } = await supabase
      .from('bank_reconciliations')
      .upsert(payload, { onConflict: 'filename,statement_start_date,statement_end_date' });
    if (!error && accountId) {
      // Matching a bank line ties the Finance record to this account, as Xero does.
      const idsOf = table => rows.filter(r => r.group === 'matched' && r.bookTable === table && r.bookId).map(r => r.bookId);
      const incIds = idsOf('finance_income');
      const expIds = idsOf('finance_expenses');
      const stamp = async (table, ids, module) => {
        if (!ids.length) return;
        const { data: changed } = await supabase.from(table).update({ bank_account_id: accountId }).in('id', ids).is('bank_account_id', null).select('*');
        // Move the ledger posting onto this account's own ledger account.
        for (const r of changed || []) await syncEntryForAmountChange(r, module);
      };
      await stamp('finance_income', incIds, 'income');
      await stamp('finance_expenses', expIds, 'expense');
    }
    setSavingReconciliation(false);
    if (error) { setSaveError(error.message); return; }
    setSavedAt(new Date());
    fetchHistory();
  }

  // `history` only carries the lightweight list columns (no `rows`, which can
  // be sizeable jsonb) — fetch the full record, including `rows`, at the
  // moment it's actually opened rather than bloating every list load.
  async function resumeReconciliation(record) {
    setResumingId(record.id);
    setResumeError('');
    const { data: full, error } = await supabase
      .from('bank_reconciliations')
      .select('*')
      .eq('id', record.id)
      .single();
    setResumingId(null);
    if (error || !full) {
      setResumeError(error?.message || 'Could not load this reconciliation.');
      return;
    }

    const savedRows = full.rows || [];
    const matched = savedRows.filter(r => r.group === 'matched').map(r => ({
      bank: { date: r.date, amount: r.amount, description: r.description },
      book: { id: r.bookId },
    }));
    const bankOnlyRows = savedRows.filter(r => r.group === 'bank_only');
    const transferRows = savedRows.filter(r => r.group === 'transfer');
    const bankOnly = [...bankOnlyRows, ...transferRows].map(r => ({ date: r.date, amount: r.amount, description: r.description }));
    const newTransfers = {};
    transferRows.forEach((r, j) => { newTransfers[bankOnlyRows.length + j] = { account: r.account || '', transferId: r.transferId || null, created: !!r.created }; });
    const balRow = savedRows.find(r => r.group === 'balance');
    const acctRow = savedRows.find(r => r.group === 'account');
    const booksOnly = savedRows.filter(r => r.group === 'books_only').map(r => ({
      date: r.date, amount: r.amount, description: r.description, category: r.category, _kind: r.kind, payee: r.payee,
    }));
    const unparsed = savedRows.filter(r => r.group === 'unparsed').map(r => ({ description: r.description, reason: r.reason }));

    const newJustAdded = new Set();
    const newDrafts = {};
    const newRefs = {};
    bankOnlyRows.forEach((r, i) => {
      if (r.added) newJustAdded.add(i);
      if (r.draft) newDrafts[i] = r.draft;
      if (r.addedTo) newRefs[i] = r.addedTo;
    });

    setResults({ matched, bankOnly, booksOnly, unparsed, minDate: full.statement_start_date, maxDate: full.statement_end_date });
    setRemovedKeys(new Set());
    setJustAddedKeys(newJustAdded);
    setRowDrafts(newDrafts);
    setAddedRefs(newRefs);
    setAddingKeys(new Set());
    setRowAddErrors({});
    setManualMatches({}); setCardTab({}); setMatchSearch({}); setSearch(''); setFilterMode('all'); setTransferKeys(newTransfers); setDetailsOpen({}); setUndoingKeys(new Set()); setStmtBalance(balRow ? balRow.statementBalance : ''); setAccountId(acctRow && acctRow.id ? acctRow.id : ''); setBooksBalance(null);
    loadBooksBalance(full.statement_end_date, acctRow && acctRow.id ? acctRow.id : '');
    setActiveFilename(full.filename);
    setRunError('');
    setSaveError('');
    setSavedAt(null);
    setFile(null); setHeaders([]); setRawRows([]); setParseError('');
    setMappingConfirmed(false); setShowConfirmBar(false); setMappingMismatch(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  function reset() {
    setFile(null); setHeaders([]); setRawRows([]); setParseError('');
    setResults(null); setRunError(''); setMappingConfirmed(false); setMappingMismatch(false);
    setShowConfirmBar(false); setMapping(EMPTY_MAPPING);
    setRowDrafts({}); setAddingKeys(new Set()); setJustAddedKeys(new Set()); setRemovedKeys(new Set()); setRowAddErrors({});
    setActiveFilename(''); setAddedRefs({}); setSaveError(''); setSavedAt(null);
    setManualMatches({}); setCardTab({}); setMatchSearch({}); setSearch(''); setFilterMode('all'); setTransferKeys({}); setDetailsOpen({}); setUndoingKeys(new Set()); setStmtBalance(''); setBooksBalance(null);
    if (fileRef.current) fileRef.current.value = '';
  }

  const exampleRow = rawRows[0];
  const bankOnlyOutstandingCount = results ? results.bankOnly.filter((t, i) => !removedKeys.has(i) && !justAddedKeys.has(i) && !manualMatches[i] && !transferKeys[i]).length : 0;

  // Live preview so picking a non-numeric column (e.g. Payee, Reference) for
  // an amount field is visible immediately, the same safeguard the date
  // format dropdown already has.
  function amountPreview(columnKey, { allowBlank = false } = {}) {
    const col = mapping[columnKey];
    if (!col || !exampleRow) return null;
    const raw = exampleRow[col];
    if (raw == null || String(raw).trim() === '') {
      return allowBlank
        ? <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>Example row is blank for this column — normal for split debit/credit exports.</div>
        : <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 6 }}>Example: (blank) — check this column</div>;
    }
    const parsed = parseAmount(raw);
    return parsed != null
      ? <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>Example: "{raw}" → {fmtMoney(parsed)}</div>
      : <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 6 }}>Example: "{raw}" — doesn't look like a number, check this column</div>;
  }

  return (
    <div>
      <SectionHeader icon="🏦" title="Bank Reconciliation" />

      {/* ── HISTORY ─────────────────────────────────────────────────────── */}
      {!historyLoading && history.length > 0 && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <SectionHeader icon="🕓" title="Past Reconciliations" count={history.length} />
          {resumeError && (
            <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '10px 14px', color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{resumeError}</div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {history.map(h => (
              <div
                key={h.id}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', background: 'var(--surface2)', borderRadius: 7, gap: 12 }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>{h.filename} — {fmt(h.statement_start_date)} to {fmt(h.statement_end_date)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)' }}>
                    Last saved {new Date(h.reconciled_at).toLocaleString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} by {h.reconciled_by || 'Unknown'}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span style={{ fontSize: 10, background: '#e8f4ef', color: '#1a4a3a', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>{h.matched_count} matched</span>
                  <span style={{ fontSize: 10, background: '#e8f4ef', color: '#1a4a3a', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>{h.added_count} added</span>
                  {h.unresolved_count > 0 && (
                    <span style={{ fontSize: 10, background: '#faeae7', color: 'var(--danger)', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>{h.unresolved_count} pending</span>
                  )}
                  <button
                    type="button"
                    onClick={() => resumeReconciliation(h)}
                    disabled={resumingId === h.id}
                    className="btn-secondary"
                    style={{ marginLeft: 6, fontSize: 12, padding: '5px 12px', cursor: resumingId === h.id ? 'not-allowed' : 'pointer' }}
                  >
                    {resumingId === h.id ? 'Opening…' : '✏️ Edit'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── UPLOAD ──────────────────────────────────────────────────────── */}
      <div className="panel" style={{ marginBottom: 20 }}>
        {accountsAvailable && (
          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Bank account</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {bankAccounts.length > 0 && (
                <select
                  className="form-input"
                  style={{ width: 'auto', minWidth: 200, padding: '6px 10px', fontSize: 13 }}
                  value={accountId}
                  onChange={e => { if (results || file) reset(); setAccountId(e.target.value); }}
                >
                  <option value="">Choose the bank account…</option>
                  {bankAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}
              <button type="button" onClick={() => setShowAddAccount(v => !v)} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
                {showAddAccount ? 'Cancel' : (bankAccounts.length === 0 ? 'Add your bank account' : '+ Add a bank account')}
              </button>
            </div>
            {showAddAccount && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 10 }}>
                <input className="form-input" style={{ width: 180, padding: '6px 10px', fontSize: 13 }} placeholder="Name, e.g. Main account" value={newAcct.name} onChange={e => setNewAcct(v => ({ ...v, name: e.target.value }))} />
                <input className="form-input" style={{ width: 150, padding: '6px 10px', fontSize: 13 }} inputMode="decimal" placeholder="Opening balance" value={newAcct.opening} onChange={e => setNewAcct(v => ({ ...v, opening: e.target.value }))} />
                <input type="date" className="form-input" style={{ width: 150, padding: '6px 10px', fontSize: 13 }} title="The date of the opening balance" value={newAcct.date} onChange={e => setNewAcct(v => ({ ...v, date: e.target.value }))} />
                <button type="button" className="btn-primary" style={{ padding: '6px 16px', fontSize: 12, cursor: 'pointer' }} onClick={addBankAccount}>Add</button>
              </div>
            )}
            {acctError && <div style={{ fontSize: 12, color: 'var(--danger)', marginTop: 6 }}>{acctError}</div>}
            {bankAccounts.length > 0 && !accountId && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>Choose the bank account first, then the statement.</div>}
          </div>
        )}
        <div className="form-group" style={{ marginBottom: file ? 16 : 0 }}>
          <label className="form-label">Bank statement CSV</label>
          <input type="file" ref={fileRef} style={{ display: 'none' }} accept=".csv" onChange={e => handleFile(e.target.files[0] || null)} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={bankAccounts.length > 0 && !accountId} className="btn-secondary" style={{ cursor: bankAccounts.length > 0 && !accountId ? 'not-allowed' : 'pointer', opacity: bankAccounts.length > 0 && !accountId ? 0.6 : 1 }}>
              {file ? `📎 ${file.name}` : '📎 Choose CSV file'}
            </button>
            {file && <button type="button" onClick={reset} style={{ background: 'none', border: 'none', color: 'var(--text3)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline' }}>Clear</button>}
          </div>
        </div>
        {parseError && (
          <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '10px 14px', color: 'var(--danger)', fontSize: 13, marginTop: 12 }}>{parseError}</div>
        )}
        {headers.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
              Columns found in this file ({rawRows.length} row{rawRows.length !== 1 ? 's' : ''})
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {headers.map(h => (
                <span key={h} style={{ fontSize: 12, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px' }}>{h}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── SAVED MAPPING CONFIRM BAR — one line, yes/no, no fields to check ── */}
      {showConfirmBar && (
        <div className="panel" style={{ marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ fontSize: 13 }}>
            Using your saved settings: <strong>{mapping.descriptionColumn}</strong>, <strong>{mapping.dateColumn}</strong>, <strong>{mapping.amountMode === 'single' ? mapping.amountColumn : `${mapping.debitColumn} / ${mapping.creditColumn}`}</strong> — looks right?
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button type="button" onClick={acceptSavedMapping} className="btn-primary" style={{ cursor: 'pointer' }}>Yes, use this</button>
            <button type="button" onClick={rejectSavedMapping} className="btn-secondary" style={{ cursor: 'pointer' }}>No, let me choose again</button>
          </div>
        </div>
      )}

      {/* ── MAPPING MISMATCH NOTICE ─────────────────────────────────────── */}
      {headers.length > 0 && mappingMismatch && !mappingConfirmed && !showConfirmBar && (
        <div className="panel" style={{ marginBottom: 20, borderLeft: '4px solid var(--warning)' }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#7a4f00' }}>Your saved mapping doesn't match this file's columns</div>
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Map the columns below.</div>
        </div>
      )}

      {/* ── CONFIRMED MAPPING SUMMARY ───────────────────────────────────── */}
      {headers.length > 0 && mappingConfirmed && (
        <div className="panel" style={{ marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13 }}>
            <span style={{ fontWeight: 600, color: 'var(--brand)' }}>✅ File read</span>
            <span style={{ color: 'var(--text3)' }}> — Date: {mapping.dateColumn} ({mapping.dateFormat}) · Description: {(mapping.descriptionColumns && mapping.descriptionColumns.length ? mapping.descriptionColumns : [mapping.descriptionColumn]).join(' + ')} · Amount: {mapping.amountMode === 'single' ? mapping.amountColumn : `${mapping.debitColumn} / ${mapping.creditColumn}`}</span>
          </div>
          <button type="button" onClick={changeMapping} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Change mapping</button>
        </div>
      )}

      {/* ── MAPPING FORM — completely blank, shown only when there's no valid saved mapping to confirm ── */}
      {headers.length > 0 && !mappingConfirmed && !showConfirmBar && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <SectionHeader icon="🧭" title="Map your columns" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div className="form-group">
              <label className="form-label">Description column</label>
              <select className="form-input" value={mapping.descriptionColumn} onChange={e => setMapping(m => ({ ...m, descriptionColumn: e.target.value }))}>
                <option value="">Select column…</option>
                {headers.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Date column</label>
              <select className="form-input" value={mapping.dateColumn} onChange={e => setMapping(m => ({ ...m, dateColumn: e.target.value }))}>
                <option value="">Select column…</option>
                {headers.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Date format</label>
              <select className="form-input" value={mapping.dateFormat} onChange={e => setMapping(m => ({ ...m, dateFormat: e.target.value }))}>
                {DATE_FORMATS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
              {mapping.dateColumn && exampleRow && (
                <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>
                  Example: "{exampleRow[mapping.dateColumn]}" → {parseDate(exampleRow[mapping.dateColumn], mapping.dateFormat) ? fmt(parseDate(exampleRow[mapping.dateColumn], mapping.dateFormat)) : 'could not read this — try a different format'}
                </div>
              )}
            </div>
            <div className="form-group">
              <label className="form-label">Amount columns</label>
              <select className="form-input" value={mapping.amountMode} onChange={e => {
                const mode = e.target.value;
                setMapping(m => ({
                  ...m,
                  amountMode: mode,
                  amountColumn: mode === 'single' ? m.amountColumn : '',
                  debitColumn: mode === 'debitCredit' ? m.debitColumn : '',
                  creditColumn: mode === 'debitCredit' ? m.creditColumn : '',
                }));
              }}>
                <option value="single">Single Amount column (signed)</option>
                <option value="debitCredit">Separate Debit / Credit columns</option>
              </select>
            </div>
            {mapping.amountMode === 'single' ? (
              <div className="form-group">
                <label className="form-label">Amount column</label>
                <select className="form-input" value={mapping.amountColumn} onChange={e => setMapping(m => ({ ...m, amountColumn: e.target.value }))}>
                  <option value="">Select column…</option>
                  {headers.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
                {amountPreview('amountColumn')}
              </div>
            ) : (
              <>
                <div className="form-group">
                  <label className="form-label">Debit column</label>
                  <select className="form-input" value={mapping.debitColumn} onChange={e => setMapping(m => ({ ...m, debitColumn: e.target.value }))}>
                    <option value="">Select column…</option>
                    {headers.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                  {amountPreview('debitColumn', { allowBlank: true })}
                </div>
                <div className="form-group">
                  <label className="form-label">Credit column</label>
                  <select className="form-input" value={mapping.creditColumn} onChange={e => setMapping(m => ({ ...m, creditColumn: e.target.value }))}>
                    <option value="">Select column…</option>
                    {headers.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                  {amountPreview('creditColumn', { allowBlank: true })}
                </div>
              </>
            )}
          </div>
          {mappingError && <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '10px 14px', color: 'var(--danger)', fontSize: 13, marginTop: 4, marginBottom: 12 }}>{mappingError}</div>}
          <button type="button" onClick={handleConfirmMapping} disabled={savingMapping} className="btn-primary" style={{ cursor: savingMapping ? 'not-allowed' : 'pointer' }}>
            {savingMapping ? 'Confirming…' : '✅ Confirm mapping'}
          </button>
        </div>
      )}

      {running && (
        <div style={{ marginBottom: 20, fontSize: 13, color: 'var(--text3)' }}>Comparing against Finance records…</div>
      )}
      {runError && (
        <div className="panel" style={{ marginBottom: 20, background: '#faeae7', border: '1px solid #f0b8b0' }}>
          <div style={{ color: 'var(--danger)', fontSize: 13 }}>{runError}</div>
        </div>
      )}

      {/* ── RESULTS ─────────────────────────────────────────────────────── */}
      {results && (
        <>
          <div className="panel" style={{ marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>
              {savedAt
                ? `Saved at ${savedAt.toLocaleTimeString('en-NZ', { hour: '2-digit', minute: '2-digit' })}`
                : 'Not yet saved — you can save at any point, finished or not.'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {saveError && <span style={{ fontSize: 12, color: 'var(--danger)' }}>{saveError}</span>}
              <button
                type="button"
                onClick={saveReconciliation}
                disabled={savingReconciliation}
                className="btn-primary"
                style={{ cursor: savingReconciliation ? 'not-allowed' : 'pointer' }}
              >
                {savingReconciliation ? 'Saving…' : '💾 Save Reconciliation'}
              </button>
            </div>
          </div>

          {(() => {
            const sb = String(stmtBalance).trim() === '' ? null : parseFloat(String(stmtBalance).replace(/[^0-9.-]/g, ''));
            const books = booksBalance && booksBalance.hasOpening ? booksBalance.total : null;
            const diff = sb != null && !isNaN(sb) && books != null ? Math.round((sb - books) * 100) / 100 : null;
            return (
              <div className="panel" style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 3 }}>Statement balance{results ? ` on ${fmt(results.maxDate)}` : ''}</div>
                    <input className="form-input" style={{ width: 160, padding: '6px 10px', fontSize: 14 }} inputMode="decimal" placeholder="From your bank" value={stmtBalance} onChange={e => setStmtBalance(e.target.value)} />
                  </div>
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 3 }}>Balance in MaraeHub{accountId ? '' : ' (all accounts)'}</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text1)' }}>{books != null ? fmtMoney(books) : '—'}</div>
                  </div>
                  <div style={{ fontSize: 13 }}>
                    {booksBalance && booksBalance.hasOpening && diff == null && !accountId && <span style={{ color: 'var(--text3)' }}>More than one bank account? Add them above to check each one.</span>}
                    {booksBalance && !booksBalance.hasOpening && <span style={{ color: 'var(--text3)' }}>Set this year's opening balance in Finance to see the MaraeHub balance.</span>}
                    {booksBalance && booksBalance.ledger != null && Math.abs(booksBalance.ledger - booksBalance.total) >= 0.01 && <div style={{ color: 'var(--text3)', marginBottom: 4 }}>The ledger shows {fmtMoney(booksBalance.ledger)} for this account.</div>}
                    {diff != null && (diff === 0
                      ? <span style={{ color: 'var(--brand)', fontWeight: 600 }}>✅ Balances agree</span>
                      : <span style={{ color: 'var(--danger)', fontWeight: 600 }}>Different by {fmtMoney(diff)}. Lines still to do explain this.</span>)}
                  </div>
                </div>
              </div>
            );
          })()}

          {(() => {
            // Xero layout: bank statement on the LEFT, MaraeHub records on the
            // RIGHT, with Create / Match / Note tabs on each open line.
            const manualIds = new Set(Object.values(manualMatches).map(b => b.id));
            const allLines = [
              ...results.matched.map(m => ({ type: 'matched', date: m.bank.date, amount: m.bank.amount, description: m.bank.description, book: m.book })),
              ...results.bankOnly.map((t, i) => (transferKeys[i]
                ? { type: 'transfer', i, date: t.date, amount: t.amount, description: t.description, account: transferKeys[i].account }
                : manualMatches[i]
                  ? { type: 'matched', manual: true, i, date: t.date, amount: t.amount, description: t.description, book: manualMatches[i] }
                  : { type: 'open', i, t, date: t.date, amount: t.amount, description: t.description })),
            ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
            const total = allLines.length;
            const doneCount = results.matched.length + (results.bankOnly.length - bankOnlyOutstandingCount);
            const pct = total ? Math.round((doneCount / total) * 100) : 100;
            const suggestedCount = results.bankOnly.filter((t, i) => rowDrafts[i] && rowDrafts[i].suggested && !removedKeys.has(i) && !justAddedKeys.has(i) && !manualMatches[i] && !transferKeys[i]).length;
            const linkBtn = { background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer', textDecoration: 'underline', padding: 0 };
            const q = search.trim().toLowerCase();
            const isDone = ln => ln.type === 'matched' || ln.type === 'transfer' || justAddedKeys.has(ln.i);
            const lines = allLines.filter(ln => {
              if (ln.type === 'open' && removedKeys.has(ln.i) && !justAddedKeys.has(ln.i)) return false;
              if (filterMode === 'todo' && isDone(ln)) return false;
              if (filterMode === 'done' && !isDone(ln)) return false;
              if (!q) return true;
              return `${ln.description || ''} ${Math.abs(ln.amount).toFixed(2)} ${fmt(ln.date)}`.toLowerCase().includes(q);
            });
            const colHead = { fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em' };
            const label = { fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 3 };
            const field = { width: '100%', padding: '5px 10px', fontSize: 12, boxSizing: 'border-box' };
            const leftBox = { flex: '1 1 260px', minWidth: 0, padding: '10px 12px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 7 };
            const rightBox = { flex: '1.4 1 320px', minWidth: 0, padding: '10px 12px', borderRadius: 7 };
            const bankSide = (ln, desc) => (
              <div style={leftBox}>
                <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 2 }}>{fmt(ln.date)}</div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)', marginBottom: 8, wordBreak: 'break-word' }}>{desc || '(no description)'}</div>
                <div style={{ display: 'flex', gap: 16 }}>
                  <div>
                    <div style={label}>Spent</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--danger)', minHeight: 20 }}>{ln.amount < 0 ? fmtMoney(ln.amount) : ''}</div>
                  </div>
                  <div>
                    <div style={label}>Received</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--brand)', minHeight: 20 }}>{ln.amount > 0 ? fmtMoney(ln.amount) : ''}</div>
                  </div>
                </div>
              </div>
            );
            const tabBtn = (active) => ({
              padding: '4px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none', borderRadius: 6,
              background: active ? 'var(--brand)' : 'var(--surface)', color: active ? '#fff' : 'var(--text2)',
            });
            return (
              <div className="panel" style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                  <SectionHeader icon="🏦" title={`Reconcile (${bankOnlyOutstandingCount})`} />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                    <input
                      className="form-input"
                      style={{ width: 220, padding: '6px 10px', fontSize: 12 }}
                      placeholder="Search bank text, amount or date"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                    />
                    {suggestedCount > 0 && (
                      <button type="button" className="btn-primary" disabled={bulkRunning} onClick={bulkOkSuggested} style={{ padding: '6px 14px', fontSize: 12, cursor: bulkRunning ? 'not-allowed' : 'pointer' }}>
                        {bulkRunning ? 'Adding…' : `OK all filled-in lines (${suggestedCount})`}
                      </button>
                    )}
                    <select className="form-input" style={{ width: 'auto', padding: '6px 10px', fontSize: 12 }} value={filterMode} onChange={e => setFilterMode(e.target.value)}>
                      <option value="all">All lines</option>
                      <option value="todo">To do</option>
                      <option value="done">Done</option>
                    </select>
                  </div>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 6 }}>
                  {doneCount} of {total} done · {bankOnlyOutstandingCount} to do{suggestedCount > 0 ? ` · ${suggestedCount} filled in from earlier transactions` : ''}
                </div>
                <div style={{ height: 6, background: 'var(--surface2)', borderRadius: 4, marginBottom: 14, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: 'var(--brand)' }} />
                </div>
                {lines.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text3)', fontStyle: 'italic' }}>{total === 0 ? 'No bank lines in this file.' : 'No lines match.'}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '0 12px' }}>
                      <div style={{ ...colHead, flex: '1 1 260px' }}>Bank statement</div>
                      <div style={{ ...colHead, flex: '1.4 1 320px' }}>MaraeHub records</div>
                    </div>
                    {lines.map((ln, idx) => {
                      if (ln.type === 'matched') {
                        const b = ln.book || {};
                        return (
                          <div key={`m${idx}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            {bankSide(ln, ln.description)}
                            <div style={{ ...rightBox, background: '#e8f4ef', borderLeft: '3px solid var(--brand)' }}>
                              <div style={{ fontSize: 13, fontWeight: 600, color: '#1a4a3a' }}>✅ Matched</div>
                              <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>
                                {b.description ? b.description : 'A Finance record with the same date and amount'}
                                {b.category ? ` · ${b.category}` : ''}
                              </div>
                              {ln.manual && (
                                <div style={{ marginTop: 6 }}>
                                  <button type="button" style={linkBtn} onClick={() => setManualMatches(prev => { const x = { ...prev }; delete x[ln.i]; return x; })}>Unmatch</button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                      if (ln.type === 'transfer') {
                        return (
                          <div key={`t${ln.i}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            {bankSide(ln, ln.description)}
                            <div style={{ ...rightBox, background: '#e8f4ef', borderLeft: '3px solid var(--brand)' }}>
                              <div style={{ fontSize: 13, fontWeight: 600, color: '#1a4a3a' }}>↔ Transfer{ln.account ? ` — ${ln.account}` : ''}</div>
                              <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>Not counted as income or expense.</div>
                              <div style={{ marginTop: 6 }}>
                                <button type="button" style={linkBtn} onClick={() => undoTransfer(ln.i)}>Undo</button>
                              </div>
                            </div>
                          </div>
                        );
                      }
                      const { i, t } = ln;
                      if (justAddedKeys.has(i)) {
                        return (
                          <div key={`o${i}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            {bankSide(ln, t.description)}
                            <div style={{ ...rightBox, background: '#e8f4ef', borderLeft: '3px solid var(--brand)' }}>
                              <div style={{ fontSize: 13, fontWeight: 600, color: '#1a4a3a' }}>✅ Added to Finance</div>
                              <div style={{ marginTop: 6 }}>
                                <button type="button" style={linkBtn} disabled={undoingKeys.has(i)} onClick={() => undoAdded(i)}>{undoingKeys.has(i) ? 'Undoing…' : 'Undo'}</button>
                              </div>
                            </div>
                          </div>
                        );
                      }
                      const draft = getDraft(i, t);
                      const categories = draft.kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
                      const adding = addingKeys.has(i);
                      const tab = cardTab[i] || 'create';
                      const ms = (matchSearch[i] || '').trim().toLowerCase();
                      const candidates = results.booksOnly
                        .filter(r => r._kind === draft.kind && !manualIds.has(r.id))
                        .filter(r => !ms || `${r.description || ''} ${r.payee || ''} ${r.category || ''} ${parseFloat(r.amount || 0).toFixed(2)}`.toLowerCase().includes(ms))
                        .sort((a, b) => Math.abs(parseFloat(a.amount || 0) - Math.abs(t.amount)) - Math.abs(parseFloat(b.amount || 0) - Math.abs(t.amount)))
                        .slice(0, 8);
                      return (
                        <div key={`o${i}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {bankSide(ln, t.description)}
                          <div style={{ ...rightBox, background: '#faeae7', borderLeft: '3px solid var(--danger)' }}>
                            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                              {[['create', 'Create'], ['match', 'Match'], ['split', 'Split'], ['transfer', 'Transfer']].map(([k, lbl]) => (
                                <button key={k} type="button" style={tabBtn(tab === k)} onClick={() => setCardTab(prev => ({ ...prev, [i]: k }))}>{lbl}</button>
                              ))}
                            </div>
                            {tab === 'create' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {draft.suggested && (
                                  <div style={{ fontSize: 11, color: '#1a4a3a', background: '#e8f4ef', borderRadius: 6, padding: '4px 10px' }}>
                                    {draft.from === 'name' ? 'Filled in from earlier payments to this payee — check it, then OK.' : 'Filled in from an earlier transaction — check it, then OK.'}
                                  </div>
                                )}
                                <div>
                                  <div style={label}>Who</div>
                                  <input className="form-input" style={field} placeholder="Who paid or was paid" value={draft.who || ''} onChange={e => setDraft(i, t, { who: e.target.value })} />
                                </div>
                                <div>
                                  <div style={label}>What</div>
                                  <select className="form-input" style={field} value={draft.category} onChange={e => setDraft(i, t, { category: e.target.value })}>
                                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                                  </select>
                                </div>
                                <div>
                                  <div style={label}>Why</div>
                                  <input className="form-input" style={field} placeholder="What it was for" value={draft.why || ''} onChange={e => setDraft(i, t, { why: e.target.value })} />
                                </div>
                                <div>
                                  <button type="button" style={linkBtn} onClick={() => setDetailsOpen(prev => ({ ...prev, [i]: !prev[i] }))}>{detailsOpen[i] ? 'Hide details' : 'Add details'}</button>
                                  {detailsOpen[i] && (
                                    <div style={{ marginTop: 8 }}>
                                      <div style={label}>Reference</div>
                                      <input className="form-input" style={field} placeholder={t.description || 'Reference'} value={draft.ref || ''} onChange={e => setDraft(i, t, { ref: e.target.value })} />
                                      <div style={{ ...label, marginTop: 8 }}>Note</div>
                                      <textarea className="form-input" style={{ ...field, minHeight: 56 }} value={draft.note || ''} onChange={e => setDraft(i, t, { note: e.target.value })} />
                                    </div>
                                  )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                  {gstRegistered ? (
                                    <select className="form-input" style={{ width: 'auto', padding: '5px 10px', fontSize: 12 }} value={draft.gst || 'none'} onChange={e => setDraft(i, t, { gst: e.target.value })}>
                                      <option value="none">No GST</option>
                                      <option value="incl">GST included (15%)</option>
                                    </select>
                                  ) : <span />}
                                  <button type="button" onClick={() => addBankRowToFinance(i, t)} disabled={adding} className="btn-primary" style={{ padding: '6px 24px', fontSize: 12, cursor: adding ? 'not-allowed' : 'pointer' }}>
                                    {adding ? 'Adding…' : 'OK'}
                                  </button>
                                </div>
                              </div>
                            )}
                            {tab === 'match' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                <input className="form-input" style={field} placeholder="Find a Finance record" value={matchSearch[i] || ''} onChange={e => setMatchSearch(prev => ({ ...prev, [i]: e.target.value }))} />
                                {candidates.length === 0 ? (
                                  <div style={{ fontSize: 12, color: 'var(--text3)', fontStyle: 'italic' }}>No unmatched Finance records to pick from.</div>
                                ) : candidates.map(r => (
                                  <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 10px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6 }}>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text1)' }}>{r.description}</div>
                                      <div style={{ fontSize: 11, color: 'var(--text3)' }}>{fmt(r.date)} · {r.category} · {fmtMoney(parseFloat(r.amount || 0))}</div>
                                    </div>
                                    <button type="button" className="btn-primary" style={{ padding: '4px 14px', fontSize: 12, cursor: 'pointer', flexShrink: 0 }} onClick={() => setManualMatches(prev => ({ ...prev, [i]: r }))}>OK</button>
                                  </div>
                                ))}
                              </div>
                            )}
                            {tab === 'split' && (() => {
                              const splits = draft.splits || [{ amount: '', category: 'Other', why: '' }, { amount: '', category: 'Other', why: '' }];
                              const setSplits = next => setDraft(i, t, { splits: next });
                              const usedCents = splits.reduce((a, p) => a + (Math.round(parseFloat(p.amount || 0) * 100) || 0), 0);
                              const leftCents = Math.round(Math.abs(t.amount) * 100) - usedCents;
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                  <div>
                                    <div style={label}>Who</div>
                                    <input className="form-input" style={field} placeholder="Who paid or was paid" value={draft.who || ''} onChange={e => setDraft(i, t, { who: e.target.value })} />
                                  </div>
                                  {splits.map((p, k) => (
                                    <div key={k} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                      <input className="form-input" style={{ ...field, flex: '0 0 90px', width: 90 }} placeholder="Amount" inputMode="decimal" value={p.amount} onChange={e => setSplits(splits.map((x, j) => (j === k ? { ...x, amount: e.target.value } : x)))} />
                                      <select className="form-input" style={{ ...field, flex: '1 1 130px', width: 'auto' }} value={p.category} onChange={e => setSplits(splits.map((x, j) => (j === k ? { ...x, category: e.target.value } : x)))}>
                                        {categories.map(c => <option key={c} value={c}>{c}</option>)}
                                      </select>
                                      <input className="form-input" style={{ ...field, flex: '1 1 120px', width: 'auto' }} placeholder="Why" value={p.why} onChange={e => setSplits(splits.map((x, j) => (j === k ? { ...x, why: e.target.value } : x)))} />
                                    </div>
                                  ))}
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                    <button type="button" style={linkBtn} onClick={() => setSplits([...splits, { amount: '', category: 'Other', why: '' }])}>+ Add a part</button>
                                    <span style={{ fontSize: 12, color: leftCents === 0 ? 'var(--brand)' : 'var(--text3)' }}>{leftCents === 0 ? 'Adds up' : `${fmtMoney(leftCents / 100)} left`}</span>
                                    <button type="button" onClick={() => addSplitToFinance(i, t)} disabled={adding} className="btn-primary" style={{ padding: '6px 24px', fontSize: 12, cursor: adding ? 'not-allowed' : 'pointer' }}>{adding ? 'Adding…' : 'OK'}</button>
                                  </div>
                                </div>
                              );
                            })()}
                            {tab === 'transfer' && (() => {
                              const others = bankAccounts.filter(a => a.id !== accountId);
                              const useList = accountId && others.length > 0;
                              const chosen = draft.transferTo || '';
                              const other = useList ? others.find(a => a.id === chosen) : null;
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                  <div style={{ fontSize: 12, color: 'var(--text2)' }}>Money moved between your own accounts. It is ticked off here and not counted as income or expense.</div>
                                  <div>
                                    <div style={label}>{t.amount < 0 ? 'Moved to which account' : 'Moved from which account'}</div>
                                    {useList ? (
                                      <select className="form-input" style={field} value={chosen} onChange={e => setDraft(i, t, { transferTo: e.target.value })}>
                                        <option value="">Choose the other account…</option>
                                        {others.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                                      </select>
                                    ) : (
                                      <input className="form-input" style={field} placeholder="e.g. Savings" value={chosen} onChange={e => setDraft(i, t, { transferTo: e.target.value })} />
                                    )}
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                    <button
                                      type="button"
                                      className="btn-primary"
                                      style={{ padding: '6px 24px', fontSize: 12, cursor: 'pointer' }}
                                      disabled={useList && !other}
                                      onClick={() => (useList ? markTransfer(i, t, other.id, other.name) : markTransfer(i, t, '', chosen.trim()))}
                                    >OK</button>
                                  </div>
                                </div>
                              );
                            })()}
                            {rowAddErrors[i] && (
                              <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 6 }}>{rowAddErrors[i]}</div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="panel" style={{ marginBottom: 20, borderLeft: results.booksOnly.filter(r => !Object.values(manualMatches).some(b => b.id === r.id)).length > 0 ? '4px solid var(--warning)' : undefined }}>
            <SectionHeader icon="⚠️" title="In Finance, not on the bank statement" count={results.booksOnly.filter(r => !Object.values(manualMatches).some(b => b.id === r.id)).length} />
            {results.booksOnly.filter(r => !Object.values(manualMatches).some(b => b.id === r.id)).length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text3)', fontStyle: 'italic' }}>Every Finance record in this date range showed up on the bank statement.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {results.booksOnly.filter(r => !Object.values(manualMatches).some(b => b.id === r.id)).map((r, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: '#fdf0dc', borderRadius: 7, borderLeft: '3px solid var(--warning)', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>{r.description}</div>
                      <div style={{ fontSize: 11, color: 'var(--text3)' }}>{fmt(r.date)} · {r.category}{r._kind === 'expense' && r.payee ? ` · ${r.payee}` : ''}</div>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: r._kind === 'income' ? 'var(--brand)' : 'var(--danger)' }}>
                      {r._kind === 'income' ? '+' : '-'}{fmtMoney(parseFloat(r.amount || 0))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {results.unparsed.length > 0 && (
            <div className="panel" style={{ marginBottom: 20 }}>
              <SectionHeader icon="❓" title="Rows we couldn't read" count={results.unparsed.length} />
              <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 8 }}>These rows in your file were skipped — check the mapping or the raw data for these rows.</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {results.unparsed.map((u, i) => (
                  <div key={i} style={{ fontSize: 12, color: 'var(--text2)' }}>
                    Row {u.rowIndex + 2}: {u.description || '(no description)'} — <span style={{ color: 'var(--danger)' }}>{u.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
