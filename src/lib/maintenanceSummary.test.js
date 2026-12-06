import { summariseMaintenance } from './maintenanceSummary';

const day = n => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().slice(0, 10); };

test('counts items by status and leaves out not applicable', () => {
  const items = [
    { name: 'Overdue one', due_date: day(-5) },
    { name: 'Soon one', due_date: day(10) },
    { name: 'Fine one', due_date: day(200) },
    { name: 'Never done' },
    { name: 'Does not apply', due_date: day(-50), not_applicable_at: '2026-01-01' },
  ];
  const { counts } = summariseMaintenance(items);
  expect(counts).toEqual({ total: 4, current: 1, dueSoon: 1, overdue: 1, notRecorded: 1 });
});

test('next list puts overdue first, then soonest, and skips undated', () => {
  const items = [
    { name: 'Later', due_date: day(100) },
    { name: 'Soon', due_date: day(10) },
    { name: 'Late', due_date: day(-3) },
    { name: 'No date' },
  ];
  expect(summariseMaintenance(items, 2).next.map(n => n.name)).toEqual(['Late', 'Soon']);
});

test('empty input is safe', () => {
  expect(summariseMaintenance(undefined).counts.total).toBe(0);
  expect(summariseMaintenance([]).next).toEqual([]);
});
