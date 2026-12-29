import assert from 'node:assert/strict';
const assertEquals = (a: unknown, b: unknown) => assert.deepEqual(a, b);
import { asTaskChanges, MINUTES_CHECK_PROMPT } from './minutes_check.ts';
import { cleanTaskChanges } from './task_changes.ts';

const tasks = [
  { id: 't1', title: 'ACTION: Send year-end report to Mamae', status: 'open', assigned_to: 'Chris', due_date: null, priority: 'High' },
  { id: 't2', title: 'Fix the gate', status: 'open', assigned_to: null, due_date: null, priority: 'Medium' },
];

Deno.test('asTaskChanges always says task_changes', () => {
  assertEquals(asTaskChanges({ job: 'unknown', items: [{ a: 1 }] }), { job: 'task_changes', items: [{ a: 1 }] });
  assertEquals(asTaskChanges(null), { job: 'task_changes', items: [] });
  assertEquals(asTaskChanges({ job: 'x' }), { job: 'task_changes', items: [] });
});

Deno.test('the prompt asks only for existing jobs', () => {
  assertEquals(MINUTES_CHECK_PROMPT.includes('ALREADY exist'), true);
});

Deno.test('a done statement in the minutes closes only the job that fits, and only with a quote from the minutes', () => {
  const minutes = 'Gate fix done. Other business: nil.';
  const raw = asTaskChanges({ items: [
    { task_words: 'gate fix', done: true, quote: 'Gate fix done' },
    { task_words: 'roof', done: true, quote: 'Roof done' }, // not in the minutes: dropped
  ] });
  const r = cleanTaskChanges(raw, minutes, tasks);
  assertEquals(r.items.length, 1);
  assertEquals(r.items[0].task_id, 't2');
  assertEquals(r.items[0].changes.done, true);
  assertEquals(r.skipped, 1);
});
