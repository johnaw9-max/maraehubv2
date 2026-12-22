import { MAX_NOTES_CHARS, notesTooLong } from './notesLimit';

test('limit matches the server limit', () => {
  expect(MAX_NOTES_CHARS).toBe(60000);
});
test('exactly at the limit is fine, one over is too long', () => {
  expect(notesTooLong('a'.repeat(60000))).toBe(false);
  expect(notesTooLong('a'.repeat(60001))).toBe(true);
});
test('empty or missing is fine', () => {
  expect(notesTooLong('')).toBe(false);
  expect(notesTooLong(null)).toBe(false);
});
