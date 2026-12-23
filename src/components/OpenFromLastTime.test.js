import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

jest.mock('../lib/supabase', () => ({ supabase: {} }));
import { OpenFromLastTime } from './CommitteeMinutes';

let container;
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); localStorage.clear(); });
afterEach(() => { document.body.removeChild(container); });

function render(props) {
  const root = createRoot(container);
  act(() => { root.render(<OpenFromLastTime {...props} />); });
}

test('shows nothing when nothing is open', () => {
  render({ actions: [], resolutions: [] });
  expect(container.textContent).toBe('');
});

test('lists open actions and decisions with a count', () => {
  render({
    actions: [{ id: 'a1', description: 'Book the plumber', assigned_to: 'Aroha', due_date: '2026-12-30' }],
    resolutions: [{ id: 'r1', description: 'Buy a new urn', status: 'Passed' }],
  });
  expect(container.textContent).toContain('Still open from last time (2)');
  expect(container.textContent).toContain('Book the plumber');
  expect(container.textContent).toContain('Buy a new urn');
  expect(container.textContent).toContain('Not done yet');
  expect(container.textContent).not.toContain('Passed');
});

test('can be folded away', () => {
  render({ actions: [{ id: 'a1', description: 'Book the plumber', assigned_to: '', due_date: null }], resolutions: [] });
  act(() => { container.querySelector('[data-testid="open-from-last-time-toggle"]').click(); });
  expect(container.textContent).toContain('Still open from last time (1)');
  expect(container.textContent).not.toContain('Book the plumber');
});

test('shows only five of each and says how many more', () => {
  const actions = Array.from({ length: 7 }, (_, i) => ({ id: 'a' + i, description: 'Job ' + i, assigned_to: 'X', due_date: null }));
  render({ actions, resolutions: [] });
  expect(container.textContent).toContain('and 2 more');
});
