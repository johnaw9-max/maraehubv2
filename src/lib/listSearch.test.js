import { normaliseSearch, matchesQuery } from './listSearch';

test('normaliseSearch ignores capitals, macrons and spaces at the ends', () => {
  expect(normaliseSearch('  KaumĀtua ')).toBe('kaumatua');
  expect(normaliseSearch(null)).toBe('');
  expect(normaliseSearch(undefined)).toBe('');
  expect(normaliseSearch(0)).toBe('0');
});

describe('matchesQuery', () => {
  const fields = ['Generator — tested, fuelled', 'Emergency', null, 'Check monthly under load'];
  test('empty or blank search matches everything', () => {
    expect(matchesQuery(fields, '')).toBe(true);
    expect(matchesQuery(fields, '   ')).toBe(true);
    expect(matchesQuery(fields, undefined)).toBe(true);
    expect(matchesQuery([], '')).toBe(true);
  });
  test('finds a word in any field, ignoring capitals', () => {
    expect(matchesQuery(fields, 'GENERATOR')).toBe(true);
    expect(matchesQuery(fields, 'emergency')).toBe(true);
    expect(matchesQuery(fields, 'load')).toBe(true);
  });
  test('every word typed must be found (in the same or different fields)', () => {
    expect(matchesQuery(fields, 'generator monthly')).toBe(true);
    expect(matchesQuery(fields, 'generator roof')).toBe(false);
  });
  test('macrons match both ways', () => {
    expect(matchesQuery(['Whānau welfare list'], 'whanau')).toBe(true);
    expect(matchesQuery(['Whanau welfare list'], 'whānau')).toBe(true);
  });
  test('missing fields and no match do not crash', () => {
    expect(matchesQuery(null, 'a')).toBe(false);
    expect(matchesQuery([null, undefined], 'a')).toBe(false);
    expect(matchesQuery(['abc'], 'zzz')).toBe(false);
  });
});
