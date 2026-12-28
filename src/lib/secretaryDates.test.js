import { todayNZ, titleFor, draftRows, rowsToSave, pastedLines, DEFAULT_TYPE } from './secretaryDates';

const today = '2026-12-29';
const items = [
  { date: '2027-02-14', title: null, meeting_type: null, date_note: 'The year was not written, so it was taken as 2027.' },
  { date: '2027-03-14', title: null, meeting_type: 'AGM', date_note: null },
  { date: '2026-11-01', title: null, meeting_type: null, date_note: null },
];

describe('secretary dates', () => {
  it('works out today in New Zealand, not the server day', () => {
    // 11:30pm on 28 Dec in UTC is already 29 Dec in Auckland
    expect(todayNZ(new Date('2026-12-28T11:30:00Z'))).toBe('2026-12-29');
  });

  it('a meeting with no name is called by its kind', () => {
    expect(titleFor({ title: '' }, 'AGM')).toBe('AGM');
    expect(titleFor({ title: '  Hui-a-tau ' }, 'AGM')).toBe('Hui-a-tau');
  });

  it('drafts: future dates ticked, past dates unticked and flagged, the year note kept', () => {
    const rows = draftRows(items, [], today);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ date: '2027-02-14', tick: true, past: false, note: expect.stringContaining('2027') });
    expect(rows[1]).toMatchObject({ itemType: 'AGM', tick: true });
    expect(rows[2]).toMatchObject({ past: true, tick: false });
  });

  it('a meeting already in the app starts unticked and is flagged', () => {
    const rows = draftRows(items, [{ title: 'Trustee Meeting', meeting_type: 'Trustee Meeting', meeting_date: '2027-02-14T00:00:00' }], today);
    expect(rows[0]).toMatchObject({ exists: true, tick: false });
    expect(rows[1].exists).toBe(false);
  });

  it('saves only ticked rows, with the kind applied and a plain title', () => {
    const rows = draftRows(items, [], today);
    const out = rowsToSave(rows, DEFAULT_TYPE, []);
    expect(out).toEqual([
      { title: 'Trustee Meeting', meeting_type: 'Trustee Meeting', meeting_date: '2027-02-14', entity_id: null },
      { title: 'AGM', meeting_type: 'AGM', meeting_date: '2027-03-14', entity_id: null },
    ]);
  });

  it('the chosen kind applies only where the text did not say one', () => {
    const rows = draftRows(items, [], today);
    const out = rowsToSave(rows, 'Committee Meeting', []);
    expect(out[0].meeting_type).toBe('Committee Meeting');
    expect(out[1].meeting_type).toBe('AGM');
  });

  it('an unticked row is not saved, and a trustee can tick a past one', () => {
    const rows = draftRows(items, [], today);
    rows[0].tick = false;
    rows[2].tick = true;
    const out = rowsToSave(rows, DEFAULT_TYPE, []);
    expect(out.map((r) => r.meeting_date)).toEqual(['2027-03-14', '2026-11-01']);
  });

  it('never saves the same meeting twice, nor one already there', () => {
    const rows = [
      { id: 'a', date: '2027-05-09', title: '', itemType: null, tick: true },
      { id: 'b', date: '2027-05-09', title: '', itemType: null, tick: true },
      { id: 'c', date: '2027-06-13', title: '', itemType: null, tick: true },
    ];
    const out = rowsToSave(rows, DEFAULT_TYPE, [{ title: 'Trustee Meeting', meeting_type: 'Trustee Meeting', meeting_date: '2027-06-13' }]);
    expect(out.map((r) => r.meeting_date)).toEqual(['2027-05-09']);
  });

  it('a row with a bad date is never saved', () => {
    expect(rowsToSave([{ id: 'x', date: '', title: '', tick: true }], DEFAULT_TYPE, [])).toEqual([]);
    expect(rowsToSave([{ id: 'x', date: '14/2/2027', title: '', tick: true }], DEFAULT_TYPE, [])).toEqual([]);
  });

  it('keeps the words each date came from, so they can be shown beside the draft', () => {
    const rows = draftRows([{ date: '2027-02-14', title: null, meeting_type: null, date_note: null, quote: 'Sunday 14 February' }], [], today);
    expect(rows[0].quote).toBe('Sunday 14 February');
  });

  it('marks each pasted line as picked up or missed, and skips blank lines', () => {
    const rows = [{ quote: 'Sunday 14 February' }, { quote: '11/4/2027' }];
    const lines = pastedLines('Trustee hui 2027\n\nSunday  14 February\n11/4/2027 AGM\nKarakia at the start', rows);
    expect(lines.map((l) => l.picked)).toEqual([false, true, true, false]);
    expect(lines.map((l) => l.line)).toEqual(['Trustee hui 2027', 'Sunday  14 February', '11/4/2027 AGM', 'Karakia at the start']);
  });

  it('every line is missed when nothing was picked up', () => {
    expect(pastedLines('a\nb', []).every((l) => !l.picked)).toBe(true);
    expect(pastedLines('', [])).toEqual([]);
  });
});
