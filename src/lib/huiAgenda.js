// Builds a plain draft agenda for the next hui from what the app already holds.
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

// today: 'YYYY-MM-DD'. soonDays: how far ahead counts as "coming due".
export function buildAgenda({ maraeName, meetingDate, today, meetings = [], actions = [], resolutions = [], jobs = [], soonDays = 30 }) {
  const past = meetings
    .filter(m => m.meeting_date && m.meeting_date <= today)
    .sort((a, b) => (a.meeting_date < b.meeting_date ? 1 : -1))[0];

  const openActions = actions
    .filter(a => a.status !== 'Completed')
    .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')))
    .map(a => {
      const who = a.assigned_to ? ` (${a.assigned_to})` : ' (no owner yet)';
      const due = a.due_date ? `, due ${nz(a.due_date)}${a.due_date < today ? ' – overdue' : ''}` : ', no date yet';
      return `${a.description || 'Job'}${who}${due}`;
    });

  const openDecisions = resolutions
    .filter(r => isResolutionOpen(r.status))
    .map(r => `${r.title || r.description || 'Decision'}`);

  const limit = new Date(`${today}T12:00:00`);
  limit.setDate(limit.getDate() + soonDays);
  const limitStr = limit.toISOString().slice(0, 10);
  const dueJobs = jobs
    .filter(j => j.due_date && j.due_date <= limitStr)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .map(j => `${j.name} – ${j.due_date < today ? 'overdue since' : 'due'} ${nz(j.due_date)}`);

  const sections = [
    { heading: 'Karakia and mihi', lines: [] },
    { heading: 'Apologies', lines: [] },
    { heading: 'Declarations of interest', lines: [] },
    { heading: 'Minutes of the last hui', lines: past ? [`${past.title || 'Last hui'} – ${nz(past.meeting_date)}`] : [] },
    { heading: 'Jobs from last time', lines: cap(openActions, 'the Actions tab'), empty: 'No open jobs.' },
    { heading: 'Decisions to follow up', lines: cap(openDecisions, 'the Decision Register'), empty: 'None open.' },
    { heading: `Maintenance jobs overdue or due in the next ${soonDays} days`, lines: cap(dueJobs, 'the Maintenance Schedule'), empty: 'Nothing overdue or due soon.' },
    { heading: 'General business', lines: [] },
    { heading: 'Date of the next hui', lines: [] },
    { heading: 'Karakia to close', lines: [] },
  ];
  return { maraeName: maraeName || '', meetingDate: meetingDate || '', sections };
}

export function agendaToText(agenda) {
  const head = [agenda.maraeName, 'Agenda', agenda.meetingDate ? nz(agenda.meetingDate) : ''].filter(Boolean).join(' – ');
  const body = agenda.sections.map((s, i) => {
    const lines = s.lines.length ? s.lines.map(l => `   - ${l}`) : (s.empty ? [`   ${s.empty}`] : []);
    return [`${i + 1}. ${s.heading}`, ...lines].join('\n');
  });
  return `${head}\n\n${body.join('\n\n')}\n`;
}
