import { findDoubles, cancellations, isDoublesRequest, isComparable, similarity } from './secretaryDoubles';

const t = (id, title, extra = {}) => ({ id, title, status: 'open', description: '', assigned_to: null, created_at: `2026-12-0${id.length}`, ...extra });

describe('findDoubles', () => {
  test('finds two jobs about the same thing and keeps the one with a person and progress', () => {
    const pairs = findDoubles([
      t('a', 'ACTION: Get more information on gate, signage and trail cam for river dumping', { assigned_to: 'Maude' }),
      t('b', 'ACTION: Get more information on gate, signage and trail camera for river dumping site', { assigned_to: 'Maude', status: 'in-progress' }),
      t('c', 'Fix the gate'),
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].keep).toBe('b');
  });
  test('different jobs are not paired', () => {
    expect(findDoubles([t('a', 'Fix the gate'), t('b', 'Order plates for the kitchen')])).toHaveLength(0);
  });
  test('system jobs, workflow jobs and subtasks are never compared', () => {
    expect(isComparable(t('a', 'UPCOMING: Pest control check'))).toBe(false);
    expect(isComparable(t('a', 'Do thing', { workflow_instance_id: 'w' }))).toBe(false);
    expect(isComparable(t('a', 'Do thing', { parent_task_id: 'p' }))).toBe(false);
    expect(isComparable(t('a', 'Do thing', { description: '[source_type:risk]' }))).toBe(false);
    expect(isComparable(t('a', 'ACTION: Do the thing'))).toBe(true);
    expect(isComparable(t('a', 'Do thing', { status: 'completed' }))).toBe(false);
  });
  test('an exact match of a short title counts', () => {
    expect(similarity('Mow lawns', 'ACTION: Mow lawns')).toBe(1);
  });
});

describe('cancellations', () => {
  test('cancels the one not kept; a skipped pair cancels nothing', () => {
    const pairs = findDoubles([t('a', 'ACTION: Send year end report to Mamae'), t('b', 'ACTION: Send year end report to Mamae', { assigned_to: 'Chris' })]);
    expect(cancellations(pairs).map((x) => x.id)).toEqual(['a']);
    expect(cancellations([{ ...pairs[0], skip: true }])).toEqual([]);
  });
});

describe('isDoublesRequest', () => {
  test('short typed requests only', () => {
    expect(isDoublesRequest('find doubled jobs')).toBe(true);
    expect(isDoublesRequest('tidy duplicate tasks')).toBe(true);
    expect(isDoublesRequest('The plumber came twice')).toBe(false);
    expect(isDoublesRequest('duplicate tasks\nand more lines')).toBe(false);
  });
});
