import { lifeCycle } from './assetLifeCycle';

const today = new Date('2026-12-07T12:00:00');

test('works out age, life used and replacement date from purchase date and lifespan', () => {
  const r = lifeCycle({ purchase_date: '2021-12-07', lifespan_years: 10 }, today);
  expect(r.ageYears).toBe(5);
  expect(r.usedPct).toBe(50);
  expect(r.replaceOn).toBe('2031-12-07');
  expect(r.remainingYears).toBe(5);
  expect(r.stage).toBe('mid');
});

test('an explicit replacement date wins and a past one is flagged', () => {
  const r = lifeCycle({ purchase_date: '2010-01-01', lifespan_years: 30, replacement_date: '2025-01-01' }, today);
  expect(r.replaceOn).toBe('2025-01-01');
  expect(r.stage).toBe('past');
});

test('missing information gives blanks, not guesses', () => {
  expect(lifeCycle({}, today)).toEqual({ ageYears: null, usedPct: null, remainingYears: null, replaceOn: null, stage: null });
});
