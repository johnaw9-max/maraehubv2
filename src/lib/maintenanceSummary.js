// Short "what is current" summary for the Our Marae page. Read-only and built from
// the compliance items already on the marae's own Compliance page, so it cannot
// disagree with them: same status rules, items marked not applicable left out.
import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

const ORDER = { overdue: 0, due_soon: 1, compliant: 2, not_set: 3 };

export function summariseMaintenance(items, limit = 3) {
  const live = (items || []).filter(i => !isNotApplicable(i));
  const counts = { total: live.length, current: 0, dueSoon: 0, overdue: 0, notRecorded: 0 };
  live.forEach(i => {
    const s = getItemComplianceStatus(i);
    if (s === 'overdue') counts.overdue += 1;
    else if (s === 'due_soon') counts.dueSoon += 1;
    else if (s === 'not_set') counts.notRecorded += 1;
    else counts.current += 1;
  });
  // Next items to look at: overdue first, then soonest due. Items with no due date are left out.
  const next = live
    .filter(i => i.due_date)
    .map(i => ({ name: i.name, due_date: i.due_date, status: getItemComplianceStatus(i) }))
    .sort((a, b) => (ORDER[a.status] - ORDER[b.status]) || String(a.due_date).localeCompare(String(b.due_date)))
    .slice(0, limit);
  return { counts, next };
}
