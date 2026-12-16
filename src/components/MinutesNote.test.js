import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import MinutesNote from './MinutesNote';
jest.mock('../lib/supabase', () => ({ supabase: {} }));
const DropInMinutes = require('./DropInMinutes').default;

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

test('Drop in minutes has its own ? help that can be hidden', () => {
  const c = mount(<DropInMinutes maraeName="Test" requestConsent={() => true} onRead={() => {}} onClose={() => {}} />);
  expect(c.querySelector('[data-testid="dropin-help"]').textContent).toContain('jobs, risks, decisions, assets and grants');
  act(() => { c.querySelector('[data-testid="dropin-help-toggle"]').click(); });
  expect(c.querySelector('[data-testid="dropin-help"]')).toBeNull();
});
