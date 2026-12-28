// The Secretary's "close or change a job" job. The AI only suggests; the match to a real job was made by
// code on the server. Here a trustee ticks each change. Only jobs that are still open and plain (not made by
// compliance, risks, workflows and so on) are ever changed, and only the fields the trustee said.

const OPEN = ['open', 'in-progress'];

// Rows for the review step. A job the system made starts unticked and cannot be ticked.
export function draftTaskRows(items) {
  return (items || []).map((it, i) => ({
    id: `c${i}`, taskId: it.task_id, title: it.title, current: it.current || {}, changes: it.changes || {},
    linked: !!it.linked, notes: it.notes || [], quote: it.quote || '', tick: !it.linked,
  }));
}

// The changes to make: ticked, not linked, and with something to change.
export function taskChangesToSave(rows) {
  const out = [];
  for (const r of rows || []) {
    if (!r.tick || r.linked) continue;
    const c = r.changes || {};
    const update = {};
    if (c.done) { update.status = 'completed'; update.completed_at = new Date().toISOString(); }
    else {
      if (c.due_date && /^\d{4}-\d{2}-\d{2}$/.test(c.due_date)) update.due_date = c.due_date;
      if (c.assigned_to) update.assigned_to = c.assigned_to;
      if (c.priority) update.priority = c.priority;
    }
    if (Object.keys(update).length === 0) continue;
    out.push({ taskId: r.taskId, title: r.title, update, changes: c });
  }
  return out;
}

// Said in plain words, one line per change.
export function describeChange(c, fmtDate) {
  if (c.done) return 'Mark as done';
  const parts = [];
  if (c.due_date) parts.push(`By when: ${fmtDate ? fmtDate(c.due_date) : c.due_date}`);
  if (c.assigned_to) parts.push(`Who: ${c.assigned_to}`);
  if (c.priority) parts.push(`Priority: ${c.priority}`);
  return parts.join(' · ');
}

// Said just before a change is saved: a job that was closed or turned into a linked one meanwhile is not touched.
// A job made from minutes ("ACTION: ...") passes only when it is being closed.
export function stillPlainAndOpen(task, closing = false) {
  if (!task || !OPEN.includes(task.status)) return false;
  const d = task.description || '';
  if (closing && /^ACTION: /.test(task.title || '') && !task.parent_task_id && !task.workflow_instance_id && !/\[source_type:/.test(d)) return true;
  return !(task.parent_task_id || task.workflow_instance_id || /\[source_(id|type):/.test(d) || /^[A-Z]{3,}: /.test(task.title || ''));
}
