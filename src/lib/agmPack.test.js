import { buildAgmPack, agmPackToText } from './agmPack';

const base = { maraeName: 'Test Marae', agmDate: '2027-03-01', today: '2027-01-20' };
const sec = (p, h) => p.sections.find(s => s.heading === h);

test('an empty marae still gets the standard order of business', () => {
  const p = buildAgmPack({ ...base });
  const names = p.sections.map(s => s.heading);
  expect(names[0]).toBe('Karakia and mihi');
  expect(names).toContain('Treasurer’s report');
  expect(names).toContain('Election of trustees and officers');
  expect(names[names.length - 1]).toBe('Karakia to close');
  const text = agmPackToText(p);
  expect(text).toContain('No AGM recorded yet.');
  expect(text).toContain('0 hui held');
});

test('only the last 12 months are counted', () => {
  const p = buildAgmPack({
    ...base,
    meetings: [
      { id: 'a', title: 'Old', meeting_type: 'Trustee Meeting', meeting_date: '2025-05-01' },
      { id: 'b', title: 'New', meeting_type: 'Trustee Meeting', meeting_date: '2026-06-01' },
      { id: 'c', title: 'Another', meeting_type: 'Committee Meeting', meeting_date: '2026-09-01' },
    ],
  });
  const lines = sec(p, 'The year in brief').lines;
  expect(lines[0]).toContain('2 hui held');
  expect(lines[0]).toContain('1 trustee meeting');
  expect(lines[0]).toContain('1 committee meeting');
  expect(lines[0]).not.toContain('meetings');
});

test('decisions and finished jobs in the year are counted, open ones listed', () => {
  const p = buildAgmPack({
    ...base,
    meetings: [{ id: 'm1', title: 'T', meeting_type: 'Trustee Meeting', meeting_date: '2026-08-01' }],
    resolutions: [
      { meeting_id: 'm1', description: 'Buy tables', date_passed: '2026-08-01', status: 'Implemented' },
      { meeting_id: 'm1', description: 'Apply for funding', date_passed: '2026-08-01', status: 'Active' },
    ],
    actions: [
      { meeting_id: 'm1', description: 'Done job', status: 'Completed' },
      { meeting_id: 'm1', description: 'Late job', status: 'Open', due_date: '2026-12-01' },
    ],
  });
  const brief = sec(p, 'The year in brief').lines;
  expect(brief[1]).toContain('2 decisions made');
  expect(brief[2]).toContain('1 job finished');
  expect(brief[3]).toContain('1 job still open');
  expect(sec(p, 'Decisions made this year').lines[1]).toContain('still open');
  expect(sec(p, 'Jobs still open').lines[0]).toContain('no owner yet');
  expect(sec(p, 'Jobs still open').lines[0]).toContain('overdue');
});

test('last AGM is the most recent AGM on or before today', () => {
  const p = buildAgmPack({
    ...base,
    meetings: [
      { id: '1', title: 'AGM 2025', meeting_type: 'AGM', meeting_date: '2025-11-01' },
      { id: '2', title: 'AGM 2026', meeting_type: 'AGM', meeting_date: '2026-11-01' },
    ],
  });
  expect(sec(p, 'Minutes of the last AGM').lines[0]).toContain('AGM 2026');
});

test('maintenance records and overdue jobs', () => {
  const p = buildAgmPack({
    ...base,
    completions: [{ done_on: '2026-10-01' }, { done_on: '2024-01-01' }],
    jobs: [{ name: 'Oven service', due_date: '2026-12-01' }, { name: 'Later', due_date: '2027-06-01' }],
  });
  expect(sec(p, 'The year in brief').lines[4]).toContain('1 maintenance record added');
  const od = sec(p, 'Maintenance jobs overdue now').lines;
  expect(od).toHaveLength(1);
  expect(od[0]).toContain('Oven service');
});

test('lists are capped at 10', () => {
  const resolutions = Array.from({ length: 14 }, (_, i) => ({ meeting_id: 'x', description: `D${i}`, date_passed: '2026-07-01', status: 'Active' }));
  const p = buildAgmPack({ ...base, resolutions });
  expect(sec(p, 'Decisions made this year').lines).toHaveLength(11);
});

test('two of one type is plural, and a full stop does not sit before the date', () => {
  const p = buildAgmPack({
    ...base,
    meetings: [
      { id: 'a', meeting_type: 'Trustee Meeting', meeting_date: '2026-06-01' },
      { id: 'b', meeting_type: 'Trustee Meeting', meeting_date: '2026-07-01' },
    ],
    resolutions: [{ meeting_id: 'a', description: 'Buy tables.', date_passed: '2026-06-01', status: 'Active' }],
  });
  expect(sec(p, 'The year in brief').lines[0]).toContain('2 trustee meetings');
  expect(sec(p, 'Decisions made this year').lines[0]).toBe('Buy tables (1 June 2026), still open');
});

test('the "more" line points to the right place for each list', () => {
  const actions = Array.from({ length: 12 }, (_, i) => ({ meeting_id: 'x', description: `J${i}`, status: 'Open' }));
  const p = buildAgmPack({ ...base, actions });
  expect(sec(p, 'Jobs still open').lines[10]).toBe('…and 2 more (see the Actions tab)');
});
