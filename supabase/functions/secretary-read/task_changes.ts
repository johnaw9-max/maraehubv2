// Pure helpers for the Secretary's "close or change a job" job. No network, no database.
// The AI only SUGGESTS which job a trustee means and what to change. The match to a real job is made
// HERE, in plain code: every key word the trustee wrote must be in exactly one open job's title, or
// nothing is matched. A change survives only if the trustee's own words say it.
import { norm } from './clean.ts';
import { resolveDate } from './records.ts';

export const MAX_CHANGES = 40;
export const PRIORITY_VALUES = ['High', 'Medium', 'Low'];
const PRIORITY_WORDS: Record<string, string[]> = { High: ['high', 'urgent'], Medium: ['medium'], Low: ['low'] };
const DONE_WORDS = /\b(done|finished|complete|completed|closed|close|sorted|signed off|ticked off)\b/;

// Words that never name a job.
const GENERIC = new Set([
  'the', 'and', 'for', 'with', 'from', 'job', 'jobs', 'task', 'tasks', 'to', 'is', 'are', 'was', 'has', 'have', 'been', 'its', 'our',
  'done', 'finished', 'complete', 'completed', 'close', 'closed', 'sorted', 'move', 'change', 'give', 'make', 'mark', 'set', 'new',
  'due', 'date', 'by', 'on', 'in', 'of', 'an', 'it', 'that', 'this', 'now', 'please', 'can', 'you', 'will', 'who', 'whose',
]);

export type OpenTask = {
  id: string; title: string; description?: string | null; assigned_to?: string | null; due_date?: string | null;
  priority?: string | null; status?: string | null; parent_task_id?: string | null; workflow_instance_id?: string | null;
};
export type TaskChange = { done?: true; due_date?: string; assigned_to?: string; priority?: string };
export type TaskChangeItem = {
  task_id: string; title: string;
  current: { status: string; assigned_to: string | null; due_date: string | null; priority: string | null };
  linked: boolean; changes: TaskChange; notes: string[]; quote: string;
};
export type TaskChangesResult = {
  job: 'task_changes' | 'unknown'; items: TaskChangeItem[];
  unmatched: { quote: string; why: 'none' | 'several' }[]; skipped: number;
};

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function keyWords(s: string): string[] {
  return norm(s).split(/[^a-z0-9ā-ū]+/).filter((w) => w.length >= 3 && !GENERIC.has(w));
}
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

// A job the system made (compliance, risks, projects, service reminders, minutes actions, workflows, subtasks)
// is shown but its date, person and priority are never changed here: that would leave it out of step with its source.
export function isLinkedTask(t: OpenTask): boolean {
  const d = t.description || '';
  return !!t.parent_task_id || !!t.workflow_instance_id || /\[source_(id|type):/.test(d) || /^[A-Z]{3,}: /.test(t.title || '');
}

// Any job the Tasks screen shows can be CLOSED here, because closing runs the same hook as the Tasks screen.
// Jobs inside a workflow, and subtasks, are not on the Tasks screen (they are finished on the Workflows tab).
export function canCloseHere(t: OpenTask): boolean {
  return !t.parent_task_id && !t.workflow_instance_id;
}

// A job made from minutes ("ACTION: ...") has a minutes action behind it. Its date and person can be changed here
// because the Secretary changes the minutes action at the same time, so the two always agree.
export function isActionTask(t: OpenTask): boolean {
  return /^ACTION: /.test(t.title || '') && !t.parent_task_id && !t.workflow_instance_id && !/\[source_type:/.test(t.description || '');
}

// Can this change be made here? Closing: any job the Tasks screen shows. Priority: any such job (no source holds it).
// Date and person: plain jobs, and minutes actions (changed together with the action). Other system jobs are
// changed in their own part of the app.
export function changeBlocked(t: OpenTask, changes: TaskChange): boolean {
  if (!canCloseHere(t)) return true;
  if (changes.done === true) return false;
  const touchesSource = changes.due_date !== undefined || changes.assigned_to !== undefined;
  if (!touchesSource) return false;
  return isLinkedTask(t) && !isActionTask(t);
}

// Every key word must be in the job's title. Exactly one job must fit, or an exact title wins.
export function matchTask(taskWords: string, tasks: OpenTask[]): { task: OpenTask | null; why: 'none' | 'several' } {
  const words = keyWords(taskWords);
  if (words.length === 0) return { task: null, why: 'none' };
  const fits = tasks.filter((t) => {
    const tw = keyWords(t.title || '');
    return words.every((w) => tw.some((x) => sameWord(w, x)));
  });
  if (fits.length === 1) return { task: fits[0], why: 'none' };
  if (fits.length === 0) return { task: null, why: 'none' };
  const exact = fits.filter((t) => norm(t.title) === norm(taskWords));
  return exact.length === 1 ? { task: exact[0], why: 'none' } : { task: null, why: 'several' };
}

export function cleanTaskChanges(raw: unknown, pastedText: string, tasks: OpenTask[], today: Date = new Date()): TaskChangesResult {
  const none: TaskChangesResult = { job: 'unknown', items: [], unmatched: [], skipped: 0 };
  if (!raw || typeof raw !== 'object') return none;
  const r = raw as Record<string, unknown>;
  if (r.job !== 'task_changes' || !Array.isArray(r.items)) return none;
  const text = norm(pastedText);
  const open = tasks.filter((t) => t.status === 'open' || t.status === 'in-progress');
  const items: TaskChangeItem[] = [];
  const unmatched: TaskChangesResult['unmatched'] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const it of r.items) {
    if (!it || typeof it !== 'object') { skipped++; continue; }
    const o = it as Record<string, unknown>;
    const quote = str(o.quote, 200);
    const words = str(o.task_words, 120);
    if (!quote || !text.includes(norm(quote)) || !words || !text.includes(norm(words))) { skipped++; continue; }

    const own = norm(quote);
    const changes: TaskChange = {};
    const notes: string[] = [];
    if (o.done === true && DONE_WORDS.test(own)) changes.done = true;
    if (!changes.done) {
      const d = resolveDate(o, 'due_date', text, today);
      if (d) { changes.due_date = d.date; if (d.note) notes.push(d.note); }
      const who = str(o.assigned_to, 120);
      if (who && own.includes(norm(who))) changes.assigned_to = who;
      const p = typeof o.priority === 'string' ? o.priority : '';
      if (PRIORITY_VALUES.includes(p) && PRIORITY_WORDS[p].some((w) => own.includes(w))) changes.priority = p;
    }
    if (Object.keys(changes).length === 0) { skipped++; continue; }

    const m = matchTask(words, open);
    if (!m.task) { unmatched.push({ quote, why: m.why }); continue; }
    const t = m.task;
    if (seen.has(t.id)) { skipped++; continue; }
    seen.add(t.id);

    // Only what really changes is kept.
    if (changes.due_date && changes.due_date === t.due_date) delete changes.due_date;
    if (changes.assigned_to && norm(changes.assigned_to) === norm(t.assigned_to || '')) delete changes.assigned_to;
    if (changes.priority && changes.priority === t.priority) delete changes.priority;
    if (Object.keys(changes).length === 0) { skipped++; continue; }

    if (isActionTask(t) && !changes.done && (changes.due_date || changes.assigned_to)) notes.push('The minutes action is changed too, so they match.');
    items.push({
      task_id: t.id, title: t.title,
      current: { status: t.status || 'open', assigned_to: t.assigned_to || null, due_date: t.due_date || null, priority: t.priority || null },
      linked: changeBlocked(t, changes), changes, notes, quote,
    });
    if (items.length >= MAX_CHANGES) break;
  }
  return { job: 'task_changes', items, unmatched, skipped };
}
