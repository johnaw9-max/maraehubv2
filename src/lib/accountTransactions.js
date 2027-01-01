// Account Transactions: one section per ledger account, every posting in the
// period with a running balance, the way Xero's report lays it out.
// Pure functions only, so they can be tested without a database.

const TYPE_LABEL = { recognition: 'Recorded', clearing: 'Paid', void: 'Reversed', manual: 'Manual' };

export function entryTypeLabel(t) { return TYPE_LABEL[t] || t || ''; }

function sourceLabel(table) {
  if (table === 'finance_income') return 'Income';
  if (table === 'finance_expenses') return 'Expense';
  return '';
}

// accounts: [{id, code, name, normal_balance}]
// entries: [{entry_date, description, entry_type, source_table, gl_journal_lines: [{account_id, debit, credit}]}]
// opening: { [accountId]: { debit, credit } } movements before the period
export function buildAccountTransactions({ accounts, entries, opening = {}, selectedIds, onlyWithTransactions = true }) {
  const selected = selectedIds ? new Set(selectedIds) : null;
  const byAccount = {};
  (entries || []).forEach(e => {
    (e.gl_journal_lines || []).forEach(l => {
      if (selected && !selected.has(l.account_id)) return;
      (byAccount[l.account_id] = byAccount[l.account_id] || []).push({
        date: e.entry_date,
        description: e.description || '',
        type: entryTypeLabel(e.entry_type),
        source: sourceLabel(e.source_table),
        debit: parseFloat(l.debit || 0),
        credit: parseFloat(l.credit || 0),
        createdAt: e.created_at || '',
      });
    });
  });

  const sections = [];
  (accounts || []).forEach(a => {
    if (selected && !selected.has(a.id)) return;
    const lines = (byAccount[a.id] || []).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0)));
    const sign = String(a.normal_balance || '').toLowerCase() === 'credit' ? -1 : 1;
    const o = opening[a.id] || { debit: 0, credit: 0 };
    const openingBalance = Math.round((o.debit - o.credit) * sign * 100) / 100;
    if (onlyWithTransactions && lines.length === 0) return;
    let running = openingBalance;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows = lines.map(l => {
      running = Math.round((running + (l.debit - l.credit) * sign) * 100) / 100;
      totalDebit += l.debit;
      totalCredit += l.credit;
      return { ...l, balance: running };
    });
    sections.push({
      account: a,
      openingBalance,
      rows,
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
      closingBalance: running,
    });
  });
  return sections;
}

export function sectionsToCsv(sections) {
  const cell = v => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const out = [['Account code', 'Account', 'Date', 'Description', 'Source', 'Type', 'Debit', 'Credit', 'Balance'].map(cell).join(',')];
  sections.forEach(sec => {
    const base = [sec.account.code, sec.account.name];
    out.push([...base, '', 'Opening balance', '', '', '', '', sec.openingBalance.toFixed(2)].map(cell).join(','));
    sec.rows.forEach(r => out.push([...base, r.date, r.description, r.source, r.type, r.debit ? r.debit.toFixed(2) : '', r.credit ? r.credit.toFixed(2) : '', r.balance.toFixed(2)].map(cell).join(',')));
    out.push([...base, '', 'Total', '', '', sec.totalDebit.toFixed(2), sec.totalCredit.toFixed(2), sec.closingBalance.toFixed(2)].map(cell).join(','));
  });
  return out.join('\n');
}
