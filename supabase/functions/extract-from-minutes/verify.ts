// Pure checks that a suggestion's facts are really in the minutes. A quote can be real while a
// name, date or amount attached to it is not, so each is checked against the quote and the
// text around it. Anything not found is removed and reported, never kept on trust.

const norm = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// The quote and 150 characters either side of it in the minutes.
export function around(minutes: string, quote: string) {
  const m = norm(minutes);
  const q = norm(quote);
  const i = m.indexOf(q);
  if (i < 0) return q;
  return m.slice(Math.max(0, i - 150), i + q.length + 150);
}

// True if the person's first name appears as a whole word in the text.
export function nameInText(name: string, text: string) {
  const first = norm(name).split(' ')[0].replace(/[^\p{L}\p{N}'-]/gu, '');
  if (first.length < 2) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(text);
}

// True if the date's day and month are both written in the text.
export function dateInText(iso: string, text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const t = text.replace(/\d{4}/g, ' ');
  if (!new RegExp(`(^|\\D)0?${day}(\\D|$)`).test(t)) return false;
  const name = MONTHS[month - 1];
  if (t.includes(name) || t.includes(name.slice(0, 3))) return true;
  return new RegExp(`(^|\\D)0?${month}(\\D|$)`).test(t.replace(new RegExp(`0?${day}`), ' '));
}

// True if the amount is written in the text, with or without commas, a dollar sign, "k" or "thousand".
export function amountInText(amount: number, text: string) {
  const t = text.replace(/(\d),(?=\d{3})/g, '$1');
  if (new RegExp(`(^|\\D)${amount}(\\D|$)`).test(t)) return true;
  if (amount >= 1000 && amount % 1000 === 0) {
    const k = amount / 1000;
    if (new RegExp(`(^|\\D)${k}\\s?(k|thousand)\\b`).test(t)) return true;
  }
  return false;
}

// If the minutes write the person's full name exactly one way (for example in the attendee list),
// a first name alone is replaced by that full name, so one person is not saved under two names.
export function fullName(name: string, minutes: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length !== 1) return name;
  const first = parts[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new Set<string>();
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${first}\\s+(\\p{Lu}[\\p{L}'-]+)`, 'gu');
  for (const m of minutes.matchAll(re)) found.add(`${parts[0]} ${m[1]}`);
  return found.size === 1 ? [...found][0] : name;
}

// Returns the item with any unsupported name, date or amount removed, plus what was removed.
export function verifyFacts(item: Record<string, unknown>, quote: string, minutes: string) {
  const text = around(minutes, quote);
  const removed: string[] = [];
  const out = { ...item };
  const checkName = (key: string, label: string) => {
    const v = out[key];
    if (typeof v === 'string' && v && !nameInText(v, norm(minutes))) { out[key] = null; removed.push(label); }
  };
  const checkDate = (key: string, label: string) => {
    const v = out[key];
    if (typeof v === 'string' && v && !dateInText(v, text)) { out[key] = null; removed.push(label); }
  };
  for (const k of ['assigned_to', 'owner']) {
    if (typeof out[k] === 'string' && out[k]) out[k] = fullName(out[k] as string, minutes);
  }
  checkName('assigned_to', 'person');
  checkName('owner', 'owner');
  checkDate('due_date', 'due date');
  checkDate('deadline', 'deadline');
  if (typeof out.amount === 'number' && !amountInText(out.amount, text)) { out.amount = null; removed.push('amount'); }
  return { item: out, removed };
}

// When two suggestions rest on the same line of the minutes, only the best-fitting kind is kept,
// so one fact is not saved in several places. Order: job, grant, risk, decision, asset.
const KIND_RANK: Record<string, number> = { task: 0, grant: 1, risk: 2, decision: 3, asset: 4 };
export function dropOverlaps(list: Record<string, unknown>[]) {
  const keep = list.filter((a, i) => !list.some((b, j) => {
    if (i === j) return false;
    const qa = norm(String(a.quote)); const qb = norm(String(b.quote));
    if (!(qa.includes(qb) || qb.includes(qa))) return false;
    const ra = KIND_RANK[String(a.kind)] ?? 9; const rb = KIND_RANK[String(b.kind)] ?? 9;
    return rb < ra || (rb === ra && j < i && a.kind !== b.kind);
  }));
  return keep;
}
