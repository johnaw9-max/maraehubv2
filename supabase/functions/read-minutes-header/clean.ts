// Pure helpers for reading the heading of pasted minutes. No network, no database.
// The AI only SUGGESTS the details of the meeting. A detail survives only if its words
// really appear in the heading text, and a date survives only if the minutes state it
// in full (day, month and year). Nothing is ever guessed.

export const MEETING_TYPES = ['Trustee Meeting', 'AGM', 'Special Meeting', 'Committee Meeting', 'Working Group Meeting'];
export const HEADER_CHARS = 4000;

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

// The heading is only the top of the minutes. Only this part is sent for the details.
export function headerOf(minutes: string) {
  return minutes.slice(0, HEADER_CHARS);
}

// True only if the date text really states this day, month and year.
export function dateMatchesQuote(iso: string, quote: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || isNaN(Date.parse(iso))) return false;
  const y = Number(iso.slice(0, 4));
  if (y < 2000 || y > 2100) return false;
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const q = norm(quote);
  if (!q.includes(String(y))) return false;
  if (!new RegExp(`(^|\\D)0?${day}(\\D|$)`).test(q.replace(String(y), ' '))) return false;
  const name = MONTHS[month - 1];
  const byName = q.includes(name) || q.includes(name.slice(0, 3));
  const byNumber = new RegExp(`(^|\\D)0?${month}(\\D|$)`).test(q.replace(String(y), ' '));
  return byName || byNumber;
}

const namesIn = (v: unknown, header: string) => {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]/) : [];
  const out: string[] = [];
  for (const n of list) {
    const name = str(n, 80);
    if (name && header.includes(norm(name)) && !out.includes(name)) out.push(name);
  }
  return out;
};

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

export function cleanHeader(raw: unknown, headerText: string, today: Date = new Date()) {
  const empty = { title: null, meeting_type: null, meeting_date: null, date_note: null, chairperson: null, secretary: null, attendees: null, apologies: null };
  if (!raw || typeof raw !== 'object') return empty;
  const r = raw as Record<string, unknown>;
  const header = norm(headerText);

  const titleRaw = str(r.title, 120);
  const title = titleRaw && header.includes(norm(titleRaw)) ? titleRaw : null;

  const typeRaw = typeof r.meeting_type === 'string' ? r.meeting_type : '';
  const meeting_type = MEETING_TYPES.includes(typeRaw) && TYPE_WORDS[typeRaw].some((w) => header.includes(w)) ? typeRaw : null;

  const dateRaw = typeof r.meeting_date === 'string' ? r.meeting_date : '';
  const dateQuote = str(r.date_quote, 80);
  let meeting_date: string | null = null;
  let date_note: string | null = null;
  if (dateQuote && header.includes(norm(dateQuote))) {
    if (dateMatchesQuote(dateRaw, dateQuote)) {
      meeting_date = dateRaw;
    } else {
      const guess = dateWithoutYear(dateRaw, dateQuote, today);
      if (guess) {
        meeting_date = guess.date;
        date_note = `The year was not written in the minutes, so it was taken as ${guess.year}.`;
      }
    }
  }

  const chair = str(r.chairperson, 80);
  const sec = str(r.secretary, 80);
  const attendees = namesIn(r.attendees, header);
  const apologies = namesIn(r.apologies, header);

  return {
    title,
    meeting_type,
    meeting_date,
    date_note,
    chairperson: chair && header.includes(norm(chair)) ? chair : null,
    secretary: sec && header.includes(norm(sec)) ? sec : null,
    attendees: attendees.length ? attendees.join(', ') : null,
    apologies: apologies.length ? apologies.join(', ') : null,
  };
}
