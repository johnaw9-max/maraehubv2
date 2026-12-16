import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import MinutesNote from './MinutesNote';

function mount(props) {
  const c = document.createElement('div'); document.body.appendChild(c);
  act(() => { ReactDOM.render(<MinutesNote {...props} />, c); });
  return c;
}

beforeEach(() => { document.body.innerHTML = ''; localStorage.clear(); });

test('shows the note, shrinks and opens again', () => {
  const c = mount({ dropInOn: false });
  expect(c.textContent).toContain('keep a record of each meeting');
  expect(c.textContent).not.toContain('Drop in minutes');
  act(() => { c.querySelector('[data-testid="minutes-note-toggle"]').click(); });
  expect(c.textContent).not.toContain('keep a record of each meeting');
  act(() => { c.querySelector('[data-testid="minutes-note-toggle"]').click(); });
  expect(c.textContent).toContain('keep a record of each meeting');
});

test('mentions Drop in minutes only where it is on', () => {
  expect(mount({ dropInOn: true }).textContent).toContain('Drop in minutes');
});
