jest.mock('../lib/supabase', () => ({ supabase: {} }));
import { moreLines } from './FounderDashboard';

test('plain lines for follow-through, reminders and coming back', () => {
  const l = moreLines({ more: { actions: { open_now: 43, overdue_now: 5, no_date: 2 }, tasks: { done_in_window: 4, avg_days: 3.5 },
    reminders: { sent: 7, actions: 4, done_now: 1 }, coming_back: { newcomers: 6, came_back: 2 } } });
  expect(l[0]).toContain('43 meeting actions open (5 overdue, 2 with no date)');
  expect(l[0]).toContain('about 3.5 days each');
  expect(l[1]).toBe('Reminders: 7 overdue reminders on 4 actions; 1 done now.');
  expect(l[2]).toContain('2 of 6');
});
test('says so when there is nothing yet or the data is missing', () => {
  expect(moreLines(null)[0]).toContain('not available');
  const l = moreLines({ more: { actions: {}, tasks: {}, reminders: { sent: 0 }, coming_back: { newcomers: 0 } } });
  expect(l[1]).toBe('Reminders: none sent in 30 days.');
  expect(l[2]).toContain('not enough');
});
