import { headerToForm, foundSummary, safeFileName } from './minutesHeader';

const base = { title: '', meeting_type: 'Trustee Meeting', meeting_date: '', chairperson: '', secretary: '', attendees: '', apologies: '', minutes: '' };

describe('headerToForm', () => {
  it('fills what was found and leaves the rest blank', () => {
    const f = headerToForm('  The minutes  ', { title: 'December Hui', meeting_date: '2027-02-14', attendees: 'Sam Tane' }, base);
    expect(f.title).toBe('December Hui');
    expect(f.meeting_date).toBe('2027-02-14');
    expect(f.attendees).toBe('Sam Tane');
    expect(f.apologies).toBe('');
    expect(f.minutes).toBe('The minutes');
    expect(f.meeting_type).toBe('Trustee Meeting');
  });
  it('never invents a date', () => {
    expect(headerToForm('x', { title: 'Hui', meeting_date: null }, base).meeting_date).toBe('');
  });
  it('copes with nothing found', () => {
    expect(headerToForm('x', null, base).title).toBe('');
  });
});

describe('foundSummary', () => {
  it('says what was found and what the trustee must add', () => {
    const s = foundSummary({ title: 'Hui', attendees: 'Sam' });
    expect(s.found).toEqual(['title', 'who was there']);
    expect(s.missing).toEqual(['date']);
    expect(s.dateNote).toBeNull();
  });
  it('asks for both when nothing is found', () => {
    expect(foundSummary({}).missing).toEqual(['title', 'date']);
  });
});

describe('safeFileName', () => {
  it('makes a file name safe for storage and keeps the type', () => {
    expect(safeFileName('Trustee Hui – Dec (final) 2026.PDF')).toBe('Trustee_Hui_Dec_final_2026.pdf');
    expect(safeFileName("Hui kōrero 'nui'.docx")).toBe('Hui_korero_nui.docx');
    expect(safeFileName('???.txt')).toBe('minutes.txt');
  });
});
