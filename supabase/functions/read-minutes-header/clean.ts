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

export function cleanHeader(raw: unknown, headerText: string) {
  const empty = { title: null, meeting_type: null, meeting_date: null, chairperson: null, secretary: null, attendees: null, apologies: null };
  if (!raw || typeof raw !== 'object') return empty;
  const r = raw as Record<string, unknown>;
  const header = norm(headerText);

  const titleRaw = str(r.title, 120);
  const title = titleRaw && header.includes(norm(titleRaw)) ? titleRaw : null;

  const typeRaw = typeof r.meeting_type === 'string' ? r.meeting_type : '';
  const meeting_type = MEETING_TYPES.includes(typeRaw) && TYPE_WORDS[typeRaw].some((w) => header.includes(w)) ? typeRaw : null;

  const dateRaw = typeof r.meeting_date === 'string' ? r.meeting_date : '';
  const dateQuote = str(r.date_quote, 80);
  const meeting_date = dateQuote && header.includes(norm(dateQuote)) && dateMatchesQuote(dateRaw, dateQuote) ? dateRaw : null;

  const chair = str(r.chairperson, 80);
  const sec = str(r.secretary, 80);
  const attendees = namesIn(r.attendees, header);
  const apologies = namesIn(r.apologies, header);

  return {
    title,
    meeting_type,
    meeting_date,
    chairperson: chair && header.includes(norm(chair)) ? chair : null,
    secretary: sec && header.includes(norm(sec)) ? sec : null,
    attendees: attendees.length ? attendees.join(', ') : null,
    apologies: apologies.length ? apologies.join(', ') : null,
  };
}
