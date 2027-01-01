jest.mock("./supabase", () => ({ supabase: {} }));

describe('buildTransferLines', () => {
  const { buildTransferLines, linesBalance } = require('./glPosting');
  it('moves money from one bank ledger account to the other and balances', () => {
    const lines = buildTransferLines({ amount: '250.50', fromAccountId: 'a', toAccountId: 'b' });
    expect(lines).toEqual([
      { account_id: 'b', debit: 250.5, credit: 0 },
      { account_id: 'a', debit: 0, credit: 250.5 },
    ]);
    expect(linesBalance(lines)).toBe(true);
  });
});
