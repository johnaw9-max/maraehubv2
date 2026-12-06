// What the quarterly audit looks at: the schedule items marked Key, worst first, each with
// when it was last done, when it is next due, and whether proof is on file. Pure.
import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

const ORDER = { overdue: 0, not_set: 1, due_soon: 2, compliant: 3 };

export function buildAuditList(items, completions) {
  const last = {};
  const proof = {};
  (completions || []).forEach(c => {
    const k = c.compliance_item_id;
    if (!last[k] || c.done_on > last[k]) last[k] = c.done_on;
    if (c.document_url) proof[k] = true;
  });
  const rows = (items || [])
    .filter(i => i.is_key && !i.is_audit && !isNotApplicable(i))
    .map(i => {
      const status = getItemComplianceStatus(i);
      const hasProof = !!proof[i.id];
      return {
        id: i.id, name: i.name, status, due_date: i.due_date || null,
        last_done: last[i.id] || i.last_checked_date || null, has_proof: hasProof,
        problem: status === 'overdue' || status === 'not_set' || !hasProof,
      };
    });
  return rows.sort((a, b) =>
    (b.problem - a.problem) || ((ORDER[a.status] ?? 4) - (ORDER[b.status] ?? 4)) ||
    String(a.due_date || '9').localeCompare(String(b.due_date || '9')) || a.name.localeCompare(b.name));
}

export function suggestedResult(rows) {
  return rows.some(r => r.problem) ? 'issues' : 'all_good';
}
