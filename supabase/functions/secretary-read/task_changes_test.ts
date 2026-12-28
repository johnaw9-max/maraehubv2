import assert from 'node:assert/strict';
import { cleanTaskChanges, matchTask, keyWords, isLinkedTask } from './task_changes.ts';

const TODAY = new Date(Date.UTC(2026, 11, 29));
const tasks = [
  { id: 't1', title: 'Fix the van brakes', status: 'open', assigned_to: 'Hemi', due_date: '2027-01-10', priority: 'Medium' },
  { id: 't2', title: 'Renew building insurance', status: 'open', assigned_to: null, due_date: '2027-02-01', priority: 'High' },
  { id: 't3', title: 'Paint the wharekai', status: 'in-progress', assigned_to: 'Aroha', due_date: null, priority: 'Low' },
  { id: 't4', title: 'Paint the fence', status: 'open', assigned_to: null, due_date: null, priority: 'Low' },
  { id: 't5', title: 'OVERDUE: Fire safety check', status: 'open', description: '[source_type:compliance] [source_id:x]' },
  { id: 't7', title: 'ACTION: repair this tap', status: 'open', description: '[source_id:abc]' },
  { id: 't6', title: 'Old finished job', status: 'completed' },
];
const run = (items: unknown[], text: string) => cleanTaskChanges({ job: 'task_changes', items }, text, tasks, TODAY);

Deno.test('key words drop filler', () => {
  assert.deepEqual(keyWords('the van job'), ['van']);
});

Deno.test('one clear job is matched and closed only when the words say done', () => {
  const text = 'The van brakes job is done';
  const r = run([{ task_words: 'van brakes', done: true, quote: 'The van brakes job is done' }], text);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].task_id, 't1');
  assert.deepEqual(r.items[0].changes, { done: true });
});

Deno.test('done is dropped when the words do not say it', () => {
  const r = run([{ task_words: 'van brakes', done: true, quote: 'van brakes need a look' }], 'van brakes need a look');
  assert.equal(r.items.length, 0);
  assert.equal(r.skipped, 1);
});

Deno.test('two jobs fit: nothing is matched', () => {
  const r = run([{ task_words: 'paint', done: true, quote: 'paint is done' }], 'paint is done');
  assert.equal(r.items.length, 0);
  assert.deepEqual(r.unmatched, [{ quote: 'paint is done', why: 'several' }]);
});

Deno.test('no job fits: nothing is matched', () => {
  const r = run([{ task_words: 'roof', done: true, quote: 'roof is done' }], 'roof is done');
  assert.deepEqual(r.unmatched, [{ quote: 'roof is done', why: 'none' }]);
});

Deno.test('a finished job is never matched', () => {
  const r = run([{ task_words: 'old finished', done: true, quote: 'old finished job is done' }], 'old finished job is done');
  assert.equal(r.items.length, 0);
  assert.equal(r.unmatched.length, 1);
});

Deno.test('task words not in the text are dropped', () => {
  const r = run([{ task_words: 'insurance', done: true, quote: 'van is done' }], 'van is done');
  assert.equal(r.skipped, 1);
});

Deno.test('a new date needs its own words and is checked', () => {
  const text = 'Move the insurance job to 5 March 2027';
  const ok = run([{ task_words: 'insurance', due_date: '2027-03-05', due_date_quote: '5 March 2027', quote: text }], text);
  assert.deepEqual(ok.items[0].changes, { due_date: '2027-03-05' });
  const bad = run([{ task_words: 'insurance', due_date: '2027-04-05', due_date_quote: '5 March 2027', quote: text }], text);
  assert.equal(bad.items.length, 0);
});

Deno.test('who and priority must be in the words; unchanged values are dropped', () => {
  const text = 'Give the insurance job to Hana, make it low';
  const r = run([{ task_words: 'insurance', assigned_to: 'Hana', priority: 'Low', quote: text }], text);
  assert.deepEqual(r.items[0].changes, { assigned_to: 'Hana', priority: 'Low' });
  const same = run([{ task_words: 'insurance', priority: 'High', quote: 'insurance job is high priority' }], 'insurance job is high priority');
  assert.equal(same.items.length, 0);
  const made = run([{ task_words: 'insurance', assigned_to: 'Hana', quote: 'insurance job needs doing' }], 'insurance job needs doing');
  assert.equal(made.items.length, 0);
});

Deno.test('closing wins over other changes', () => {
  const text = 'The van brakes job is done, due 5 March 2027';
  const r = run([{ task_words: 'van brakes', done: true, due_date: '2027-03-05', due_date_quote: '5 March 2027', quote: text }], text);
  assert.deepEqual(r.items[0].changes, { done: true });
});

Deno.test('linked jobs are flagged for other changes', () => {
  const text = 'fire safety check due 5 March 2027';
  const r = run([{ task_words: 'fire safety', due_date: '2027-03-05', due_date_quote: '5 March 2027', quote: text }], text);
  assert.equal(r.items[0].linked, true);
  assert.equal(isLinkedTask(tasks[0]), false);
});

Deno.test('the same job twice is listed once', () => {
  const text = 'van brakes done. van brakes finished';
  const r = run([
    { task_words: 'van brakes', done: true, quote: 'van brakes done' },
    { task_words: 'van brakes', done: true, quote: 'van brakes finished' },
  ], text);
  assert.equal(r.items.length, 1);
});

Deno.test('wrong shapes are safe', () => {
  assert.equal(cleanTaskChanges(null, 'x', tasks).job, 'unknown');
  assert.equal(cleanTaskChanges({ job: 'dates', items: [] }, 'x', tasks).job, 'unknown');
  assert.equal(matchTask('', tasks).task, null);
});

Deno.test('a minutes job can be closed and has its date and person changed (with the minutes action)', () => {
  const t1 = 'the tap repair is done';
  const closed = run([{ task_words: 'tap repair', done: true, quote: t1 }], t1);
  assert.equal(closed.items[0].task_id, 't7');
  assert.equal(closed.items[0].linked, false);
  const t2 = 'move the tap repair to 5 March 2027';
  const moved = run([{ task_words: 'tap repair', due_date: '2027-03-05', due_date_quote: '5 March 2027', quote: t2 }], t2);
  assert.equal(moved.items[0].linked, false);
  assert.ok(moved.items[0].notes.some((n) => n.includes('minutes action')));
});

Deno.test('priority can change on any job; date and person stay with the source for other system jobs', () => {
  const p = 'fire safety check is low priority';
  assert.equal(run([{ task_words: 'fire safety', priority: 'Low', quote: p }], p).items[0].linked, false);
  const d = 'fire safety check due 5 March 2027';
  assert.equal(run([{ task_words: 'fire safety', due_date: '2027-03-05', due_date_quote: '5 March 2027', quote: d }], d).items[0].linked, true);
  const w = 'give the fire safety check to Hana';
  assert.equal(run([{ task_words: 'fire safety', assigned_to: 'Hana', quote: w }], w).items[0].linked, true);
});

Deno.test('a compliance job can be closed, a workflow job or subtask cannot', () => {
  const t = 'fire safety check is done';
  assert.equal(run([{ task_words: 'fire safety', done: true, quote: t }], t).items[0].linked, false);
  const wf = [{ id: 'w1', title: 'Welcome new trustee', status: 'open', workflow_instance_id: 'i1' }];
  const r = cleanTaskChanges({ job: 'task_changes', items: [{ task_words: 'welcome trustee', done: true, quote: 'welcome trustee done' }] }, 'welcome trustee done', wf, TODAY);
  assert.equal(r.items[0].linked, true);
});
