import { groupByProperty } from './propertyBoard';

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('groups items and assets under their property, worst first, with last done and proof', () => {
  const props = [{ id: 'p1', name: 'Wharenui' }, { id: 'p2', name: 'Wharekai' }];
  const items = [
    { id: 'a', name: 'First aid kit', due_date: day(200), property_id: 'p1' },
    { id: 'b', name: 'Fire extinguishers', due_date: day(-3), property_id: 'p1' },
    { id: 'c', name: 'Unplaced', due_date: day(10) },
    { id: 'd', name: 'Not for us', due_date: day(5), property_id: 'p1', not_applicable_at: '2026-01-01' },
  ];
  const assets = [{ id: 'x', name: 'Generator', property_id: 'p2', next_service: day(60), last_service: '2026-06-01' }];
  const comps = [
    { compliance_item_id: 'b', done_on: '2026-01-01' },
    { compliance_item_id: 'b', done_on: '2026-05-01', document_url: 'completions/b/x.pdf', document_name: 'x.pdf' },
  ];
  const out = groupByProperty(props, items, assets, comps);
  expect(out.groups[0].rows.map(r => r.name)).toEqual(['Fire extinguishers', 'First aid kit']);
  expect(out.groups[0].rows[0].last_done).toBe('2026-05-01');
  expect(out.groups[0].rows[0].proof.name).toBe('x.pdf');
  expect(out.groups[1].rows[0].name).toBe('Generator');
  expect(out.unassigned.map(r => r.name)).toEqual(['Unplaced']);
});

test('empty input is safe', () => {
  expect(groupByProperty(undefined, undefined, undefined, undefined)).toEqual({ groups: [], unassigned: [] });
});
