import { heldHints } from './grantHeldRecords';

const doc = (category, title = 'x', deleted_at = null) => ({ category, title, deleted_at });

test('counts documents by category and ignores deleted ones', () => {
  const h = heldHints({ documents: [doc('Governance'), doc('Governance'), doc('Governance', 'old', '2026-01-01'), doc('Finance')], compliance: null, assets: null });
  expect(h.entity).toBe('2 Governance documents. Check they are current.');
  expect(h.finance).toBe('1 Finance document. Check they are current.');
  expect(h.land).toMatch(/^Not added to MaraeHub yet\. If you have it on paper/);
});

test('rows that depend on an unreadable source get no hint', () => {
  const h = heldHints({ documents: null, compliance: null, assets: null });
  expect(h).toEqual({});
});

test('insurance uses compliance items and documents with insur in the title', () => {
  const h = heldHints({
    documents: [doc('Legal', 'Insurance policy 2026')],
    compliance: [{ category: 'insurance', name: 'Building insurance', due_date: '2020-01-01' }],
    assets: null,
  });
  expect(h.insurance).toContain('1 insurance item');
  expect(h.insurance).toContain('1 overdue');
  expect(h.insurance).toContain('1 document with “insur” in the title');
});

test('not-applicable items are left out and building compliance reports facts only', () => {
  const h = heldHints({
    documents: null,
    compliance: [
      { category: 'building', name: 'WOF', due_date: '2020-01-01' },
      { category: 'building', name: 'Alarm' },
      { category: 'building', name: 'Lift', not_applicable_at: '2026-01-01' },
    ],
    assets: null,
  });
  expect(h.compliance).toBe('2 building items in Compliance: 1 overdue, 1 not yet assessed.');
});

test('maintenance counts assets with a next service date', () => {
  expect(heldHints({ documents: null, compliance: null, assets: [{ next_service: '2027-01-01' }, { next_service: null }] }).maintenance).toBe('1 asset with a next service date.');
  expect(heldHints({ documents: null, compliance: null, assets: [] }).maintenance).toMatch(/^No service dates added/);
});

test('hints never claim a row is ready or complete', () => {
  const h = heldHints({ documents: [doc('Governance')], compliance: [], assets: [{ next_service: '2027-01-01' }] });
  Object.values(h).forEach(t => expect(t).not.toMatch(/\bready\b|\bcomplete\b|eligible/i));
});

test('uses the own name of the app for the compliance screen', () => {
  const h = heldHints({ documents: [], compliance: [{ category: 'building', name: 'WOF', due_date: '2020-01-01' }], assets: null }, 'Maintenance Schedule');
  expect(h.compliance).toContain('in Maintenance Schedule');
  expect(h.insurance).toContain('Maintenance Schedule');
});

test('an empty record never says the marae has nothing, only that it is not in MaraeHub', () => {
  const h = heldHints({ documents: [], compliance: [], assets: [] });
  Object.values(h).forEach(t => { expect(t).toMatch(/not added|No service dates added/i); expect(t).not.toMatch(/\bno governance|\bmissing\b/i); });
});
