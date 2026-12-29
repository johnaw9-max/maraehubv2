// The Secretary's "find doubled jobs" check. Plain code, no AI, nothing is sent anywhere.
// Two open jobs that are about the same thing are shown side by side. The trustee picks the one to keep;
// the other is CANCELLED (never deleted), so the history stays.

const OPEN = ['open', 'in-progress'];
const GENERIC = new Set(['the', 'and', 'for', 'with', 'from', 'job', 'jobs', 'task', 'tasks', 'to', 'is', 'are', 'was', 'has', 'have', 'been', 'its', 'our', 'new', 'due', 'date', 'by', 'on', 'in', 'of', 'an', 'it', 'that', 'this', 'now', 'please', 'can', 'you', 'will', 'who', 'add', 'make', 'set', 'get', 'give']);

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const stripLabel = (title) => String(title || '').replace(/^ACTION:\s*/, '');
export function keyWords(s) {
  return norm(stripLabel(s)).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC.has(w));
}
const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

// Only plain jobs and minutes jobs ("ACTION: ...") are compared. Jobs the system made (compliance, risks, projects,
// service reminders, workflows, subtasks) are never touched here.
export function isComparable(t) {
  if (!t || !OPEN.includes(t.status)) return false;
  if (t.parent_task_id || t.workflow_instance_id) return false;
  if (/\[source_type:/.test(t.description || '')) return false;
  const title = t.title || '';
  if (/^[A-Z]{3,}: /.test(title) && !/^ACTION: /.test(title)) return false;
  return true;
}

export function similarity(a, b) {
  const wa = keyWords(a); const wb = keyWords(b);
  if (wa.length < 2 || wb.length < 2) return norm(stripLabel(a)).trim() === norm(stripLabel(b)).trim() && wa.length > 0 ? 1 : 0;
  const shared = wa.filter((w) => wb.some((x) => sameWord(w, x))).length;
  const union = wa.length + wb.length - shared;
  return union ? shared / union : 0;
}

// Which of the two to keep by default: in progress first, then the one with a person, then the older one.
function score(t) {
  return (t.status === 'in-progress' ? 4 : 0) + (t.assigned_to ? 2 : 0);
}
export function defaultKeep(a, b) {
  if (score(a) !== score(b)) return score(a) > score(b) ? a.id : b.id;
  return String(a.created_at || '') <= String(b.created_at || '') ? a.id : b.id;
}

export function findDoubles(tasks, threshold = 0.6) {
  const list = (tasks || []).filter(isComparable);
  const pairs = []; const used = new Set();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (used.has(list[i].id) || used.has(list[j].id)) continue;
      if (similarity(list[i].title, list[j].title) >= threshold) {
        pairs.push({ id: `p${pairs.length}`, a: list[i], b: list[j], keep: defaultKeep(list[i], list[j]), skip: false });
        used.add(list[i].id); used.add(list[j].id);
      }
    }
  }
  return pairs;
}

// What to cancel: the one not kept, for every pair that is not skipped.
export function cancellations(pairs) {
  const out = [];
  for (const p of pairs || []) {
    if (p.skip) continue;
    const drop = p.keep === p.a.id ? p.b : p.a;
    out.push(drop);
  }
  return out;
}

export const DOUBLES_WORDS = /\b(doubl\w*|duplicat\w*|twice|same job)\b/i;
// A short typed request, for example "find doubled jobs" or "tidy duplicate tasks".
export function isDoublesRequest(text) {
  const t = String(text || '').trim();
  return t.length > 0 && t.length <= 120 && DOUBLES_WORDS.test(t) && /\b(job|jobs|task|tasks|action|actions)\b/i.test(t) && !t.includes('\n');
}
