import { upcomingCompliance } from './upcomingCompliance';

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('lists only items not overdue or due soon, soonest first, with last done', () => {
  const items = [
    { id: 'a', name: 'Far', due_date: day(300) },
    { id: 'b', name: 'Near', due_date: day(90) },
    { id: 'c', name: 'Overdue', due_date: day(-2) },
    { id: 'd', name: 'Soon', due_date: day(5) },
    { id: 'e', name: 'No date' },
    { id: 'f', name: 'N/A', due_date: day(60), not_applicable_at: '2026-01-01' },
  ];
  const out = upcomingCompliance(items, [{ compliance_item_id: 'b', done_on: '2026-03-01' }, { compliance_item_id: 'b', done_on: '2026-09-01' }], 3);
  expect(out.map(o => o.name)).toEqual(['Near', 'Far']);
  expect(out[0].last_done).toBe('2026-09-01');
  expect(out[1].last_done).toBeNull();
});

test('empty or missing input is safe', () => {
  expect(upcomingCompliance(undefined, undefined)).toEqual([]);
});
