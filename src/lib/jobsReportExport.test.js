import { groupJobsForReport, buildJobsReportHtml } from './jobsReportExport';

const T = '2027-01-20';
const rows = [
  { title: 'Fix the gate', who: 'Hana', due: '2027-01-10', status: 'open' },
  { title: 'Book the van', who: '', due: '2027-01-10', status: 'open' },
  { title: 'Get quotes', who: '', due: '2027-02-01', status: 'open' },
  { title: 'Order chairs', who: 'Rota', due: '', status: 'in-progress' },
  { title: 'Mow the lawn', who: 'Rota', due: '2027-01-25', status: 'open' },
  { title: 'Paint hall', who: 'Hana', due: '2027-01-22', status: 'open' },
  { title: 'Pay rates', who: 'Hana', due: '2027-01-02', status: 'completed', completedAt: '2027-01-05T09:00:00Z' },
  { title: 'Old job', who: 'Hana', due: '2026-10-02', status: 'completed', completedAt: '2026-10-05T09:00:00Z' },
  { title: 'Dropped job', who: 'Hana', due: '2027-01-30', status: 'cancelled' },
];

test('every open job appears once, in the first group that fits', () => {
  const g = groupJobsForReport(rows, T);
  expect(g.overdue.map(j => j.title)).toEqual(['Fix the gate', 'Book the van']);
  expect(g.needs.map(j => j.title)).toEqual(['Get quotes', 'Order chairs']);
  expect(g.byPerson.map(p => [p.name, p.jobs.map(j => j.title)])).toEqual([
    ['Hana', ['Paint hall']],
    ['Rota', ['Mow the lawn']],
  ]);
  const all = [...g.overdue, ...g.needs, ...g.byPerson.flatMap(p => p.jobs)].map(j => j.title);
  expect(new Set(all).size).toBe(all.length);
});

test('done list keeps only jobs finished in the last 30 days; cancelled jobs are left out', () => {
  const g = groupJobsForReport(rows, T);
  expect(g.done.map(j => j.title)).toEqual(['Pay rates']);
});

test('an overdue job with no owner shows "No owner" and is not repeated under needs', () => {
  const html = buildJobsReportHtml(rows, 'Test Marae', '20 January 2027', T);
  expect(html).toContain('No owner');
  expect(html.match(/Book the van/g)).toHaveLength(1);
  expect(html).toContain('Test Marae jobs');
});

test('job text is escaped', () => {
  const html = buildJobsReportHtml([{ title: '<b>x</b>', who: 'A&B', due: '2027-03-01', status: 'open' }], 'M', 'today', T);
  expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  expect(html).toContain('A&amp;B');
});

test('empty groups say None', () => {
  const html = buildJobsReportHtml([], 'M', 'today', T);
  expect(html.match(/None\./g)).toHaveLength(4);
});
