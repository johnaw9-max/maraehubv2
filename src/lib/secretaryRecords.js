// The Secretary's "list of records" jobs: blocked dates, contacts, contractors, grants, tasks.
// Each job saves ONLY to the one table it belongs to. Pure functions, no network. Nothing here saves
// anything: it turns the AI's suggestions into draft rows a trustee ticks, and ticked rows into
// the rows for that job's own table.

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());
const lower = (v) => clean(v).toLowerCase();
const digits = (v) => clean(v).replace(/\D/g, '');
const day = (v) => clean(v).slice(0, 10);

export const TRADES = ['Plumber', 'Electrician', 'Builder', 'Roofer', 'Painter', 'Landscaper', 'Cleaning', 'IT', 'Legal', 'Accounting', 'Other'];
export const PRIORITIES = ['High', 'Medium', 'Low'];

export const RECORD_JOBS = {
  blocked_dates: {
    sentence: 'add dates the marae is closed to the Calendar',
    noun: ['blocked date', 'blocked dates'],
    where: 'the Calendar',
    table: 'blocked_dates',
    resourceType: 'blocked_date',
    existingSelect: 'from_date, to_date',
    fields: [
      { key: 'from_date', label: 'From', type: 'date', required: true },
      { key: 'to_date', label: 'To', type: 'date' },
      { key: 'reason', label: 'Reason', type: 'text' },
    ],
    dupKey: (f) => `${day(f.from_date)}|${day(f.to_date || f.from_date)}`,
    existingKey: (e) => `${day(e.from_date)}|${day(e.to_date || e.from_date)}`,
    toPayload: (f) => ({ from_date: day(f.from_date), to_date: day(f.to_date || f.from_date), reason: clean(f.reason) || 'Blocked' }),
  },
  contacts: {
    sentence: 'add a list of people to Contacts',
    noun: ['contact', 'contacts'],
    where: 'Contacts',
    table: 'contacts',
    resourceType: 'contact',
    existingSelect: 'full_name, phone',
    fields: [
      { key: 'full_name', label: 'Name', type: 'text', required: true },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'notes', label: 'Note', type: 'text' },
    ],
    dupKey: (f) => `${lower(f.full_name)}|${digits(f.phone)}`,
    existingKey: (e) => `${lower(e.full_name)}|${digits(e.phone)}`,
    toPayload: (f) => ({ full_name: clean(f.full_name), phone: clean(f.phone) || null, email: clean(f.email) || null, notes: clean(f.notes) || null }),
  },
  contractors: {
    sentence: 'add tradespeople and businesses to Contractors',
    noun: ['contractor', 'contractors'],
    where: 'Contractors',
    table: 'contractors',
    resourceType: 'contractor',
    existingSelect: 'name',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'trade', label: 'Trade', type: 'select', options: TRADES },
      { key: 'company', label: 'Company', type: 'text' },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'address', label: 'Address', type: 'text' },
      { key: 'notes', label: 'Note', type: 'text' },
    ],
    dupKey: (f) => lower(f.name),
    existingKey: (e) => lower(e.name),
    toPayload: (f) => ({
      name: clean(f.name), trade: TRADES.includes(clean(f.trade)) ? clean(f.trade) : 'Other',
      company: clean(f.company) || null, phone: clean(f.phone) || null, email: clean(f.email) || null,
      address: clean(f.address) || null, notes: clean(f.notes) || null,
    }),
  },
  grants: {
    sentence: 'add grants and funders to Grants, from a list or a funder\u2019s letter',
    noun: ['grant', 'grants'],
    where: 'Grants',
    table: 'grants',
    resourceType: 'grant',
    existingSelect: 'name, deadline',
    fields: [
      { key: 'name', label: 'Grant', type: 'text', required: true },
      { key: 'funder', label: 'Funder', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'number' },
      { key: 'deadline', label: 'Closes', type: 'date' },
      { key: 'notes', label: 'Note', type: 'text' },
    ],
    dupKey: (f) => `${lower(f.name)}|${day(f.deadline)}`,
    existingKey: (e) => `${lower(e.name)}|${day(e.deadline)}`,
    toPayload: (f) => ({
      name: clean(f.name), funder: clean(f.funder) || null,
      amount: clean(f.amount) && Number.isFinite(Number(f.amount)) ? Number(f.amount) : null,
      deadline: day(f.deadline) || null, notes: clean(f.notes) || null,
      category: 'Other', status: 'researching',
    }),
  },
  tasks: {
    sentence: 'add jobs to Tasks, for example from minutes',
    noun: ['task', 'tasks'],
    where: 'Tasks',
    table: 'tasks',
    resourceType: 'task',
    existingSelect: 'title, due_date, status',
    fields: [
      { key: 'title', label: 'Job', type: 'text', required: true },
      { key: 'assigned_to', label: 'Who', type: 'text' },
      { key: 'due_date', label: 'By when', type: 'date' },
      { key: 'priority', label: 'Priority', type: 'select', options: PRIORITIES },
      { key: 'description', label: 'Detail', type: 'text' },
    ],
    dupKey: (f) => `${lower(f.title)}|${day(f.due_date)}`,
    existingKey: (e) => (['completed', 'cancelled'].includes(e.status) ? null : `${lower(e.title)}|${day(e.due_date)}`),
    toPayload: (f) => ({
      title: clean(f.title), description: clean(f.description), assigned_to: clean(f.assigned_to),
      due_date: day(f.due_date) || null, priority: PRIORITIES.includes(clean(f.priority)) ? clean(f.priority) : 'Medium', status: 'open',
    }),
  },
};

// What the Secretary can do, for the "It can" line. Dates is the first job and is handled by secretaryDates.js.
export const SECRETARY_JOB_SENTENCES = [
  'add a list of meeting dates to the Calendar',
  ...Object.values(RECORD_JOBS).map((j) => j.sentence),
];

// Draft rows. Anything already in the app starts unticked, so it is never added twice.
export function draftRecordRows(job, items, existing) {
  const spec = RECORD_JOBS[job];
  if (!spec) return [];
  const taken = new Set((existing || []).map(spec.existingKey).filter(Boolean));
  return (items || []).map((it, i) => {
    const fields = {};
    for (const f of spec.fields) fields[f.key] = it.fields?.[f.key] ?? '';
    const exists = taken.has(spec.dupKey(fields));
    return { id: `r${i}`, fields, notes: it.notes || [], quote: it.quote || '', exists, tick: !exists };
  });
}

// The rows to save: ticked, with every required field filled, and no repeat of another row or of
// something already there. Each is shaped for that job's own table.
export function recordsToSave(job, rows, existing) {
  const spec = RECORD_JOBS[job];
  if (!spec) return [];
  const taken = new Set((existing || []).map(spec.existingKey).filter(Boolean));
  const out = [];
  for (const r of rows || []) {
    if (!r.tick) continue;
    if (spec.fields.some((f) => f.required && !clean(r.fields[f.key]))) continue;
    if (spec.fields.some((f) => f.type === 'date' && clean(r.fields[f.key]) && !/^\d{4}-\d{2}-\d{2}$/.test(clean(r.fields[f.key])))) continue;
    const k = spec.dupKey(r.fields);
    if (taken.has(k)) continue;
    taken.add(k);
    out.push(spec.toPayload(r.fields));
  }
  return out;
}

export const nounFor = (job, n) => RECORD_JOBS[job].noun[n === 1 ? 0 : 1];
