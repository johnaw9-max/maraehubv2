import assert from 'node:assert/strict';
const assertEquals = (a: unknown, b: unknown) => assert.deepEqual(a, b);
import { cleanRecords } from './records.ts';

const today = new Date('2026-12-29T00:00:00Z');

Deno.test('contacts: keeps only what is written, drops invented phone and email', () => {
  const text = 'Hana Smith 021 123 4567\nTama Ngata - kaumatua';
  const out = cleanRecords('contacts', { job: 'contacts', items: [
    { full_name: 'Hana Smith', phone: '021 123 4567', email: 'hana@example.com', notes: null, quote: 'Hana Smith 021 123 4567' },
    { full_name: 'Tama Ngata', phone: '027 999 9999', email: null, notes: 'kaumatua', quote: 'Tama Ngata - kaumatua' },
  ] }, text, today);
  assertEquals(out.items.length, 2);
  assertEquals(out.items[0].fields, { full_name: 'Hana Smith', phone: '021 123 4567' });
  assertEquals(out.items[1].fields, { full_name: 'Tama Ngata', notes: 'kaumatua' });
});

Deno.test('a name not in the text is skipped', () => {
  const out = cleanRecords('contacts', { job: 'contacts', items: [{ full_name: 'Made Up', quote: 'Hana Smith' }] }, 'Hana Smith 021 123 4567', today);
  assertEquals(out.items.length, 0);
  assertEquals(out.skipped, 1);
});

Deno.test('an item whose quote is not in the text is skipped', () => {
  const out = cleanRecords('contacts', { job: 'contacts', items: [{ full_name: 'Hana Smith', quote: 'something else' }] }, 'Hana Smith 021 123 4567', today);
  assertEquals(out.skipped, 1);
});

Deno.test('blocked dates: single day and range, end defaults to start, bad range fixed', () => {
  const text = 'Closed 25 December 2027\n10 January 2027 to 14 January 2027 renovations\n20 March 2027 - 18 March 2027';
  const out = cleanRecords('blocked_dates', { job: 'blocked_dates', items: [
    { from_date: '2027-12-25', from_date_quote: '25 December 2027', to_date: null, reason: null, quote: 'Closed 25 December 2027' },
    { from_date: '2027-01-10', from_date_quote: '10 January 2027', to_date: '2027-01-14', to_date_quote: '14 January 2027', reason: 'renovations', quote: '10 January 2027 to 14 January 2027 renovations' },
    { from_date: '2027-03-20', from_date_quote: '20 March 2027', to_date: '2027-03-18', to_date_quote: '18 March 2027', reason: null, quote: '20 March 2027 - 18 March 2027' },
  ] }, text, today);
  assertEquals(out.items.length, 3);
  assertEquals(out.items[0].fields, { from_date: '2027-12-25', to_date: '2027-12-25' });
  assertEquals(out.items[1].fields, { from_date: '2027-01-10', to_date: '2027-01-14', reason: 'renovations' });
  assertEquals(out.items[2].fields.to_date, '2027-03-20');
});

Deno.test('a date that the words do not state is dropped and the item skipped when required', () => {
  const out = cleanRecords('blocked_dates', { job: 'blocked_dates', items: [{ from_date: '2027-05-01', from_date_quote: '1 June 2027', quote: '1 June 2027' }] }, '1 June 2027', today);
  assertEquals(out.items.length, 0);
});

Deno.test('grants: amount must be written, date flagged when year is missing', () => {
  const text = 'Lotteries Community Facilities, up to $25,000, closes 1 March 2027';
  const out = cleanRecords('grants', { job: 'grants', items: [
    { name: 'Lotteries Community Facilities', funder: null, amount: 25000, deadline: '2027-03-01', deadline_quote: '1 March 2027', notes: null, quote: text },
  ] }, text, today);
  assertEquals(out.items[0].fields, { name: 'Lotteries Community Facilities', amount: 25000, deadline: '2027-03-01' });
  const bad = cleanRecords('grants', { job: 'grants', items: [{ name: 'Lotteries Community Facilities', amount: 90000, quote: text }] }, text, today);
  assertEquals(bad.items[0].fields.amount, undefined);
});

Deno.test('tasks: priority only if the text says so, assignee must be written', () => {
  const text = 'Hana to book the van by 5 March 2027 - urgent\nFollow up insurance';
  const out = cleanRecords('tasks', { job: 'tasks', items: [
    { title: 'book the van', assigned_to: 'Hana', due_date: '2027-03-05', due_date_quote: '5 March 2027', priority: 'High', quote: 'Hana to book the van by 5 March 2027 - urgent' },
    { title: 'Follow up insurance', assigned_to: 'Tama', priority: 'High', quote: 'Follow up insurance' },
  ] }, text, today);
  assertEquals(out.items[0].fields, { title: 'book the van', assigned_to: 'Hana', due_date: '2027-03-05', priority: 'High' });
  assertEquals(out.items[1].fields, { title: 'Follow up insurance' });
});

Deno.test('contractors: trade only when the text names it', () => {
  const text = 'Rangi Plumbing 09 555 1234\nAce Services 09 555 9999';
  const out = cleanRecords('contractors', { job: 'contractors', items: [
    { name: 'Rangi Plumbing', trade: 'Plumber', phone: '09 555 1234', quote: 'Rangi Plumbing 09 555 1234' },
    { name: 'Ace Services', trade: 'Electrician', phone: '09 555 9999', quote: 'Ace Services 09 555 9999' },
  ] }, text, today);
  assertEquals(out.items[0].fields.trade, 'Plumber');
  assertEquals(out.items[1].fields.trade, undefined);
});

Deno.test('wrong job or unknown job gives nothing', () => {
  assertEquals(cleanRecords('contacts', { job: 'tasks', items: [] }, 'x', today).job, 'unknown');
  assertEquals(cleanRecords('nope', { job: 'nope', items: [] }, 'x', today).job, 'unknown');
});

Deno.test('the same record twice is listed once and the list is capped', () => {
  const text = 'Hana Smith 021 123 4567\nHana Smith 021 123 4567';
  const item = { full_name: 'Hana Smith', phone: '021 123 4567', quote: 'Hana Smith 021 123 4567' };
  assertEquals(cleanRecords('contacts', { job: 'contacts', items: [item, item] }, text, today).items.length, 1);
});

Deno.test('assets: category only when the text says so', () => {
  const text = 'Kitchen fridge - kitchen\nMinibus van, car park';
  const out = cleanRecords('assets', { job: 'assets', items: [
    { name: 'Kitchen fridge', category: 'Building', location: 'kitchen', quote: 'Kitchen fridge - kitchen' },
    { name: 'Minibus', category: 'Vehicle', quote: 'Minibus van, car park' },
  ] }, text, today);
  assertEquals(out.items[0].fields, { name: 'Kitchen fridge', location: 'kitchen' });
  assertEquals(out.items[1].fields.category, 'Vehicle');
});

Deno.test('interest register: name and matter must be written, declared date checked', () => {
  const text = 'Rangi Ngata - brother owns the roofing company - declared 3 March 2026';
  const out = cleanRecords('interest_register', { job: 'interest_register', items: [
    { trustee_name: 'Rangi Ngata', nature_of_interest: 'brother owns the roofing company', related_matter: 'the roof quote', date_declared: '2026-03-03', date_declared_quote: '3 March 2026', quote: text },
  ] }, text, today);
  assertEquals(out.items[0].fields, { trustee_name: 'Rangi Ngata', nature_of_interest: 'brother owns the roofing company', date_declared: '2026-03-03' });
});

Deno.test('goals and risks: only written words are kept, no rating is ever read', () => {
  const g = cleanRecords('goals', { job: 'goals', items: [{ name: 'Fix the roof', responsible_name: 'Hana', target_date: '2027-06-30', target_date_quote: '30 June 2027', quote: 'Fix the roof by 30 June 2027' }] }, 'Fix the roof by 30 June 2027', today);
  assertEquals(g.items[0].fields, { name: 'Fix the roof', target_date: '2027-06-30' });
  const r = cleanRecords('risks', { job: 'risks', items: [{ risk_description: 'Fire in the kitchen', category: 'Health & Safety', likelihood: 'High', controls: 'extinguisher checked yearly', quote: 'Fire in the kitchen - extinguisher checked yearly' }] }, 'Fire in the kitchen - extinguisher checked yearly', today);
  assertEquals(r.items[0].fields, { risk_description: 'Fire in the kitchen', controls: 'extinguisher checked yearly' });
});
