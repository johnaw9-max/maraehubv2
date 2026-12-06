// Turns what was read from the top of the minutes into the starting values of the meeting
// form. Anything not found stays blank, so the trustee must fill it in. Pure, so it can be tested.
const FOUND_LABELS = [
  ['title', 'title'], ['meeting_date', 'date'], ['meeting_type', 'type'],
  ['chairperson', 'chairperson'], ['secretary', 'secretary'],
  ['attendees', 'who was there'], ['apologies', 'apologies'],
];

export function headerToForm(minutes, details, base) {
  const d = details || {};
  const form = { ...base, minutes: minutes.trim() };
  if (d.title) form.title = d.title;
  if (d.meeting_type) form.meeting_type = d.meeting_type;
  if (d.meeting_date) form.meeting_date = d.meeting_date;
  if (d.chairperson) form.chairperson = d.chairperson;
  if (d.secretary) form.secretary = d.secretary;
  if (d.attendees) form.attendees = d.attendees;
  if (d.apologies) form.apologies = d.apologies;
  return form;
}

export function foundSummary(details) {
  const d = details || {};
  const found = FOUND_LABELS.filter(([k]) => d[k]).map(([, label]) => label);
  const missing = ['title', 'meeting_date'].filter(k => !d[k]).map(k => (k === 'title' ? 'title' : 'date'));
  return { found, missing, dateNote: d.date_note || null };
}

// Storage keys accept only plain characters, so a file name with spaces, macrons, brackets
// or dashes of another kind is made safe. The original name is still shown to the trustee.
export function safeFileName(name) {
  const dot = String(name).lastIndexOf('.');
  const ext = dot > 0 ? String(name).slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
  const base = (dot > 0 ? String(name).slice(0, dot) : String(name))
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'minutes';
  return base + ext;
}
