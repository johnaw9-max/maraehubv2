// Pure helpers for the Secretary's "list of dates" job. No network, no database.
// The AI only SUGGESTS. A date survives only if the words it came from really appear in the pasted
// text, and a date written without a year is worked out and flagged so the trustee checks it.
// The date helpers below are copied from read-minutes-header (each function folder stands alone).

export const MEETING_TYPES = ['Trustee Meeting', 'AGM', 'Special Meeting', 'Committee Meeting', 'Working Group Meeting'];
export const MAX_ITEMS = 60;

const TYPE_WORDS: Record<string, string[]> = {
  'Trustee Meeting': ['trustee'],
  'AGM': ['agm', 'annual general'],
  'Special Meeting': ['special'],
  'Committee Meeting': ['committee'],
  'Working Group Meeting': ['working group'],
};

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function norm(s: string) {
  return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
}


const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// True only if the date text really states this day, month and year.
export function dateMatchesQuote(iso: string, quote: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || isNaN(Date.parse(iso))) return false;
  const y = Number(iso.slice(0, 4));
  if (y < 2000 || y > 2100) return false;
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const q = norm(quote);
  // A short year such as 17/01/27 states the date too (day, month and year all written, in that order).
  const yy = String(y).slice(2);
  if (new RegExp(`(^|\\D)0?${day}[/.-]0?${month}[/.-]${yy}(\\D|$)`).test(q)) return true;
  if (!q.includes(String(y))) return false;
  if (!new RegExp(`(^|\\D)0?${day}(\\D|$)`).test(q.replace(String(y), ' '))) return false;
  const name = MONTHS[month - 1];
  const byName = q.includes(name) || q.includes(name.slice(0, 3));
  const byNumber = new RegExp(`(^|\\D)0?${month}(\\D|$)`).test(q.replace(String(y), ' '));
  return byName || byNumber;
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// A date written without a year (for example "Sunday 6 December"). The year is worked out as the
// one that puts the date nearest to today, and if a weekday is written it must be the right
// weekday for that date. The result is always flagged so the trustee checks it.
export function dateWithoutYear(iso: string, quote: string, today: Date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const q = norm(quote);
  if (/\d{4}/.test(q)) return null; // a year is written, so the normal check applies
  if (!new RegExp(`(^|\\D)0?${day}(\\D|$)`).test(q)) return null;
  const name = MONTHS[month - 1];
  const byName = q.includes(name) || q.includes(name.slice(0, 3));
  const byNumber = !byName && new RegExp(`(^|\\D)0?${month}(\\D|$)`).test(q.replace(new RegExp(`0?${day}`), ' '));
  if (!byName && !byNumber) return null;
  const weekday = WEEKDAYS.findIndex((w) => q.includes(w) || q.includes(w.slice(0, 3) + ' ') || q.includes(w.slice(0, 3) + ','));
  const candidates: { y: number; diff: number; d: Date }[] = [];
  // With a weekday written, the last few years are searched; without one, only the year nearest today is used.
  const from = weekday >= 0 ? today.getUTCFullYear() - 3 : today.getUTCFullYear() - 1;
  for (let y = from; y <= today.getUTCFullYear() + 1; y++) {
    const d = new Date(Date.UTC(y, month - 1, day));
    if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) continue; // not a real date that year
    candidates.push({ y, diff: Math.abs(d.getTime() - today.getTime()), d });
  }
  let best: { y: number; diff: number; d: Date } | null = null;
  if (weekday >= 0) {
    // The written weekday must fit exactly one recent year, or the date is dropped rather than guessed.
    const fits = candidates.filter((c) => c.d.getUTCDay() === weekday);
    if (fits.length === 1) best = fits[0];
  } else {
    for (const c of candidates) if (!best || c.diff < best.diff) best = c;
  }
  if (!best) return null;
  return { date: `${best.y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, year: best.y };
}


export type DateItem = { title: string | null; meeting_type: string | null; date: string; date_note: string | null; quote: string };
export type DatesResult = { job: 'dates' | 'unknown'; items: DateItem[]; skipped: number };

// Keeps only what the pasted text really says. Anything else is counted as skipped, never guessed.
export function cleanDates(raw: unknown, pastedText: string, today: Date = new Date()): DatesResult {
  const none: DatesResult = { job: 'unknown', items: [], skipped: 0 };
  if (!raw || typeof raw !== 'object') return none;
  const r = raw as Record<string, unknown>;
  if (r.job !== 'dates' || !Array.isArray(r.items)) return none;
  const text = norm(pastedText);
  const items: DateItem[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const it of r.items) {
    if (!it || typeof it !== 'object') { skipped++; continue; }
    const o = it as Record<string, unknown>;
    const quote = str(o.date_quote, 80);
    const dateRaw = typeof o.date === 'string' ? o.date : '';
    if (!quote || !text.includes(norm(quote))) { skipped++; continue; }
    let date: string | null = null;
    let date_note: string | null = null;
    if (dateMatchesQuote(dateRaw, quote)) {
      date = dateRaw;
    } else {
      const guess = dateWithoutYear(dateRaw, quote, today);
      if (guess) { date = guess.date; date_note = `The year was not written, so it was taken as ${guess.year}.`; }
    }
    if (!date) { skipped++; continue; }
    const titleRaw = str(o.title, 120);
    const title = titleRaw && text.includes(norm(titleRaw)) ? titleRaw : null;
    const typeRaw = typeof o.meeting_type === 'string' ? o.meeting_type : '';
    const meeting_type = MEETING_TYPES.includes(typeRaw) && TYPE_WORDS[typeRaw].some((w) => text.includes(w)) ? typeRaw : null;
    const key = `${date}|${title ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ title, meeting_type, date, date_note, quote });
    if (items.length >= MAX_ITEMS) break;
  }
  items.sort((a, b) => a.date.localeCompare(b.date));
  return { job: 'dates', items, skipped };
}
