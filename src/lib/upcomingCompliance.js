// "Coming up" list for the Board View: the next compliance items that are not overdue or
// due soon, each with the date it was last done (from the completion records, never guessed).
// Read-only, same item set and status rules as the Compliance tracker.
import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

export function upcomingCompliance(items, completions, n = 3) {
  const lastDone = {};
  (completions || []).forEach(c => {
    if (!lastDone[c.compliance_item_id] || c.done_on > lastDone[c.compliance_item_id]) lastDone[c.compliance_item_id] = c.done_on;
  });
  return (items || [])
    .filter(i => !isNotApplicable(i) && i.due_date && getItemComplianceStatus(i) === 'compliant')
    .map(i => ({ id: i.id, name: i.name, due_date: i.due_date, last_done: lastDone[i.id] || i.last_checked_date || null }))
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .slice(0, n);
}
