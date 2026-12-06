import { groupByAsset } from './propertyBoard';

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('puts schedule items under their building or asset, worst first, with last done and proof', () => {
  const assets = [
    { id: 'b1', name: 'Wharenui', category: 'Building' },
    { id: 'b2', name: 'Wharekai', category: 'Building' },
    { id: 'h1', name: 'Heat pump', category: 'Equipment' },
    { id: 'v1', name: 'Van', category: 'Vehicle' },
  ];
  const items = [
    { id: 'a', name: 'First aid kit', due_date: day(200), asset_id: 'b1' },
    { id: 'b', name: 'Fire extinguishers', due_date: day(-3), asset_id: 'b1' },
    { id: 'c', name: 'Unplaced', due_date: day(10) },
    { id: 'd', name: 'Not for us', due_date: day(5), asset_id: 'b1', not_applicable_at: '2026-01-01' },
    { id: 'e', name: 'Heat pump service', due_date: day(60), asset_id: 'h1' },
  ];
  const comps = [
    { compliance_item_id: 'b', done_on: '2026-01-01' },
    { compliance_item_id: 'b', done_on: '2026-05-01', document_url: 'completions/b/x.pdf', document_name: 'x.pdf' },
  ];
  const out = groupByAsset(assets, items, comps);
  expect(out.groups.map(g => g.asset.name)).toEqual(['Wharekai', 'Wharenui', 'Heat pump']);
  const wharenui = out.groups[1];
  expect(wharenui.rows.map(r => r.name)).toEqual(['Fire extinguishers', 'First aid kit']);
  expect(wharenui.rows[0].last_done).toBe('2026-05-01');
  expect(wharenui.rows[0].proof.name).toBe('x.pdf');
  expect(out.groups[2].rows[0].name).toBe('Heat pump service');
  expect(out.unassigned.map(r => r.name)).toEqual(['Unplaced']);
});

test('empty input is safe', () => {
  expect(groupByAsset(undefined, undefined, undefined)).toEqual({ groups: [], unassigned: [] });
});
