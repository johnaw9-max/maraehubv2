import { buildAgenda, agendaToText } from './huiAgenda';

const base = { maraeName: 'Test Marae', meetingDate: '2027-02-10', today: '2027-01-20' };

test('an empty marae still gets the standard order of business', () => {
  const a = buildAgenda({ ...base });
  const names = a.sections.map(s => s.heading);
  expect(names[0]).toBe('Karakia and mihi');
  expect(names).toContain('Declarations of interest');
  expect(names[names.length - 1]).toBe('Karakia to close');
  expect(agendaToText(a)).toContain('No open jobs.');
});

test('open jobs come in due order, completed ones are left out, overdue is flagged', () => {
  const a = buildAgenda({
    ...base,
    actions: [
      { description: 'Later job', assigned_to: 'Ana', due_date: '2027-03-01', status: 'Open' },
      { description: 'Done job', assigned_to: 'Ben', due_date: '2027-01-01', status: 'Completed' },
      { description: 'Late job', assigned_to: null, due_date: '2027-01-05', status: 'In Progress' },
    ],
  });
  const lines = a.sections.find(s => s.heading === 'Jobs from last time').lines;
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain('Late job');
  expect(lines[0]).toContain('overdue');
  expect(lines[1]).toContain('(Ana)');
  expect(lines.join(' ')).not.toContain('Done job');
});

test('only open decisions are listed', () => {
  const a = buildAgenda({ ...base, resolutions: [
    { title: 'Fix the roof', status: 'Active' },
    { title: 'Old thing', status: 'Superseded' },
  ] });
  const lines = a.sections.find(s => s.heading === 'Decisions to follow up').lines;
  expect(lines).toEqual(['Fix the roof']);
});

test('maintenance jobs show only if overdue or due within 30 days', () => {
  const a = buildAgenda({ ...base, jobs: [
    { name: 'Fire extinguishers', due_date: '2027-01-30' },
    { name: 'Generator', due_date: '2027-06-01' },
    { name: 'Exits', due_date: '2026-12-01' },
  ] });
  const lines = a.sections.find(s => s.heading.startsWith('Maintenance jobs')).lines;
  expect(lines).toHaveLength(2);
  expect(lines.join(' ')).not.toContain('Generator');
  expect(lines[0]).toContain('Exits');
});

test('long lists are cut to 10 with a pointer to the full list', () => {
  const actions = Array.from({ length: 14 }, (_, i) => ({ description: `Job ${i}`, due_date: '2027-03-01', status: 'Open' }));
  const lines = buildAgenda({ ...base, actions }).sections.find(s => s.heading === 'Jobs from last time').lines;
  expect(lines).toHaveLength(11);
  expect(lines[10]).toContain('4 more');
});

test('the last hui is the most recent one on or before today', () => {
  const a = buildAgenda({ ...base, meetings: [
    { title: 'Old', meeting_date: '2026-10-01' },
    { title: 'Last', meeting_date: '2026-12-10' },
    { title: 'Future', meeting_date: '2027-03-01' },
  ] });
  expect(a.sections.find(s => s.heading === 'Minutes of the last hui').lines[0]).toContain('Last');
});

test('jobs with no owner or no date say so, so trustees can sort it out at the hui', () => {
  const a = buildAgenda({ ...base, actions: [
    { description: 'No one has this', assigned_to: null, due_date: null, status: 'Open' },
  ] });
  const line = a.sections.find(s => s.heading === 'Jobs from last time').lines[0];
  expect(line).toContain('no owner yet');
  expect(line).toContain('no date yet');
});

test('the maintenance heading says overdue as well as due soon', () => {
  const a = buildAgenda({ ...base });
  expect(a.sections.some(s => s.heading === 'Maintenance jobs overdue or due in the next 30 days')).toBe(true);
});

test('the "more" line points to the right place for each list', () => {
  const resolutions = Array.from({ length: 12 }, (_, i) => ({ description: `D${i}`, status: 'Active' }));
  const jobs = Array.from({ length: 12 }, (_, i) => ({ name: `M${i}`, due_date: '2027-01-01' }));
  const a = buildAgenda({ ...base, resolutions, jobs });
  expect(a.sections.find(s => s.heading === 'Decisions to follow up').lines[10]).toBe('…and 2 more (see the Decision Register)');
  expect(a.sections.find(s => s.heading.startsWith('Maintenance jobs')).lines[10]).toBe('…and 2 more (see the Maintenance Schedule)');
});
