// Groups maintenance schedule items under the asset they belong to. Buildings are assets
// (category Building), so first aid kits, extinguishers and similar checks sit under their
// building. Pure: same status rules as the Maintenance Schedule; proof comes from the
// completion records.
import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

export function groupByAsset(assets, items, completions) {
  const latest = {};
  const proof = {};
  (completions || []).forEach(c => {
    const k = c.compliance_item_id;
    if (!latest[k] || c.done_on > latest[k]) latest[k] = c.done_on;
    if (c.document_url && (!proof[k] || c.done_on > proof[k].done_on)) proof[k] = { done_on: c.done_on, url: c.document_url, name: c.document_name };
  });
  const list = assets || [];
  const known = new Set(list.map(a => a.id));
  const rowOf = i => ({
    id: i.id, name: i.name, status: getItemComplianceStatus(i), due_date: i.due_date || null,
    last_done: latest[i.id] || i.last_checked_date || null, proof: proof[i.id] || null, asset_id: i.asset_id || null,
  });
  const rows = (items || []).filter(i => !isNotApplicable(i)).map(rowOf);
  const order = { overdue: 0, due_soon: 1, not_set: 2, compliant: 3 };
  const sorted = l => l.slice().sort((a, b) =>
    (order[a.status] ?? 4) - (order[b.status] ?? 4) || String(a.due_date || '9').localeCompare(String(b.due_date || '9')) || a.name.localeCompare(b.name));
  const groups = list
    .map(a => ({ asset: a, rows: sorted(rows.filter(r => r.asset_id === a.id)) }))
    .filter(g => g.asset.category === 'Building' || g.rows.length > 0)
    .sort((x, y) => (x.asset.category === 'Building' ? 0 : 1) - (y.asset.category === 'Building' ? 0 : 1) || x.asset.name.localeCompare(y.asset.name));
  return { groups, unassigned: sorted(rows.filter(r => !r.asset_id || !known.has(r.asset_id))) };
}
