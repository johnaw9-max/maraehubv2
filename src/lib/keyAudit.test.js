import { buildAuditList, suggestedResult } from './keyAudit';

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('lists only key items, problems first, and suggests issues when any problem exists', () => {
  const items = [
    { id: 'a', name: 'BWOF', is_key: true, due_date: day(200) },
    { id: 'b', name: 'Extinguishers', is_key: true, due_date: day(-5) },
    { id: 'c', name: 'Not key', is_key: false, due_date: day(-5) },
    { id: 'd', name: 'The audit itself', is_key: true, is_audit: true, due_date: day(10) },
    { id: 'e', name: 'Exits', is_key: true, due_date: day(100), not_applicable_at: '2026-01-01' },
  ];
  const comps = [{ compliance_item_id: 'a', done_on: '2026-06-01', document_url: 'x.pdf' }];
  const rows = buildAuditList(items, comps);
  expect(rows.map(r => r.name)).toEqual(['Extinguishers', 'BWOF']);
  expect(rows[0].problem).toBe(true);
  expect(rows[1].problem).toBe(false);
  expect(rows[1].last_done).toBe('2026-06-01');
  expect(suggestedResult(rows)).toBe('issues');
});

test('everything current with proof suggests all good; a key item with no proof is a problem', () => {
  const ok = buildAuditList([{ id: 'a', name: 'BWOF', is_key: true, due_date: day(200) }], [{ compliance_item_id: 'a', done_on: '2026-06-01', document_url: 'x.pdf' }]);
  expect(suggestedResult(ok)).toBe('all_good');
  const noProof = buildAuditList([{ id: 'a', name: 'BWOF', is_key: true, due_date: day(200) }], []);
  expect(noProof[0].problem).toBe(true);
});

test('empty input is safe', () => {
  expect(buildAuditList(undefined, undefined)).toEqual([]);
  expect(suggestedResult([])).toBe('all_good');
});
