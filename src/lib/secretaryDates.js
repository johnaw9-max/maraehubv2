// The Secretary's "list of dates" job: turns the AI's suggestions into draft rows a trustee ticks,
// and ticked rows into meetings. Pure functions, no network. Nothing here saves anything.

export const MEETING_TYPES = ['Trustee Meeting', 'AGM', 'Special Meeting', 'Committee Meeting', 'Working Group Meeting'];
export const DEFAULT_TYPE = 'Trustee Meeting';

// Today in New Zealand as YYYY-MM-DD, so "the date has passed" is the trustee's today, not the server's.
export function todayNZ(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const day = (d) => String(d || '').slice(0, 10);
const key = (title, type, date) => `${String(title || '').trim()}|${type}|${day(date)}`;

// What a meeting is called when the pasted text gave no name: its kind.
export function titleFor(row, type) {
  return String(row.title || '').trim() || type;
}

// Draft rows from the AI's suggestions. A date that has passed, or a meeting already in the app
// (same name, kind and date), starts unticked so it is never added by accident.
export function draftRows(items, existingMeetings, today, defaultType = DEFAULT_TYPE) {
  const taken = new Set((existingMeetings || []).map((m) => key(m.title, m.meeting_type, m.meeting_date)));
  return (items || []).map((it, i) => {
    const type = it.meeting_type || defaultType;
    const exists = taken.has(key(titleFor(it, type), type, it.date));
    const past = day(it.date) < today;
    return {
      id: `${i}-${it.date}`,
      date: day(it.date),
      title: it.title || '',
      itemType: it.meeting_type || null,
      note: it.date_note || null,
      exists,
      past,
      tick: !exists && !past,
    };
  });
}

// The rows to save: only ticked rows with a real date. A repeat of the same meeting, or one already
// in the app, is left out. Each is a plain meeting with no minutes, like a repeat meeting.
export function rowsToSave(rows, defaultType, existingMeetings) {
  const taken = new Set((existingMeetings || []).map((m) => key(m.title, m.meeting_type, m.meeting_date)));
  const out = [];
  for (const r of rows) {
    if (!r.tick || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const type = r.itemType || defaultType;
    const title = titleFor(r, type);
    const k = key(title, type, r.date);
    if (taken.has(k)) continue;
    taken.add(k);
    out.push({ title, meeting_type: type, meeting_date: r.date, entity_id: null });
  }
  return out;
}
