import { matchPerson, resolveWho, aliasesOf } from './secretaryPeople';

const people = [
  { full_name: 'Karaitiana Maxwell', role: 'trustee', notes: 'Chair\nAlso known as: CM, C Maxwell' },
  { full_name: 'Maude Maxwell', role: 'trustee', notes: null },
  { full_name: 'Chris Carrington', role: 'trustee', notes: null },
  { full_name: 'Te Mamairangi Tuaiti', role: 'trustee', notes: null },
  { full_name: 'Rota Carrington', role: 'contact', notes: null },
];

describe('secretary people matching', () => {
  it('reads the Also known as line in notes', () => {
    expect(aliasesOf(people[0])).toEqual(['cm', 'c maxwell']);
  });
  it('matches a listed short name', () => {
    expect(matchPerson('CM', people)).toBe('Karaitiana Maxwell');
    expect(matchPerson('C Maxwell', people)).toBe('Karaitiana Maxwell');
  });
  it('matches initials and a first name when only one person fits', () => {
    expect(matchPerson('CC', people)).toBe('Chris Carrington');
    expect(matchPerson('Maude', people)).toBe('Maude Maxwell');
    expect(matchPerson('Mamairangi', people)).toBe(null);
    expect(matchPerson('Te Mamairangi Tuaiti', people)).toBe('Te Mamairangi Tuaiti');
  });
  it('never guesses when two people fit or none do', () => {
    expect(matchPerson('Maxwell', people)).toBe(null);
    expect(matchPerson('Carrington', people)).toBe(null);
    expect(matchPerson('Hemi', people)).toBe(null);
    expect(matchPerson('', people)).toBe(null);
  });
  it('fills Who where it fits and notes where it does not', () => {
    const rows = resolveWho([
      { id: 'a', fields: { assigned_to: 'CM' }, notes: [] },
      { id: 'b', fields: { assigned_to: 'Hemi' }, notes: [] },
      { id: 'c', fields: { assigned_to: '' }, notes: [] },
    ], people);
    expect(rows[0].fields.assigned_to).toBe('Karaitiana Maxwell');
    expect(rows[1].fields.assigned_to).toBe('Hemi');
    expect(rows[1].notes[0]).toContain('not clear');
    expect(rows[2].notes).toEqual([]);
  });
});
