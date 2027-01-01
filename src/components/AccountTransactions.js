import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { periodDates, buildAccountTransactions, sectionsToCsv } from '../lib/accountTransactions';

function fmtMoney(n) {
  const abs = Math.abs(n);
  return `${n < 0 ? '-' : ''}$${abs.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtDate(d) {
  if (!d) return '';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

async function fetchAllPages(makeQuery) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const PERIODS = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'this_fy', label: 'This financial year' },
  { key: 'prev_fy', label: 'Last financial year' },
  { key: 'custom', label: 'Custom range' },
];

// Xero-style Account Transactions, read from the ledger. Read only.
export default function AccountTransactions() {
  const [accounts, setAccounts] = useState([]);
  const [selectedIds, setSelectedIds] = useState(null); // null = all accounts
  const [accountSearch, setAccountSearch] = useState('');
  const [period, setPeriod] = useState('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [onlyWith, setOnlyWith] = useState(true);
  const [data, setData] = useState(null); // { entries, opening, from, to }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: rows, error: err } = await supabase.from('gl_accounts').select('id, code, name, account_type, normal_balance').order('code');
      if (err) { setError(err.message); return; }
      setAccounts(rows || []);
    })();
  }, []);

  const range = period === 'custom' ? { from: customFrom, to: customTo } : periodDates(period);

  async function run() {
    if (!range.from || !range.to) { setError('Pick a start date and an end date.'); return; }
    setLoading(true); setError('');
    try {
      const entries = await fetchAllPages(() => supabase
        .from('gl_journal_entries')
        .select('id, entry_date, description, entry_type, source_table, created_at, gl_journal_lines(account_id, debit, credit)')
        .gte('entry_date', range.from).lte('entry_date', range.to)
        .order('entry_date').order('id'));
      const before = await fetchAllPages(() => supabase
        .from('gl_journal_entries')
        .select('id, gl_journal_lines(account_id, debit, credit)')
        .lt('entry_date', range.from)
        .order('id'));
      const opening = {};
      before.forEach(e => (e.gl_journal_lines || []).forEach(l => {
        const cur = opening[l.account_id] || { debit: 0, credit: 0 };
        cur.debit += parseFloat(l.debit || 0);
        cur.credit += parseFloat(l.credit || 0);
        opening[l.account_id] = cur;
      }));
      setData({ entries, opening, from: range.from, to: range.to });
    } catch (e) {
      setError(e.message || 'Could not load the ledger.');
      setData(null);
    }
    setLoading(false);
  }

  useEffect(() => { if (period !== 'custom') run(); }, [period]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useMemo(() => (data
    ? buildAccountTransactions({ accounts, entries: data.entries, opening: data.opening, selectedIds, onlyWithTransactions: onlyWith })
    : []), [data, accounts, selectedIds, onlyWith]);

  const shownAccounts = accounts.filter(a => !accountSearch.trim() || `${a.code} ${a.name}`.toLowerCase().includes(accountSearch.trim().toLowerCase()));
  const isSelected = id => (selectedIds ? selectedIds.includes(id) : true);
  function toggleAccount(id) {
    const cur = selectedIds || accounts.map(a => a.id);
    setSelectedIds(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
  }

  function downloadCsv() {
    const csv = sectionsToCsv(sections);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `account-transactions-${data.from}-to-${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const th = { fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'left', padding: '6px 8px' };
  const num = { textAlign: 'right', padding: '6px 8px', fontSize: 13, whiteSpace: 'nowrap' };
  const td = { padding: '6px 8px', fontSize: 13 };

  return (
    <div className="panel" style={{ marginTop: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <span style={{ fontSize: 18 }}>📒</span>
        <span style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600, color: 'var(--brand)' }}>Account Transactions</span>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 3 }}>Date range</div>
          <select className="form-input" style={{ padding: '6px 10px', fontSize: 12 }} value={period} onChange={e => setPeriod(e.target.value)}>
            {PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>
        {period === 'custom' && (
          <>
            <input type="date" className="form-input" style={{ padding: '6px 10px', fontSize: 12 }} value={customFrom} onChange={e => setCustomFrom(e.target.value)} />
            <input type="date" className="form-input" style={{ padding: '6px 10px', fontSize: 12 }} value={customTo} onChange={e => setCustomTo(e.target.value)} />
          </>
        )}
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 3 }}>Accounts</div>
          <button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: 12, cursor: 'pointer' }} onClick={() => setOpen(o => !o)}>
            {selectedIds ? `${selectedIds.length} of ${accounts.length} accounts` : 'All accounts'} ▾
          </button>
          {open && (
            <div style={{ position: 'absolute', zIndex: 5, top: '100%', left: 0, marginTop: 4, width: 300, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, boxShadow: '0 4px 14px rgba(0,0,0,0.12)' }}>
              <input className="form-input" style={{ width: '100%', padding: '5px 10px', fontSize: 12, boxSizing: 'border-box', marginBottom: 6 }} placeholder="Search for accounts" value={accountSearch} onChange={e => setAccountSearch(e.target.value)} />
              <div style={{ display: 'flex', gap: 12, marginBottom: 6 }}>
                <button type="button" style={{ background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: 0 }} onClick={() => setSelectedIds(null)}>All</button>
                <button type="button" style={{ background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: 0 }} onClick={() => setSelectedIds([])}>None</button>
              </div>
              <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                {shownAccounts.map(a => (
                  <label key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '3px 0', cursor: 'pointer' }}>
                    <input type="checkbox" checked={isSelected(a.id)} onChange={() => toggleAccount(a.id)} />
                    {a.code} - {a.name}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, paddingBottom: 6 }}>
          <input type="checkbox" checked={onlyWith} onChange={e => setOnlyWith(e.target.checked)} />
          Only with transactions
        </label>
        <button type="button" className="btn-primary" style={{ padding: '6px 18px', fontSize: 12, cursor: 'pointer' }} onClick={run} disabled={loading}>{loading ? 'Loading…' : 'Update'}</button>
        {data && sections.length > 0 && (
          <button type="button" className="btn-secondary" style={{ padding: '6px 14px', fontSize: 12, cursor: 'pointer' }} onClick={downloadCsv}>⬇️ Export (CSV)</button>
        )}
      </div>

      {error && <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '10px 14px', color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {data && (
        <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10 }}>{fmtDate(data.from)} to {fmtDate(data.to)}</div>
      )}

      {data && sections.length === 0 && !error && (
        <div style={{ fontSize: 13, color: 'var(--text3)', fontStyle: 'italic' }}>No transactions in this period for the accounts chosen.</div>
      )}

      {sections.map(sec => (
        <div key={sec.account.id} style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)', padding: '6px 8px', background: 'var(--surface2)', borderRadius: 6 }}>
            {sec.account.code} - {sec.account.name}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={th}>Date</th><th style={th}>Description</th><th style={th}>Source</th><th style={th}>Type</th>
                  <th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Credit</th><th style={{ ...th, textAlign: 'right' }}>Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ color: 'var(--text3)' }}>
                  <td style={td} colSpan={6}>Opening balance</td>
                  <td style={num}>{fmtMoney(sec.openingBalance)}</td>
                </tr>
                {sec.rows.map((r, i) => (
                  <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(r.date)}</td>
                    <td style={td}>{r.description}</td>
                    <td style={td}>{r.source}</td>
                    <td style={td}>{r.type}</td>
                    <td style={num}>{r.debit ? fmtMoney(r.debit) : ''}</td>
                    <td style={num}>{r.credit ? fmtMoney(r.credit) : ''}</td>
                    <td style={num}>{fmtMoney(r.balance)}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: '2px solid var(--border)', fontWeight: 700 }}>
                  <td style={td} colSpan={4}>Total {sec.account.name}</td>
                  <td style={num}>{fmtMoney(sec.totalDebit)}</td>
                  <td style={num}>{fmtMoney(sec.totalCredit)}</td>
                  <td style={num}>{fmtMoney(sec.closingBalance)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
