// Groups the recurring schedule items (and assets) under the property they belong to.
// Pure: same status rules as the Maintenance Schedule, proof comes from the completion records.
import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

export function groupByProperty(properties, items, assets, completions) {
  const latest = {};
  const proof = {};
  (completions || []).forEach(c => {
    const k = c.compliance_item_id;
    if (!latest[k] || c.done_on > latest[k]) latest[k] = c.done_on;
    if (c.document_url && (!proof[k] || c.done_on > proof[k].done_on)) proof[k] = { done_on: c.done_on, url: c.document_url, name: c.document_name };
  });
  const itemRow = i => ({
    kind: 'item', id: i.id, name: i.name, status: getItemComplianceStatus(i), due_date: i.due_date || null,
    last_done: latest[i.id] || i.last_checked_date || null, proof: proof[i.id] || null, property_id: i.property_id || null,
  });
  const assetRow = a => ({
    kind: 'asset', id: a.id, name: a.name, status: a.next_service ? getItemComplianceStatus({ due_date: a.next_service }) : 'not_set',
    due_date: a.next_service || null, last_done: a.last_service || null, proof: null, property_id: a.property_id || null,
  });
  const rows = [
    ...(items || []).filter(i => !isNotApplicable(i)).map(itemRow),
    ...(assets || []).map(assetRow),
  ];
  const order = { overdue: 0, due_soon: 1, not_set: 2, compliant: 3 };
  const sorted = list => list.slice().sort((a, b) =>
    (order[a.status] ?? 4) - (order[b.status] ?? 4) || String(a.due_date || '9').localeCompare(String(b.due_date || '9')) || a.name.localeCompare(b.name));
  return {
    groups: (properties || []).map(p => ({ property: p, rows: sorted(rows.filter(r => r.property_id === p.id)) })),
    unassigned: sorted(rows.filter(r => !r.property_id || !(properties || []).some(p => p.id === r.property_id))),
  };
}
