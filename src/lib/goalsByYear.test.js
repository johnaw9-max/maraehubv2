import { groupGoalsByYear } from './goalsByYear';

test('groups by target year, earliest first, undated last', () => {
  const out = groupGoalsByYear([
    { id: 'a', target_date: '2031-12-31' },
    { id: 'b', target_date: '2027-12-31' },
    { id: 'c', target_date: null },
    { id: 'd', target_date: '2027-06-01' },
  ]);
  expect(out.map(g => g.label)).toEqual(['2027', '2031', 'No date yet']);
  expect(out[0].goals.map(g => g.id)).toEqual(['b', 'd']);
});

test('empty or missing input gives no groups', () => {
  expect(groupGoalsByYear([])).toEqual([]);
  expect(groupGoalsByYear(undefined)).toEqual([]);
});
