import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { usePersistedOpen } from './usePersistedOpen';

function Probe({ k, d }) {
  const [open, toggle] = usePersistedOpen(k, d);
  return <button data-testid="b" onClick={toggle}>{open ? 'open' : 'closed'}</button>;
}
function mount(props) {
  const c = document.createElement('div'); document.body.appendChild(c);
  act(() => { ReactDOM.render(<Probe {...props} />, c); });
  return c;
}

beforeEach(() => localStorage.clear());

test('uses the default, toggles, and remembers the choice', () => {
  let c = mount({ k: 'x', d: true });
  expect(c.textContent).toBe('open');
  act(() => { c.querySelector('button').click(); });
  expect(c.textContent).toBe('closed');
  c = mount({ k: 'x', d: true });
  expect(c.textContent).toBe('closed');
});

test('a closed default stays closed until opened', () => {
  const c = mount({ k: 'y', d: false });
  expect(c.textContent).toBe('closed');
});
