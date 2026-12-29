import { matchPersonName } from './matchPersonName';

// The AI Secretary only suggests. When a job has no owner or no date, the trustee fills it in here.
// A name from the AI is kept only if it is exactly someone on the list; otherwise it is left blank for the trustee.

// Says what is missing from a job: 'who and by when', 'who', 'a date', or '' if it has both.
export function needsOwnerOrDate(item) {
  const noOwner = !item || !String(item.assigned_to || '').trim();
  const noDate = !item || !item.due_date;
  if (noOwner && noDate) return 'who and by when';
  if (noOwner) return 'who';
  if (noDate) return 'a date';
  return '';
}

// The job as it will be saved: the AI's name (only if it is on the list), then whatever the trustee chose.
export function withEdits(item, edit, profiles) {
  if (!item || item.kind !== 'task') return item;
  const base = { ...item, assigned_to: matchPersonName(item.assigned_to, profiles) || '' };
  const e = edit || {};
  return {
    ...base,
    assigned_to: e.assigned_to !== undefined ? e.assigned_to : base.assigned_to,
    due_date: e.due_date !== undefined ? e.due_date : base.due_date,
  };
}

// Open meeting actions that have no person or no date.
export function gapActions(actions) {
  return (Array.isArray(actions) ? actions : []).filter(a =>
    a && a.status !== 'Completed' && (!String(a.assigned_to || '').trim() || !a.due_date));
}

// What to save for one action: only the blank fields the trustee filled in. Null if nothing to save.
export function changesFor(action, chosen) {
  const out = {};
  if (!String(action.assigned_to || '').trim() && chosen && String(chosen.assigned_to || '').trim()) out.assigned_to = chosen.assigned_to.trim();
  if (!action.due_date && chosen && chosen.due_date) out.due_date = chosen.due_date;
  return Object.keys(out).length ? out : null;
}
