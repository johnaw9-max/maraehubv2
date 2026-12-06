// Run with: deno test clean_test.ts   (no network needed)
import assert from 'node:assert/strict';
import { cleanDocSuggestions, splitPages, buildPageText, storageLocation, norm } from './clean.ts';

const pages = [
  { page: 1, text: 'Our wharenui floor is failing and the floorboards are rotten in places.\nThe wharekai roof leaks badly.' },
  { page: 2, text: 'Priority A: Upgrade of the flooring and insulation of our wharenui. Timeline: Immediate.' },
  { page: 3, text: '' },
];

Deno.test('keeps a suggestion whose quote is on the stated page', () => {
  const out = cleanDocSuggestions([
    { kind: 'risk', quote: 'The wharekai roof leaks badly.', page: 1, description: 'The wharekai roof leaks.', category: 'Health & Safety', likelihood: 'High', consequence: 'Medium' },
  ], pages);
  assert.equal(out.length, 1);
  assert.equal(out[0].page, 1);
  assert.equal(out[0].likelihood, 'High');
});

Deno.test('drops a suggestion whose quote is not in the document', () => {
  const out = cleanDocSuggestions([
    { kind: 'asset', quote: 'A brand new marae van', page: 1, name: 'Van' },
  ], pages);
  assert.equal(out.length, 0);
});

Deno.test('corrects the page when the quote is on a different page', () => {
  const out = cleanDocSuggestions([
    { kind: 'goal', quote: 'Upgrade of the flooring and insulation of our wharenui', page: 1, name: 'Wharenui upgrade', timing: 'Immediate' },
  ], pages);
  assert.equal(out[0].page, 2);
});

Deno.test('quote matching ignores line breaks, curly quotes and case', () => {
  const out = cleanDocSuggestions([
    { kind: 'risk', quote: 'floor is FAILING and the floorboards are rotten in places.  The wharekai roof leaks badly.', page: 1, description: 'Floors failing.' },
  ], pages);
  assert.equal(out.length, 1);
});

Deno.test('never accepts a date outside a sensible range, and keeps timing words as words', () => {
  const out = cleanDocSuggestions([
    { kind: 'goal', quote: 'Timeline: Immediate.', page: 2, name: 'Wharenui', target_date: '1850-01-01', timing: 'Immediate' },
    { kind: 'goal', quote: 'Priority A: Upgrade of the flooring', page: 2, name: 'Wharenui 2', target_date: 'Immediate' },
  ], pages);
  assert.equal(out[0].target_date, null);
  assert.equal(out[0].timing, 'Immediate');
  assert.equal(out[1].target_date, null);
});

Deno.test('uses safe defaults for unknown categories and removes duplicates', () => {
  const out = cleanDocSuggestions([
    { kind: 'risk', quote: 'The wharekai roof leaks badly.', page: 1, description: 'Roof leaks', category: 'Made up', likelihood: 'Huge' },
    { kind: 'risk', quote: 'The wharekai roof leaks badly.', page: 1, description: 'roof leaks' },
    { kind: 'unknown', quote: 'The wharekai roof leaks badly.', page: 1 },
    'junk', null,
  ], pages);
  assert.equal(out.length, 1);
  assert.equal(out[0].category, 'Health & Safety');
  assert.equal(out[0].likelihood, 'Medium');
});

Deno.test('a non-list answer gives no suggestions', () => {
  assert.deepEqual(cleanDocSuggestions({ nope: true }, pages), []);
});

Deno.test('splitPages separates typed pages from picture pages', () => {
  const r = splitPages(pages);
  assert.deepEqual(r.readable.map((p) => p.page), [1, 2]);
  assert.deepEqual(r.pictures, [3]);
});

Deno.test('buildPageText marks every page', () => {
  const t = buildPageText([pages[0], pages[1]]);
  assert.ok(t.includes('=== PAGE 1 ==='));
  assert.ok(t.includes('=== PAGE 2 ==='));
});

Deno.test('storageLocation handles paths, old public URLs and other websites', () => {
  assert.deepEqual(storageLocation('documents', 'documents/a b.pdf'), { bucket: 'documents', path: 'documents/a b.pdf' });
  assert.deepEqual(
    storageLocation('documents', 'https://x.supabase.co/storage/v1/object/public/documents/documents/a%20b.pdf'),
    { bucket: 'documents', path: 'documents/a b.pdf' },
  );
  assert.equal(storageLocation('documents', 'https://example.com/file.pdf'), null);
  assert.equal(storageLocation('documents', null), null);
});

Deno.test('norm lowercases and tidies', () => {
  assert.equal(norm('  It’s   A\nTest '), "it's a test");
});
