// The Secretary's "list of records" jobs: blocked dates, contacts, contractors, grants, tasks.
// Each job saves ONLY to the one table it belongs to. Pure functions, no network. Nothing here saves
// anything: it turns the AI's suggestions into draft rows a trustee ticks, and ticked rows into
// the rows for that job's own table.

import { calcRating } from './riskRating';
import { similarity } from './secretaryDoubles';

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());
const lower = (v) => clean(v).toLowerCase();
const digits = (v) => clean(v).replace(/\D/g, '');
const day = (v) => clean(v).slice(0, 10);

export const TRADES = ['Plumber', 'Electrician', 'Builder', 'Roofer', 'Painter', 'Landscaper', 'Cleaning', 'IT', 'Legal', 'Accounting', 'Other'];
export const PRIORITIES = ['High', 'Medium', 'Low'];
export const ASSET_CATEGORIES = ['Building', 'Equipment', 'Vehicle', 'Technology', 'Grounds', 'Inventory', 'Other'];
export const FOCUS_AREAS = ['Cultural', 'Facilities', 'Health & Wellbeing', 'Rangatahi', 'Taonga preservation', 'General'];
export const RISK_CATEGORIES = ['Health & Safety', 'Financial', 'Governance', 'Environmental', 'Reputational'];
export const LEVELS = ['Low', 'Medium', 'High'];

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
    // A job worded a little differently can still be the same job (for example one the minutes already made).
    // Returns 'open' or 'done' for a close match, else null. System jobs (compliance, risks and so on) are never matched.
    matchExisting: (f, existing) => {
      let found = null;
      for (const e of existing || []) {
        if (e.status === 'cancelled') continue;
        if (/^[A-Z]{3,}: /.test(e.title || '') && !/^ACTION: /.test(e.title || '')) continue;
        if (similarity(f.title, e.title) < 0.6) continue;
        if (e.status !== 'completed') return 'open';
        found = 'done';
      }
      return found;
    },
    toPayload: (f) => ({
      title: clean(f.title), description: clean(f.description), assigned_to: clean(f.assigned_to),
      due_date: day(f.due_date) || null, priority: PRIORITIES.includes(clean(f.priority)) ? clean(f.priority) : 'Medium', status: 'open',
    }),
  },
  assets: {
    sentence: 'add things the marae owns to Assets',
    noun: ['asset', 'assets'],
    where: 'Assets',
    table: 'assets',
    resourceType: 'asset',
    existingSelect: 'name, location',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'category', label: 'Type', type: 'select', options: ASSET_CATEGORIES },
      { key: 'location', label: 'Where', type: 'text' },
      { key: 'notes', label: 'Note', type: 'text' },
    ],
    dupKey: (f) => `${lower(f.name)}|${lower(f.location)}`,
    existingKey: (e) => `${lower(e.name)}|${lower(e.location)}`,
    // No entity is chosen, which is the app's own default (it shows under every entity).
    toPayload: (f) => ({
      name: clean(f.name), category: ASSET_CATEGORIES.includes(clean(f.category)) ? clean(f.category) : 'Other',
      location: clean(f.location) || null, notes: clean(f.notes) || null,
    }),
  },
  interest_register: {
    sentence: 'add declared interests to the Interest Register',
    noun: ['declared interest', 'declared interests'],
    where: 'the Interest Register',
    table: 'interest_register',
    resourceType: 'interest',
    existingSelect: 'trustee_name, nature_of_interest',
    fields: [
      { key: 'trustee_name', label: 'Trustee', type: 'text', required: true },
      { key: 'nature_of_interest', label: 'Interest', type: 'text' },
      { key: 'related_matter', label: 'Matter', type: 'text' },
      { key: 'date_declared', label: 'Declared', type: 'date' },
    ],
    dupKey: (f) => `${lower(f.trustee_name)}|${lower(f.nature_of_interest)}`,
    existingKey: (e) => `${lower(e.trustee_name)}|${lower(e.nature_of_interest)}`,
    toPayload: (f) => ({
      trustee_name: clean(f.trustee_name), nature_of_interest: clean(f.nature_of_interest) || null,
      related_matter: clean(f.related_matter) || null, date_declared: day(f.date_declared) || null,
    }),
  },
  goals: {
    sentence: 'add goals to Goals',
    noun: ['goal', 'goals'],
    where: 'Goals',
    table: 'goals',
    resourceType: 'goal',
    existingSelect: 'name',
    fields: [
      { key: 'name', label: 'Goal', type: 'text', required: true },
      { key: 'description', label: 'Detail', type: 'text' },
      { key: 'responsible_name', label: 'Who', type: 'text' },
      { key: 'target_date', label: 'By when', type: 'date' },
      // The app needs a focus area. The AI does not choose it; it starts as the app's own default, General.
      { key: 'focus_area', label: 'Focus area', type: 'select', options: FOCUS_AREAS, required: true, defaultValue: 'General', fromAi: false },
    ],
    dupKey: (f) => lower(f.name),
    existingKey: (e) => lower(e.name),
    toPayload: (f) => ({
      name: clean(f.name), description: clean(f.description) || null, responsible_name: clean(f.responsible_name) || null,
      target_date: day(f.target_date) || null, focus_area: FOCUS_AREAS.includes(clean(f.focus_area)) ? clean(f.focus_area) : 'General',
      status: 'not_started', progress: 0,
    }),
  },
  risks: {
    sentence: 'add risks to the Risk Register (you choose how likely and how serious)',
    noun: ['risk', 'risks'],
    where: 'the Risk Register',
    table: 'risk_register',
    resourceType: 'risk',
    existingSelect: 'risk_description',
    fields: [
      { key: 'risk_description', label: 'Risk', type: 'text', required: true },
      { key: 'category', label: 'Type', type: 'select', options: RISK_CATEGORIES },
      // The Secretary never rates a risk. A trustee chooses both, so each row stays unsaved until they do.
      { key: 'likelihood', label: 'How likely', type: 'select', options: LEVELS, required: true, fromAi: false },
      { key: 'consequence', label: 'How serious', type: 'select', options: LEVELS, required: true, fromAi: false },
      { key: 'controls', label: 'What is done', type: 'text' },
      { key: 'owner', label: 'Who', type: 'text' },
      { key: 'review_date', label: 'Review', type: 'date' },
    ],
    dupKey: (f) => lower(f.risk_description),
    existingKey: (e) => lower(e.risk_description),
    toPayload: (f) => ({
      risk_description: clean(f.risk_description), category: RISK_CATEGORIES.includes(clean(f.category)) ? clean(f.category) : null,
      likelihood: clean(f.likelihood), consequence: clean(f.consequence), risk_rating: calcRating(clean(f.likelihood), clean(f.consequence)),
      controls: clean(f.controls) || null, owner: clean(f.owner) || null, review_date: day(f.review_date) || null, status: 'Open',
    }),
  },
};

// What the Secretary can do, for the "It can" line. Dates is the first job and is handled by secretaryDates.js.
export const SECRETARY_JOB_SENTENCES = [
  'add a list of meeting dates to the Calendar',
  ...Object.values(RECORD_JOBS).map((j) => j.sentence),
  'close or change a job already on Tasks (just type what you want, for example "the van job is done")',
  'answer a compliance question (type your question and end it with a ?)',
  'draft the minutes from rough notes of a hui (paste your notes, then choose the hui)',
  'draft a funding application (type "draft the application for" and the grant, then choose the goal)',
  'find jobs that are saved twice (type "find doubled jobs")',
];

// Draft rows. Anything already in the app starts unticked, so it is never added twice.
export function draftRecordRows(job, items, existing) {
  const spec = RECORD_JOBS[job];
  if (!spec) return [];
  const taken = new Set((existing || []).map(spec.existingKey).filter(Boolean));
  return (items || []).map((it, i) => {
    const fields = {};
    for (const f of spec.fields) fields[f.key] = f.fromAi === false ? (f.defaultValue ?? '') : (it.fields?.[f.key] ?? '');
    const exact = taken.has(spec.dupKey(fields));
    const match = !exact && spec.matchExisting && clean(fields.title) ? spec.matchExisting(fields, existing) : null;
    // A close match to a job that is still open starts unticked. One that was finished is only noted: the same job can come round again.
    const exists = exact || match === 'open';
    const existsLabel = exact ? 'Already added' : match === 'done' ? 'Done before' : match === 'open' ? 'Already on Tasks' : '';
    return { id: `r${i}`, fields, notes: it.notes || [], quote: it.quote || '', exists, existsLabel, tick: !exists };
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
