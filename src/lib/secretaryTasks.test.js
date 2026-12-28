import { draftTaskRows, taskChangesToSave, describeChange, stillPlainAndOpen, actionSync } from './secretaryTasks';

const item = (o = {}) => ({ task_id: 't1', title: 'Fix the van', current: {}, linked: false, changes: { done: true }, notes: [], quote: 'q', ...o });

describe('secretaryTasks', () => {
  it('a plain job starts ticked and a linked job starts unticked', () => {
    const rows = draftTaskRows([item(), item({ task_id: 't2', linked: true })]);
    expect(rows.map((r) => r.tick)).toEqual([true, false]);
  });

  it('closing sets status and completed_at only', () => {
    const [c] = taskChangesToSave(draftTaskRows([item()]));
    expect(Object.keys(c.update).sort()).toEqual(['completed_at', 'status']);
    expect(c.update.status).toBe('completed');
  });

  it('other changes carry only the fields said', () => {
    const [c] = taskChangesToSave(draftTaskRows([item({ changes: { due_date: '2099-03-05', priority: 'Low' } })]));
    expect(c.update).toEqual({ due_date: '2099-03-05', priority: 'Low' });
  });

  it('unticked, linked and empty changes are never saved', () => {
    const rows = draftTaskRows([item(), item({ task_id: 't2', linked: true }), item({ task_id: 't3', changes: {} })]);
    rows[0].tick = false;
    rows[1].tick = true; // even if forced on
    expect(taskChangesToSave(rows)).toEqual([]);
  });

  it('a bad date is not saved', () => {
    expect(taskChangesToSave(draftTaskRows([item({ changes: { due_date: 'soon' } })]))).toEqual([]);
  });

  it('says changes in plain words', () => {
    expect(describeChange({ done: true })).toBe('Mark as done');
    expect(describeChange({ assigned_to: 'Hana', priority: 'High' })).toBe('Who: Hana · Priority: High');
  });

  it('the last check: closing and priority work on any job; date and person on plain and minutes jobs', () => {
    const plain = { status: 'open', title: 'Fix the van', description: null };
    const action = { status: 'open', title: 'ACTION: repair this tap', description: 'Due: 2026-08-28. [source_id:abc]' };
    const comp = { status: 'open', title: 'OVERDUE: Fire safety', description: '[source_type:compliance] [source_id:x]' };
    expect(stillPlainAndOpen(plain, false, { due_date: '2099-01-01' })).toBe(true);
    expect(stillPlainAndOpen(action, false, { assigned_to: 'Hana' })).toBe(true);
    expect(stillPlainAndOpen(comp, false, { due_date: '2099-01-01' })).toBe(false);
    expect(stillPlainAndOpen(comp, false, { priority: 'Low' })).toBe(true);
    expect(stillPlainAndOpen(comp, true)).toBe(true);
    expect(stillPlainAndOpen({ ...comp, workflow_instance_id: 'w' }, true)).toBe(false);
    expect(stillPlainAndOpen({ ...plain, parent_task_id: 'p' }, false, {})).toBe(false);
    expect(stillPlainAndOpen({ ...plain, status: 'completed' })).toBe(false);
    expect(stillPlainAndOpen(null)).toBe(false);
  });

  it('keeps the minutes action and the job text in step', () => {
    const t = { description: 'Meeting action assigned. Due: 2026-08-28. [source_id:abc]' };
    const r = actionSync(t, { due_date: '2027-03-05', assigned_to: 'Hana' });
    expect(r.action).toEqual({ due_date: '2027-03-05', assigned_to: 'Hana' });
    expect(r.patch.description).toBe('Meeting action assigned. Due: 2027-03-05. [source_id:abc]');
    expect(actionSync(t, { priority: 'Low' }).action).toEqual({});
  });
});
