// Builds a plain handover pack for one role from what the app already holds.
// The role note (five fixed questions) comes first, then the open items that carry the person's name.
// Nothing is saved. The trustees edit the text and print or copy it.

const MAX_LINES = 10;

export const ROLE_QUESTIONS = [
  { key: 'what_it_does', label: 'What does this job involve?', example: 'e.g. Take the minutes, send the agenda, keep the trustee list.', draft: 'Helps run the marae and looks after the duties on this card.' },
  { key: 'where_things_are', label: 'Where are the things I need?', example: 'e.g. Minutes and the charter are in the Drive folder called Secretary.', draft: 'Files are in Documents. Ask the Secretary where anything else is kept.' },
  { key: 'who_to_ask', label: 'Who can I ask?', example: 'e.g. The chair, or the person who had the job before.', draft: 'Ask the Chairperson, or the person who had this job before.' },
  { key: 'due_this_year', label: 'What is due this year?', example: 'e.g. The AGM, the annual return, insurance renewal.', draft: 'AGM. Annual return. Insurance renewal.' },
  { key: 'open_now', label: 'What is open right now?', example: 'e.g. Waiting on the accountant for the accounts.', draft: 'Anything started and not finished, like a quote or a repair.' },
];

function nz(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${String(dateStr).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

function cap(lines, where) {
  if (lines.length <= MAX_LINES) return lines;
  return [...lines.slice(0, MAX_LINES), `…and ${lines.length - MAX_LINES} more (see ${where})`];
}

function tokens(s) {
  return String(s || '').toLowerCase().replace(/[^a-zāēīōūŋ ]+/g, ' ').split(/\s+/).filter(Boolean);
}

// Same person? Equal names match. "John W" matches "John Williams" (same first name, last name starts with the same letter).
// A single first name matches a full name with that first name. Anything else does not match.
export function sameName(a, b) {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.length || !y.length) return false;
  if (x.join(' ') === y.join(' ')) return true;
  if (x[0] !== y[0]) return false;
  if (x.length === 1 || y.length === 1) return true;
  const lx = x[x.length - 1];
  const ly = y[y.length - 1];
  return lx === ly || (Math.min(lx.length, ly.length) === 1 && lx[0] === ly[0]);
}

function dueText(date, today) {
  if (!date) return ', no date yet';
  return `, due ${nz(date)}${date < today ? ' – overdue' : ''}`;
}

const byDate = (a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999'));

// person: the name whose open items to include. today: 'YYYY-MM-DD'.
export function buildHandoverPack({
  maraeName, role, note, person, today, duties = [],
  actions = [], tasks = [], jobs = [], risks = [], grants = [], projects = [], goals = [],
  incidents = [], reminders = [], decisions = [],
}) {
  const mine = o => sameName(o, person);
  const hasPerson = tokens(person).length > 0;

  const openActions = actions.filter(a => a.status !== 'Completed');
  const jobLines = [
    ...openActions.filter(a => mine(a.assigned_to)).map(a => ({ date: a.due_date, text: `${a.description || 'Job'}${dueText(a.due_date, today)}` })),
    ...tasks.filter(t => !t.completed_at && !['completed', 'cancelled'].includes(t.status) && mine(t.assigned_to))
      .map(t => ({ date: t.due_date, text: `${t.title || 'Task'}${dueText(t.due_date, today)}` })),
  ].sort(byDate).map(x => x.text);

  const maintenance = jobs
    .filter(j => !j.not_applicable_at && mine(j.responsible_name))
    .map(j => ({ date: j.due_date, text: `${j.name}${dueText(j.due_date, today)}` }))
    .sort(byDate).map(x => x.text);

  const riskLines = risks.filter(r => r.status !== 'Closed' && mine(r.owner)).map(r => r.risk_description || 'Risk');
  const grantLines = grants.filter(g => !['approved', 'declined'].includes(g.status) && mine(g.owner))
    .map(g => `${g.name}${g.funder ? ` (${g.funder})` : ''}${g.status ? `, ${g.status}` : ''}`);
  const projectLines = projects.filter(p => p.status !== 'completed' && mine(p.lead))
    .map(p => `${p.name || 'Project'}${dueText(p.due_date, today)}`);
  const goalLines = goals.filter(g => g.status !== 'completed' && mine(g.responsible_name)).map(g => g.name || 'Goal');

  const incidentLines = incidents.filter(i => !i.resolved && mine(i.responsible_name))
    .map(i => `${i.title || 'Incident'}${i.follow_up_date ? `, follow up ${nz(i.follow_up_date)}` : ''}`);
  const reminderLines = reminders.filter(r => mine(r.owner))
    .map(r => ({ date: r.due_date, text: `${r.type || 'Service'}${dueText(r.due_date, today)}` }))
    .sort(byDate).map(x => x.text);

  const decisionLines = decisions.map(r => `${r.resolution_number ? `${r.resolution_number} · ` : ''}${r.description || 'Decision'}${r.date_passed ? ` – passed ${nz(r.date_passed)}` : ''}${r.status ? ` (${r.status})` : ''}`);

  const noOwnerLines = openActions.filter(a => !String(a.assigned_to || '').trim())
    .map(a => ({ date: a.due_date, text: `${a.description || 'Job'}${dueText(a.due_date, today)}` }))
    .sort(byDate).map(x => x.text);

  const noteLines = ROLE_QUESTIONS.map(q => {
    const answer = String((note && note[q.key]) || '').trim();
    return { heading: q.label, answer };
  });

  const personParts = [
    { heading: 'Open jobs with this name on them', short: 'open jobs', lines: cap(jobLines, 'the Actions tab') },
    { heading: 'Maintenance and compliance jobs with this name', short: 'maintenance and compliance jobs', lines: cap(maintenance, 'the Maintenance Schedule') },
    { heading: 'Projects', short: 'projects', lines: cap(projectLines, 'Projects') },
    { heading: 'Grants', short: 'grants', lines: cap(grantLines, 'Grants') },
    { heading: 'Risks', short: 'risks', lines: cap(riskLines, 'the Risk Register') },
    { heading: 'Goals', short: 'goals', lines: cap(goalLines, 'Goals') },
  ];
  const personSections = !hasPerson
    ? [{ heading: 'Jobs with a name on them', lines: [], empty: 'No name given. Pick a name above to see their jobs.' }]
    : [
      ...personParts.filter(x => x.lines.length).map(x => ({ heading: x.heading, lines: x.lines, empty: '' })),
      ...(personParts.some(x => !x.lines.length)
        ? [{ heading: 'Nothing found under this name', lines: [personParts.filter(x => !x.lines.length).map(x => x.short).join(', ')], empty: '' }]
        : []),
    ];

  const sections = [
    { heading: 'What this role looks after', lines: duties.map(String), empty: 'Nothing listed yet.' },
    ...(noteLines.some(n => n.answer)
      ? noteLines.map(n => ({ heading: n.heading, lines: n.answer ? n.answer.split('\n').map(l => l.trim()).filter(Boolean) : [], empty: 'Not written yet.' }))
      : [{ heading: 'Role note', lines: [], empty: 'No role note written yet. Add one on the role card.' }]),
    ...personSections,
    ...(incidentLines.length ? [{ heading: 'Incidents to follow up', lines: cap(incidentLines, 'Incidents'), empty: '' }] : []),
    ...(reminderLines.length ? [{ heading: 'Service reminders', lines: cap(reminderLines, 'Assets'), empty: '' }] : []),
    ...(decisionLines.length ? [{ heading: 'Decisions this person is involved in', lines: cap(decisionLines, 'Decisions'), empty: '' }] : []),
    { heading: 'Open jobs with no name on them', lines: cap(noOwnerLines, 'the Actions tab'), empty: 'None.' },
  ];
  return { maraeName: maraeName || '', role: role || '', person: person || '', sections };
}

export function handoverPackToText(pack) {
  const head = [pack.maraeName, pack.role ? `${pack.role} handover` : 'Handover'].filter(Boolean).join(' – ');
  const who = pack.person ? `Open items found under the name: ${pack.person}. They are the ones with this name on them, whatever the role.` : '';
  const body = pack.sections.map((s, i) => {
    const lines = s.lines.length ? s.lines.map(l => `   - ${l}`) : (s.empty ? [`   ${s.empty}`] : []);
    return [`${i + 1}. ${s.heading}`, ...lines].join('\n');
  });
  return `${head}\n${who ? `${who}\n` : ''}\n${body.join('\n\n')}\n`;
}
