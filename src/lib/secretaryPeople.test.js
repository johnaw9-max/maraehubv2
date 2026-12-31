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

describe('roles pick the person', () => {
  const { matchRole, roleAtStart, resolveWho: rw } = require('./secretaryPeople');
  const roles = [{ key: 'chairperson', label: 'Chairperson' }, { key: 'secretary', label: 'Secretary' }, { key: 'treasurer', label: 'Treasurer' }];
  const ppl = [
    { full_name: 'Hana Smith', role: 'trustee', title: 'Treasurer' },
    { full_name: 'Maude Maxwell', role: 'trustee', title: 'Secretary / Trustee 1' },
    { full_name: 'Rota Carrington', role: 'trustee', title: 'Chairperson' },
    { full_name: 'Pita Cook', role: 'trustee', title: 'Chairperson (backup)' },
    { full_name: 'Deputy Dan', role: 'trustee', title: 'Deputy Chairperson' },
  ];
  it('finds the one person who holds the role', () => {
    expect(matchRole('Treasurer', ppl, roles)).toEqual({ name: 'Hana Smith', role: 'Treasurer' });
    expect(matchRole('the Secretary', ppl, roles)).toEqual({ name: 'Maude Maxwell', role: 'Secretary' });
    expect(matchRole('Chair', ppl, roles)).toEqual({ name: 'Rota Carrington', role: 'Chairperson' });
  });
  it('never picks a backup or a deputy, and never guesses', () => {
    expect(matchRole('Chair', [ppl[3], ppl[4]], roles)).toBe(null);
    expect(matchRole('Treasurer', [], roles)).toBe(null);
    expect(matchRole('Treasurer', [ppl[0], { full_name: 'Other Person', title: 'Treasurer' }], roles)).toBe(null);
    expect(matchRole('caretaker', ppl, roles)).toBe(null);
  });
  it('reads a role at the start of a job sentence', () => {
    expect(roleAtStart('Treasurer to pay the invoice', roles)).toBe('Treasurer');
    expect(roleAtStart('The Chair will call the hui', roles)).toBe('Chair');
    expect(roleAtStart('Pay the invoice', roles)).toBe('');
  });
  it('fills Who from a role and says so; an unclear name still asks', () => {
    const rows = [
      { fields: { title: 'Pay the invoice', assigned_to: 'Treasurer' } },
      { fields: { title: 'Secretary to send the notice', assigned_to: '' } },
      { fields: { title: 'Clean the hall', assigned_to: 'caretaker' } },
    ];
    const out = rw(rows, ppl, roles);
    expect(out[0].fields.assigned_to).toBe('Hana Smith');
    expect(out[0].notes).toEqual(['Who: Treasurer (Hana Smith).']);
    expect(out[1].fields.assigned_to).toBe('Maude Maxwell');
    expect(out[2].fields.assigned_to).toBe('caretaker');
    expect(out[2].notes[0]).toContain('not clear');
  });
});
