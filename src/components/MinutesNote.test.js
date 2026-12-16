import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import MinutesNote from './MinutesNote';
const { DropInHelp, DropInHelpButton } = require('./DropInHelp');

function mount(el) {
  const c = document.createElement('div'); document.body.appendChild(c);
  act(() => { ReactDOM.render(el, c); });
  return c;
}

beforeEach(() => { document.body.innerHTML = ''; localStorage.clear(); });

test('the Minutes note shrinks and opens again, and does not explain Drop in minutes', () => {
  const c = mount(<MinutesNote />);
  expect(c.textContent).toContain('keep a record of each meeting');
  expect(c.textContent).not.toContain('Drop in minutes');
  act(() => { c.querySelector('[data-testid="minutes-note-toggle"]').click(); });
  expect(c.textContent).not.toContain('keep a record of each meeting');
  act(() => { c.querySelector('[data-testid="minutes-note-toggle"]').click(); });
  expect(c.textContent).toContain('keep a record of each meeting');
});

test('the ? help explains Drop in minutes and can be toggled', () => {
  let toggled = 0;
  const c = mount(<div><DropInHelpButton open onToggle={() => { toggled += 1; }} /><DropInHelp /></div>);
  expect(c.querySelector('[data-testid="dropin-help"]').textContent).toContain('jobs, risks, decisions, assets and grants');
  act(() => { c.querySelector('[data-testid="dropin-help-toggle"]').click(); });
  expect(toggled).toBe(1);
});
