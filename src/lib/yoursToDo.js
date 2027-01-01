// "Yours to do": the few jobs and compliance items that have this person as the owner.
// Read-only and built from the same data and status rules as Tasks and Compliance,
// so it cannot disagree with them. Overdue first, then soonest due, then no date.
import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

export function pickYoursToDo({ tasks, complianceItems, myName, today, limit = 3 }) {
  const me = (myName || '').trim();
  if (!me) return { items: [], total: 0 };
  const todayStr = today || new Date().toISOString().slice(0, 10);
  const rows = [];

  (tasks || []).forEach(t => {
    if (!same(t.assigned_to, me)) return;
    if (t.status === 'completed' || t.status === 'cancelled') return;
    if (t.parent_task_id || t.workflow_instance_id) return;
    rows.push({ kind: 'task', name: t.title, due_date: t.due_date || null, overdue: !!t.due_date && t.due_date < todayStr });
  });

  (complianceItems || []).forEach(c => {
    if (!same(c.responsible_name, me) || isNotApplicable(c)) return;
    const status = getItemComplianceStatus(c);
    if (status !== 'overdue' && status !== 'due_soon') return;
    rows.push({ kind: 'compliance', name: c.name, due_date: c.due_date || null, overdue: status === 'overdue' });
  });

  rows.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (!a.due_date !== !b.due_date) return a.due_date ? -1 : 1;
    return String(a.due_date || '').localeCompare(String(b.due_date || ''));
  });
  return { items: rows.slice(0, limit), total: rows.length };
}
