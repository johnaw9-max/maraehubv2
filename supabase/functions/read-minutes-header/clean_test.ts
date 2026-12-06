import assert from 'node:assert/strict';
import { cleanHeader, dateMatchesQuote, dateWithoutYear, headerOf, HEADER_CHARS } from './clean.ts';

const text = `December Trustee Hui
Held on 14 February 2027
Present: Sam Tane, Aroha Ngata, Wiremu Pai
Apologies: Hana Rewi
Chair: Sam Tane. Secretary: Aroha Ngata.
The trustees met to discuss the wharenui.`;

Deno.test('keeps details that are really in the heading', () => {
  const h = cleanHeader({
    title: 'December Trustee Hui', meeting_type: 'Trustee Meeting',
    meeting_date: '2027-02-14', date_quote: '14 February 2027',
    chairperson: 'Sam Tane', secretary: 'Aroha Ngata',
    attendees: ['Sam Tane', 'Aroha Ngata', 'Wiremu Pai'], apologies: ['Hana Rewi'],
  }, text);
  assert.equal(h.title, 'December Trustee Hui');
  assert.equal(h.meeting_type, 'Trustee Meeting');
  assert.equal(h.meeting_date, '2027-02-14');
  assert.equal(h.attendees, 'Sam Tane, Aroha Ngata, Wiremu Pai');
  assert.equal(h.apologies, 'Hana Rewi');
  assert.equal(h.chairperson, 'Sam Tane');
});

Deno.test('drops an invented title, name or type', () => {
  const h = cleanHeader({ title: 'Annual Planning Day', meeting_type: 'AGM', attendees: ['Sam Tane', 'Mere Ihaka'] }, text);
  assert.equal(h.title, null);
  assert.equal(h.meeting_type, null);
  assert.equal(h.attendees, 'Sam Tane');
});

Deno.test('drops a date the heading does not state', () => {
  assert.equal(cleanHeader({ meeting_date: '2027-03-01', date_quote: '1 March 2027' }, text).meeting_date, null);
  assert.equal(cleanHeader({ meeting_date: '2027-02-14', date_quote: 'February' }, text).meeting_date, null);
});

const TODAY = new Date(Date.UTC(2026, 11, 6)); // 6 Dec 2026

Deno.test('a date without a year is taken from the nearest year and flagged', () => {
  const t = 'Trustee hui held on Sunday 6 December. Present: Sam Tane';
  const h = cleanHeader({ meeting_date: '2026-12-06', date_quote: 'Sunday 6 December' }, t, TODAY);
  assert.equal(h.meeting_date, '2026-12-06');
  assert.ok(h.date_note && h.date_note.includes('2026'));
});

Deno.test('a written weekday must fit the date', () => {
  assert.equal(dateWithoutYear('2026-12-06', 'Tuesday 6 December', TODAY), null);
  assert.equal(dateWithoutYear('2027-02-14', 'Sunday 14 February', TODAY)?.date, '2027-02-14');
});

Deno.test('a date without a year uses the year nearest today', () => {
  assert.equal(dateWithoutYear('2025-11-30', '30 November', TODAY)?.date, '2026-11-30');
  assert.equal(dateWithoutYear('2026-01-10', '10 January', TODAY)?.date, '2027-01-10');
  assert.equal(dateWithoutYear('2026-02-14', '14 February', TODAY)?.date, '2027-02-14');
});

Deno.test('a date that is not in the text is still dropped', () => {
  const t = 'Trustee hui. Present: Sam Tane';
  assert.equal(cleanHeader({ meeting_date: '2026-12-06', date_quote: '6 December' }, t, TODAY).meeting_date, null);
  assert.equal(dateWithoutYear('2026-12-06', '7 December', TODAY), null);
});

Deno.test('a date that does not match its own quote is dropped', () => {
  assert.equal(dateMatchesQuote('2027-02-14', '14 March 2027'), false);
  assert.equal(dateMatchesQuote('2027-02-14', '15 February 2027'), false);
  assert.equal(dateMatchesQuote('2027-02-14', '14/2/2027'), true);
  assert.equal(dateMatchesQuote('1999-02-14', '14 February 1999'), false);
});

Deno.test('rubbish in gives nothing out', () => {
  const h = cleanHeader('nonsense', text);
  assert.equal(h.title, null);
  assert.equal(h.meeting_date, null);
});

Deno.test('only the top of the minutes is used', () => {
  assert.equal(headerOf('a'.repeat(HEADER_CHARS + 500)).length, HEADER_CHARS);
});

Deno.test('a weekday with no year finds the one recent year that fits', () => {
  const today = new Date('2026-12-06T00:00:00Z');
  const r = dateWithoutYear('2026-04-27', 'Date: Sunday, 27 April', today);
  assert.deepEqual(r, { date: '2025-04-27', year: 2025 });
});
