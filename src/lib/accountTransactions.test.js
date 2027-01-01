import { buildAccountTransactions, periodDates, sectionsToCsv } from './accountTransactions';

const accounts = [
  { id: 'a1', code: '260', name: 'Rates', normal_balance: 'debit' },
  { id: 'a2', code: '200', name: 'Koha', normal_balance: 'credit' },
  { id: 'a3', code: '999', name: 'Unused', normal_balance: 'debit' },
];
const entries = [
  { entry_date: '2026-12-15', description: 'Rates', entry_type: 'recognition', source_table: 'finance_expenses', created_at: '2', gl_journal_lines: [{ account_id: 'a1', debit: '50', credit: '0' }] },
  { entry_date: '2026-12-02', description: 'Koha', entry_type: 'recognition', source_table: 'finance_income', created_at: '1', gl_journal_lines: [{ account_id: 'a2', debit: '0', credit: '20' }] },
  { entry_date: '2026-12-20', description: 'Rates again', entry_type: 'recognition', source_table: 'finance_expenses', created_at: '3', gl_journal_lines: [{ account_id: 'a1', debit: '10', credit: '0' }] },
];

test('groups by account, keeps only accounts with transactions, running balance from opening', () => {
  const s = buildAccountTransactions({ accounts, entries, opening: { a1: { debit: 100, credit: 0 } } });
  expect(s.map(x => x.account.code)).toEqual(['260', '200']);
  const rates = s[0];
  expect(rates.openingBalance).toBe(100);
  expect(rates.rows.map(r => r.balance)).toEqual([150, 160]);
  expect(rates.totalDebit).toBe(60);
  expect(rates.closingBalance).toBe(160);
});

test('credit-normal accounts show a positive balance for credits', () => {
  const s = buildAccountTransactions({ accounts, entries });
  const koha = s.find(x => x.account.code === '200');
  expect(koha.rows[0].balance).toBe(20);
});

test('selected accounts and the only-with-transactions switch', () => {
  expect(buildAccountTransactions({ accounts, entries, selectedIds: ['a2'] }).length).toBe(1);
  expect(buildAccountTransactions({ accounts, entries, onlyWithTransactions: false }).length).toBe(3);
});

test('period dates, financial year starts 1 April', () => {
  const d = new Date(2027, 0, 2);
  expect(periodDates('this_month', d)).toEqual({ from: '2027-01-01', to: '2027-01-31' });
  expect(periodDates('last_month', d)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  expect(periodDates('this_fy', d)).toEqual({ from: '2026-04-01', to: '2027-03-31' });
  expect(periodDates('prev_fy', d)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
});

test('csv has a header, opening and total rows and quotes commas', () => {
  const s = buildAccountTransactions({ accounts, entries: [{ ...entries[0], description: 'a, b' }], selectedIds: ['a1'] });
  const lines = sectionsToCsv(s).split('\n');
  expect(lines[0].startsWith('Account code,Account,Date')).toBe(true);
  expect(lines.length).toBe(4);
  expect(lines[2]).toContain('"a, b"');
});
