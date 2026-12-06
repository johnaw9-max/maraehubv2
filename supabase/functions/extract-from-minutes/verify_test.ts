import assert from 'node:assert/strict';
import { amountInText, dateInText, dropOverlaps, fullName, nameInText, verifyFacts } from './verify.ts';

const minutes = 'The wharekai heat pump needs replacing. Sam will get two quotes by 20 December. The trustees agreed to apply to the Community Trust for $5,000 towards kitchen repairs, due 31 January.';
const quote = 'Sam will get two quotes by 20 December';

Deno.test('a person who is in the minutes is kept, one who is not is removed', () => {
  assert.equal(nameInText('Sam Tane', minutes.toLowerCase()), true);
  assert.equal(nameInText('Mere Ihaka', minutes.toLowerCase()), false);
  assert.equal(nameInText('S', minutes.toLowerCase()), false);
});

Deno.test('a due date must be written near the quote', () => {
  const ok = verifyFacts({ kind: 'task', assigned_to: 'Sam', due_date: '2026-12-20' }, quote, minutes);
  assert.equal(ok.item.due_date, '2026-12-20');
  assert.deepEqual(ok.removed, []);
  const bad = verifyFacts({ kind: 'task', assigned_to: 'Sam', due_date: '2026-12-25' }, quote, minutes);
  assert.equal(bad.item.due_date, null);
  assert.deepEqual(bad.removed, ['due date']);
});

Deno.test('an invented person is removed from a job', () => {
  const r = verifyFacts({ kind: 'task', assigned_to: 'Mere Ihaka', due_date: null }, quote, minutes);
  assert.equal(r.item.assigned_to, null);
  assert.deepEqual(r.removed, ['person']);
});

Deno.test('amounts are found with commas, dollar signs and k', () => {
  assert.equal(amountInText(5000, 'apply for $5,000 towards repairs'), true);
  assert.equal(amountInText(5000, 'about 5k for repairs'), true);
  assert.equal(amountInText(5000, 'about 5 thousand for repairs'), true);
  assert.equal(amountInText(7000, 'apply for $5,000 towards repairs'), false);
  assert.equal(amountInText(500, 'apply for $5,000'), false);
});

Deno.test('a grant amount and deadline are checked against their quote', () => {
  const q = 'apply to the Community Trust for $5,000 towards kitchen repairs, due 31 January';
  const ok = verifyFacts({ kind: 'grant', funder: 'Community Trust', amount: 5000, deadline: '2027-01-31' }, q, minutes);
  assert.equal(ok.item.amount, 5000);
  assert.equal(ok.item.deadline, '2027-01-31');
  const bad = verifyFacts({ kind: 'grant', funder: 'Community Trust', amount: 50000, deadline: '2027-02-28' }, q, minutes);
  assert.equal(bad.item.amount, null);
  assert.equal(bad.item.deadline, null);
  assert.deepEqual(bad.removed, ['deadline', 'amount']);
});

Deno.test('day and month are both needed for a date', () => {
  assert.equal(dateInText('2026-12-20', 'by 20 december'), true);
  assert.equal(dateInText('2026-12-20', 'by 20 november'), false);
  assert.equal(dateInText('2026-12-20', 'by the 21st of december'), false);
  assert.equal(dateInText('2026-12-20', 'by 20/12/2026'), true);
});

Deno.test('one line of the minutes is saved under one kind only', () => {
  const q = 'The heat pump stopped working and cannot be repaired.';
  const list = [
    { kind: 'asset', name: 'Heat pump', quote: q },
    { kind: 'risk', description: 'Heat pump failed', quote: q },
    { kind: 'task', description: 'Get quotes', quote: 'Rawiri will get two quotes by 20 December.' },
    { kind: 'decision', description: 'Buy tables', quote: 'Trustees agreed to buy two tables.' },
    { kind: 'asset', name: 'Tables', quote: 'Trustees agreed to buy two tables.' },
  ];
  const out = dropOverlaps(list).map((x) => x.kind);
  assert.deepEqual(out, ['risk', 'task', 'decision']);
});

Deno.test('a first name becomes the full name when the minutes give it one way', () => {
  const m = 'Present: Mere Cooper (Chair), Rawiri Smith. Mere will ask a builder. Rawiri will get quotes.';
  assert.equal(fullName('Rawiri', m), 'Rawiri Smith');
  assert.equal(fullName('Mere', m), 'Mere Cooper');
  assert.equal(fullName('Tui', m), 'Tui');
  assert.equal(fullName('Mere Cooper', m), 'Mere Cooper');
  assert.equal(fullName('Sam', 'Sam Tane and Sam Ihaka attended.'), 'Sam');
  const r = verifyFacts({ kind: 'task', assigned_to: 'Rawiri', due_date: null }, 'Rawiri will get quotes.', m);
  assert.equal(r.item.assigned_to, 'Rawiri Smith');
});
