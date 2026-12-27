import { actionTitle, fullActionNote } from './actionTitle';

test('a short action keeps exactly the old title and adds no note', () => {
  expect(actionTitle('Create marae email and set up Teams and sharepoint')).toBe('ACTION: Create marae email and set up Teams and sharepoint');
  expect(fullActionNote('Create marae email and set up Teams and sharepoint')).toBe('');
});

test('a long action is cut at a whole word with an ellipsis, and the full sentence goes in the note', () => {
  const t = 'Put a proposal to purchase priority items (plates, trolleys) for revenue from bookings';
  const title = actionTitle(t);
  expect(title).toBe('ACTION: Put a proposal to purchase priority items (plates, trolleys) for revenue from…');
  expect(title).not.toContain(' bo…');
  expect(fullActionNote(t)).toBe(` Full action: ${t}.`);
});

test('exactly 80 characters is not cut', () => {
  const t = 'x'.repeat(80);
  expect(actionTitle(t)).toBe(`ACTION: ${t}`);
});

test('a long text with no spaces is cut at 80', () => {
  expect(actionTitle('y'.repeat(100))).toBe(`ACTION: ${'y'.repeat(80)}…`);
});
