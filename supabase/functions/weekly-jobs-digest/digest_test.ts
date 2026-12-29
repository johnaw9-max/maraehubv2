import assert from 'node:assert/strict';
import { groupJobs, composeEmail, addDays, niceDate } from './digest.ts';

const people = [
  { name: 'Maude Maxwell', email: 'maude@example.com' },
  { name: 'Chris Carrington', email: 'chris@example.com' },
  { name: 'No Jobs', email: 'none@example.com' },
];
const today = '2026-12-30';

Deno.test('dates: add days and show them plainly', () => {
  assert.equal(addDays('2026-12-30', 7), '2027-01-06');
  assert.equal(niceDate('2026-12-05'), '5 Dec');
});

Deno.test('each trustee gets only their own jobs, split into overdue and next 7 days', () => {
  const jobs = [
    { title: 'ACTION: Get quotes', due: '2026-12-20', who: 'Maude Maxwell' },
    { title: 'Send the report', due: '2027-01-04', who: ' maude  maxwell ' },
    { title: 'Too far away', due: '2027-02-01', who: 'Maude Maxwell' },
    { title: 'No date', due: null, who: 'Maude Maxwell' },
    { title: 'Not a trustee', due: '2026-12-20', who: 'CM' },
    { title: 'Book the van', due: '2026-12-30', who: 'Chris Carrington' },
    { title: 'Nobody', due: '2026-12-20', who: null },
  ];
  const g = groupJobs(jobs, people, today);
  assert.equal(g.length, 2);
  const maude = g.find((x) => x.person.name === 'Maude Maxwell')!;
  assert.equal(maude.overdue.length, 1);
  assert.equal(maude.overdue[0].days, 10);
  assert.equal(maude.soon.length, 1);
  assert.equal(g.find((x) => x.person.name === 'Chris Carrington')!.soon.length, 1);
  assert.equal(g.some((x) => x.person.name === 'No Jobs'), false);
});

Deno.test('the email is short, plain, and drops the ACTION: label', () => {
  const g = groupJobs([{ title: 'ACTION: Get quotes', due: '2026-12-20', who: 'Maude Maxwell' }], people, today)[0];
  const mail = composeEmail(g, 'https://example.org');
  assert.equal(mail.subject, 'Your jobs this week (1 overdue)');
  assert.ok(mail.body.startsWith('Tēnā koe Maude,'));
  assert.ok(mail.body.includes('- Get quotes — was due 20 Dec (10 days ago)'));
  assert.ok(!mail.body.includes('ACTION:'));
  assert.ok(mail.body.includes('https://example.org'));
});

Deno.test('a long list is cut with a count of the rest', () => {
  const jobs = Array.from({ length: 20 }, (_, i) => ({ title: `Job ${i}`, due: '2026-12-20', who: 'Maude Maxwell' }));
  const mail = composeEmail(groupJobs(jobs, people, today)[0], 'https://x.org');
  assert.ok(mail.body.includes('…and 5 more in MaraeHub.'));
  assert.equal(mail.body.split('\n').filter((l) => l.startsWith('- ')).length, 15);
});
