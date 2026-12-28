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
// Is this a job made from minutes? Its date and person live in the minutes action as well.
export const isActionJob = (task) => !!task && /^ACTION: /.test(task.title || '') && !task.parent_task_id && !task.workflow_instance_id && !/\[source_type:/.test(task.description || '');

// The last check before saving. Closing: any job the Tasks screen shows. Priority only: the same.
// Date or person: plain jobs and minutes jobs only. Nothing in a workflow and no subtask, ever.
export function stillPlainAndOpen(task, closing = false, update = {}) {
  if (!task || !OPEN.includes(task.status)) return false;
  if (task.parent_task_id || task.workflow_instance_id) return false;
  if (closing) return true;
  const touchesSource = update.due_date !== undefined || update.assigned_to !== undefined;
  if (!touchesSource) return true;
  if (isActionJob(task)) return true;
  const d = task.description || '';
  return !(/\[source_(id|type):/.test(d) || /^[A-Z]{3,}: /.test(task.title || ''));
}

// What to write to the minutes action and to the job's own text so the two agree.
export function actionSync(task, update) {
  const action = {};
  if (update.due_date !== undefined) action.due_date = update.due_date;
  if (update.assigned_to !== undefined) action.assigned_to = update.assigned_to;
  const patch = { ...update };
  if (update.due_date !== undefined && typeof task.description === 'string') {
    patch.description = task.description.replace(/Due: (\d{4}-\d{2}-\d{2}|no due date)\./, `Due: ${update.due_date}.`);
  }
  return { action, patch };
}
