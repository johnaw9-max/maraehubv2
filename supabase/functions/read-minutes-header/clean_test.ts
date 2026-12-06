import assert from 'node:assert/strict';
import { cleanHeader, dateMatchesQuote, headerOf, HEADER_CHARS } from './clean.ts';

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

Deno.test('a date without a year is never used', () => {
  const t = 'Trustee hui held on 14 February. Present: Sam Tane';
  assert.equal(cleanHeader({ meeting_date: '2027-02-14', date_quote: '14 February' }, t).meeting_date, null);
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
