jest.mock("./supabase", () => ({ supabase: {} }));


describe('countUnowned', () => {
  const { countUnowned } = require('./trusteeWorkload');
  it('counts open items with no owner and skips closed, owned, not-applicable and never-assessed ones', () => {
    const n = countUnowned({
      tasks: [
        { id: 1, status: 'open', assigned_to: '' },
        { id: 2, status: 'completed', assigned_to: '' },
        { id: 3, status: 'open', assigned_to: 'Tane' },
      ],
      compliance_items: [
        { id: 4, responsible_name: null, due_date: '2026-12-01' },
        { id: 5, responsible_name: null },
        { id: 6, responsible_name: null, due_date: '2026-12-01', not_applicable_at: '2026-01-01' },
      ],
    });
    expect(n).toBe(2);
  });
});
