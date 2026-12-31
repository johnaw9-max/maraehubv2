import assert from 'node:assert/strict';
import { pickTop3, composeAsk } from './top3.ts';

const today = '2026-12-30';
const me = 'Maude Maxwell';
const jobs = [
  { title: 'ACTION: Get quotes', due: '2026-12-20', who: 'Maude Maxwell' },      // 10 days overdue
  { title: 'Fix the gate', due: '2026-12-27', who: ' maude  maxwell ' },          // 3 days overdue
  { title: 'Send report', due: '2027-01-03', who: 'Maude Maxwell' },             // due soon
  { title: 'Order flax', due: '2027-01-01', who: 'Maude Maxwell' },              // due sooner
  { title: 'Old thing', due: '2026-03-01', who: 'Maude Maxwell' },               // stale
  { title: 'Not hers', due: '2026-12-01', who: 'Chris Carrington' },
  { title: 'Nobody owns this', due: '2026-12-01', who: null },
  { title: 'Far away', due: '2027-03-01', who: 'Maude Maxwell' },
  { title: 'No date', due: null, who: 'Maude Maxwell' },
];

Deno.test('top 3: overdue first (oldest first), then due soon, only her own jobs', () => {
  const p = pickTop3(jobs, me, today);
  assert.deepEqual(p.map((x) => x.title), ['Get quotes', 'Fix the gate', 'Order flax']);
});

Deno.test('very old overdue is asked "still needed?" and only fills a spare place', () => {
  const few = [{ title: 'Old thing', due: '2026-03-01', who: me }, { title: 'Send report', due: '2027-01-03', who: me }];
  const p = pickTop3(few, me, today);
  assert.deepEqual(p.map((x) => x.kind), ['soon', 'stale']);
  const full = pickTop3(jobs, me, today);
  assert.ok(!full.some((x) => x.kind === 'stale'));
});

Deno.test('never picks other people or unowned jobs, and nothing for someone with no jobs', () => {
  assert.deepEqual(pickTop3(jobs, 'Chris Carrington', today).map((x) => x.title), ['Not hers']);
  assert.deepEqual(pickTop3(jobs, 'Nobody Here', today), []);
});

Deno.test('message is short, plain and says what to choose', () => {
  const m = composeAsk(me, pickTop3(jobs, me, today), 2);
  assert.equal(m.subject, '3 things need you this week');
  assert.ok(m.body.includes('1. Get quotes — was due 20 Dec (10 days ago)'));
  assert.ok(m.body.includes('Done, Next week, or Not mine'));
  assert.ok(m.body.includes('2 more are waiting'));
});
