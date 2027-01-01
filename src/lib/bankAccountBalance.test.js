import { computeAccountBalance, addDaysStr } from './bankAccountBalance';

test('opening plus in, minus out, transfers both ways, only inside the window', () => {
  const v = computeAccountBalance({
    accountId: 'A', openingBalance: 100, openingDate: '2026-12-01', endDate: '2026-12-31',
    income: [{ date: '2026-12-05', amount: '50' }, { date: '2026-11-30', amount: '999' }, { date: '2027-01-02', amount: '999' }],
    expenses: [{ date: '2026-12-10', amount: '20.50' }],
    transfers: [
      { transfer_date: '2026-12-15', amount: '30', from_account_id: 'A', to_account_id: 'B' },
      { transfer_date: '2026-12-16', amount: '10', from_account_id: 'B', to_account_id: 'A' },
    ],
  });
  expect(v).toBe(109.5);
});

test('no opening date counts everything up to the end date', () => {
  expect(computeAccountBalance({ accountId: 'A', openingBalance: 0, openingDate: null, endDate: '2026-12-31', income: [{ date: '2020-01-01', amount: '5' }] })).toBe(5);
});

test('addDaysStr moves across month ends', () => {
  expect(addDaysStr('2026-12-30', 3)).toBe('2027-01-02');
  expect(addDaysStr('2027-01-02', -3)).toBe('2026-12-30');
});
