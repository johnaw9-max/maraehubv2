// The most text one AI draft can take. Matches the limit in the draft-minutes function.
export const MAX_NOTES_CHARS = 60000;

export function notesTooLong(text) {
  return String(text || '').length > MAX_NOTES_CHARS;
}
