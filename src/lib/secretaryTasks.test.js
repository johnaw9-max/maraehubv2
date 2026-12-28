import { draftTaskRows, taskChangesToSave, describeChange, stillPlainAndOpen } from './secretaryTasks';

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

  it('only open plain jobs pass the last check', () => {
    expect(stillPlainAndOpen({ status: 'open', title: 'Fix the van', description: null })).toBe(true);
    expect(stillPlainAndOpen({ status: 'completed', title: 'Fix the van' })).toBe(false);
    expect(stillPlainAndOpen({ status: 'open', title: 'GOAL: Learn', description: '' })).toBe(false);
    expect(stillPlainAndOpen({ status: 'open', title: 'x', description: '[source_id:1]' })).toBe(false);
    expect(stillPlainAndOpen({ status: 'open', title: 'x', parent_task_id: 'p' })).toBe(false);
    expect(stillPlainAndOpen(null)).toBe(false);
    const action = { status: 'open', title: 'ACTION: repair this tap', description: '[source_id:abc]' };
    expect(stillPlainAndOpen(action)).toBe(false);
    expect(stillPlainAndOpen(action, true)).toBe(true);
    expect(stillPlainAndOpen({ ...action, description: '[source_type:compliance]' }, true)).toBe(true);
    expect(stillPlainAndOpen({ ...action, workflow_instance_id: 'w' }, true)).toBe(false);
    expect(stillPlainAndOpen({ ...action, parent_task_id: 'p' }, true)).toBe(false);
  });
});
