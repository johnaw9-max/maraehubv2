import assert from 'node:assert/strict';
import { cleanDates, MAX_ITEMS, dateMatchesQuote } from './clean.ts';

// 29 Dec 2026 is "today" for these tests: a list for next year, written the way a secretary would.
const today = new Date(Date.UTC(2026, 11, 29));

const text = `Trustee hui 2027
Sunday 14 February
Sunday 14 March 2027
11/4/2027 AGM
Sunday 9 May - special meeting
Karakia at the start of every hui`;

Deno.test('keeps dates that are written in the text', () => {
  const r = cleanDates({
    job: 'dates',
    items: [
      { date: '2027-03-14', date_quote: 'Sunday 14 March 2027', title: null, meeting_type: null },
      { date: '2027-04-11', date_quote: '11/4/2027', title: null, meeting_type: 'AGM' },
    ],
  }, text, today);
  assert.equal(r.job, 'dates');
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].date, '2027-03-14');
  assert.equal(r.items[0].date_note, null);
  assert.equal(r.items[1].meeting_type, 'AGM');
  assert.equal(r.skipped, 0);
});

Deno.test('a date with no year is worked out from the weekday and flagged', () => {
  const r = cleanDates({
    job: 'dates',
    items: [{ date: '2027-02-14', date_quote: 'Sunday 14 February', title: null, meeting_type: null }],
  }, text, today);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].date, '2027-02-14');
  assert.match(r.items[0].date_note ?? '', /2027/);
});

Deno.test('drops a date whose words are not in the text, and counts it', () => {
  const r = cleanDates({
    job: 'dates',
    items: [
      { date: '2027-06-13', date_quote: 'Sunday 13 June', title: null, meeting_type: null },
      { date: '2027-03-14', date_quote: 'Sunday 14 March 2027', title: null, meeting_type: null },
    ],
  }, text, today);
  assert.equal(r.items.length, 1);
  assert.equal(r.skipped, 1);
});

Deno.test('drops a date the quote does not support', () => {
  const r = cleanDates({
    job: 'dates',
    items: [{ date: '2027-03-21', date_quote: 'Sunday 14 March 2027', title: null, meeting_type: null }],
  }, text, today);
  assert.equal(r.items.length, 0);
  assert.equal(r.skipped, 1);
});

Deno.test('drops an invented title and type', () => {
  const r = cleanDates({
    job: 'dates',
    items: [{ date: '2027-03-14', date_quote: 'Sunday 14 March 2027', title: 'Planning Day', meeting_type: 'Committee Meeting' }],
  }, text, today);
  assert.equal(r.items[0].title, null);
  assert.equal(r.items[0].meeting_type, null);
});

Deno.test('keeps a title and type that the text really has', () => {
  const r = cleanDates({
    job: 'dates',
    items: [{ date: '2027-05-09', date_quote: 'Sunday 9 May', title: 'special meeting', meeting_type: 'Special Meeting' }],
  }, text, today);
  assert.equal(r.items[0].title, 'special meeting');
  assert.equal(r.items[0].meeting_type, 'Special Meeting');
});

Deno.test('an unknown job or bad reply gives nothing', () => {
  assert.equal(cleanDates({ job: 'unknown', items: [] }, text, today).job, 'unknown');
  assert.equal(cleanDates(null, text, today).items.length, 0);
  assert.equal(cleanDates('hello', text, today).job, 'unknown');
  assert.equal(cleanDates({ job: 'dates', items: 'x' }, text, today).job, 'unknown');
});

Deno.test('the same date twice is listed once, and dates come out in order', () => {
  const r = cleanDates({
    job: 'dates',
    items: [
      { date: '2027-04-11', date_quote: '11/4/2027', title: null, meeting_type: null },
      { date: '2027-03-14', date_quote: 'Sunday 14 March 2027', title: null, meeting_type: null },
      { date: '2027-03-14', date_quote: 'Sunday 14 March 2027', title: null, meeting_type: null },
    ],
  }, text, today);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].date, '2027-03-14');
});

Deno.test('never returns more than the cap', () => {
  const lines: string[] = [];
  const items = [];
  for (let i = 0; i < MAX_ITEMS + 10; i++) {
    const d = new Date(Date.UTC(2027, 0, 1 + i));
    const q = `${d.getUTCDate()}/${d.getUTCMonth() + 1}/2027`;
    lines.push(q);
    items.push({ date: d.toISOString().slice(0, 10), date_quote: q, title: null, meeting_type: null });
  }
  const r = cleanDates({ job: 'dates', items }, lines.join('\n'), today);
  assert.equal(r.items.length, MAX_ITEMS);
});

Deno.test('a short year such as 17/01/27 states the date', () => {
  assert.equal(dateMatchesQuote('2027-01-17', 'before 17/01/27'), true);
  assert.equal(dateMatchesQuote('2026-01-17', 'before 17/01/27'), false);
  assert.equal(dateMatchesQuote('2027-01-18', 'before 17/01/27'), false);
});
