import { needsOwnerOrDate, withEdits } from './secretaryGaps';

const people = [{ full_name: 'Aroha Smith' }, { full_name: 'Tama Jones' }];

test('says what is missing', () => {
  expect(needsOwnerOrDate({ assigned_to: '', due_date: null })).toBe('who and by when');
  expect(needsOwnerOrDate({ assigned_to: 'Aroha Smith', due_date: null })).toBe('a date');
  expect(needsOwnerOrDate({ assigned_to: '', due_date: '2027-02-01' })).toBe('who');
  expect(needsOwnerOrDate({ assigned_to: 'Aroha Smith', due_date: '2027-02-01' })).toBe('');
});

test('keeps an AI name only if it is exactly on the list', () => {
  expect(withEdits({ kind: 'task', assigned_to: 'aroha smith', due_date: null }, undefined, people).assigned_to).toBe('Aroha Smith');
  expect(withEdits({ kind: 'task', assigned_to: 'Aroha', due_date: null }, undefined, people).assigned_to).toBe('');
});

test('what the trustee chose wins, and other kinds are untouched', () => {
  const t = withEdits({ kind: 'task', assigned_to: 'Aroha Smith', due_date: null }, { assigned_to: 'Tama Jones', due_date: '2027-03-01' }, people);
  expect(t.assigned_to).toBe('Tama Jones');
  expect(t.due_date).toBe('2027-03-01');
  const r = { kind: 'risk', description: 'x' };
  expect(withEdits(r, { assigned_to: 'Tama Jones' }, people)).toBe(r);
});

import { gapActions, changesFor } from './secretaryGaps';

test('finds open actions with no person or no date, and ignores finished ones', () => {
  const list = [
    { id: 1, status: 'Open', assigned_to: '', due_date: null },
    { id: 2, status: 'Open', assigned_to: 'Aroha Smith', due_date: null },
    { id: 3, status: 'Open', assigned_to: 'Aroha Smith', due_date: '2027-02-01' },
    { id: 4, status: 'Completed', assigned_to: '', due_date: null },
  ];
  expect(gapActions(list).map(a => a.id)).toEqual([1, 2]);
  expect(gapActions(null)).toEqual([]);
});

test('saves only the blanks the trustee filled in, never overwrites', () => {
  expect(changesFor({ assigned_to: '', due_date: null }, { assigned_to: 'Tama Jones', due_date: '2027-03-01' })).toEqual({ assigned_to: 'Tama Jones', due_date: '2027-03-01' });
  expect(changesFor({ assigned_to: 'Aroha Smith', due_date: null }, { assigned_to: 'Tama Jones', due_date: '2027-03-01' })).toEqual({ due_date: '2027-03-01' });
  expect(changesFor({ assigned_to: 'Aroha Smith', due_date: '2027-01-01' }, { assigned_to: 'Tama Jones', due_date: '2027-03-01' })).toBeNull();
  expect(changesFor({ assigned_to: '', due_date: null }, { assigned_to: '', due_date: '' })).toBeNull();
});
