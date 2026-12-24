// Builds a plain draft AGM pack from what the app already holds for the past year.
// Nothing is saved. The trustees edit the text and print or copy it.
import { isResolutionOpen } from './resolutionStatus';

const MAX_LINES = 10;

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

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// today: 'YYYY-MM-DD'. The year is the 12 months up to today.
export function buildAgmPack({ maraeName, agmDate, today, meetings = [], actions = [], resolutions = [], completions = [], jobs = [] }) {
  const start = new Date(`${today}T12:00:00`);
  start.setFullYear(start.getFullYear() - 1);
  const startStr = start.toISOString().slice(0, 10);
  const inYear = d => !!d && d >= startStr && d <= today;

  const dateOfMeeting = {};
  meetings.forEach(m => { dateOfMeeting[m.id] = m.meeting_date; });

  const yearMeetings = meetings.filter(m => inYear(m.meeting_date));
  const lastAgm = meetings
    .filter(m => m.meeting_type === 'AGM' && m.meeting_date && m.meeting_date <= today)
    .sort((a, b) => (a.meeting_date < b.meeting_date ? 1 : -1))[0];

  const yearDecisions = resolutions
    .filter(r => inYear(r.date_passed || dateOfMeeting[r.meeting_id]))
    .sort((a, b) => String(a.date_passed || dateOfMeeting[a.meeting_id]).localeCompare(String(b.date_passed || dateOfMeeting[b.meeting_id])))
    .map(r => {
      const d = r.date_passed || dateOfMeeting[r.meeting_id];
      return `${String(r.description || 'Decision').trim().replace(/[.]+$/, '')} (${nz(d)})${isResolutionOpen(r.status) ? ', still open' : ''}`;
    });

  const yearActions = actions.filter(a => inYear(dateOfMeeting[a.meeting_id]));
  const finishedJobs = yearActions.filter(a => a.status === 'Completed').length;
  const openJobs = actions
    .filter(a => a.status !== 'Completed')
    .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')))
    .map(a => `${a.description || 'Job'}${a.assigned_to ? ` (${a.assigned_to})` : ' (no owner yet)'}${a.due_date ? `, due ${nz(a.due_date)}${a.due_date < today ? ' – overdue' : ''}` : ', no date yet'}`);

  const doneRecords = completions.filter(c => inYear(c.done_on)).length;
  const overdueJobs = jobs
    .filter(j => j.due_date && j.due_date < today)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .map(j => `${j.name} – overdue since ${nz(j.due_date)}`);

  const byType = {};
  yearMeetings.forEach(m => { const t = m.meeting_type || 'Meeting'; byType[t] = (byType[t] || 0) + 1; });
  const typeText = Object.keys(byType).map(t => `${byType[t]} ${t.toLowerCase()}${byType[t] === 1 ? '' : 's'}`).join(', ');

  const sections = [
    { heading: 'Karakia and mihi', lines: [] },
    { heading: 'Apologies', lines: [] },
    { heading: 'Minutes of the last AGM', lines: lastAgm ? [`${lastAgm.title || 'Last AGM'} – ${nz(lastAgm.meeting_date)}`] : [], empty: 'No AGM recorded yet.' },
    { heading: 'Matters arising', lines: [] },
    {
      heading: 'The year in brief',
      lines: [
        `${plural(yearMeetings.length, 'hui', 'hui')} held${typeText ? ` (${typeText})` : ''}`,
        `${plural(yearDecisions.length, 'decision', 'decisions')} made`,
        `${plural(finishedJobs, 'job', 'jobs')} finished`,
        `${plural(openJobs.length, 'job', 'jobs')} still open`,
        `${plural(doneRecords, 'maintenance record', 'maintenance records')} added`,
      ],
    },
    { heading: 'Decisions made this year', lines: cap(yearDecisions, 'the Decision Register'), empty: 'No decisions recorded this year.' },
    { heading: 'Jobs still open', lines: cap(openJobs, 'the Actions tab'), empty: 'No open jobs.' },
    { heading: 'Maintenance jobs overdue now', lines: cap(overdueJobs, 'the Maintenance Schedule'), empty: 'Nothing overdue.' },
    { heading: 'Treasurer’s report', lines: [] },
    { heading: 'Election of trustees and officers', lines: [] },
    { heading: 'General business', lines: [] },
    { heading: 'Date of the next AGM', lines: [] },
    { heading: 'Karakia to close', lines: [] },
  ];
  return { maraeName: maraeName || '', agmDate: agmDate || '', sections };
}

export function agmPackToText(pack) {
  const head = [pack.maraeName, 'AGM pack', pack.agmDate ? nz(pack.agmDate) : ''].filter(Boolean).join(' – ');
  const body = pack.sections.map((s, i) => {
    const lines = s.lines.length ? s.lines.map(l => `   - ${l}`) : (s.empty ? [`   ${s.empty}`] : []);
    return [`${i + 1}. ${s.heading}`, ...lines].join('\n');
  });
  return `${head}\n\n${body.join('\n\n')}\n`;
}
