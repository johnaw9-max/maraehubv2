import { matchPersonName } from './matchPersonName';

const people = [{ full_name: 'Aroha Smith' }, { full_name: 'Tama Williams' }];

test('exact name matches, ignoring capitals and spaces', () => {
  expect(matchPersonName('aroha  smith ', people)).toBe('Aroha Smith');
});
test('first name only does not match', () => {
  expect(matchPersonName('Aroha', people)).toBe('');
});
test('unknown name gives empty', () => {
  expect(matchPersonName('Hemi Jones', people)).toBe('');
});
test('empty or missing input gives empty', () => {
  expect(matchPersonName('', people)).toBe('');
  expect(matchPersonName(null, people)).toBe('');
  expect(matchPersonName('Aroha Smith', null)).toBe('');
});
