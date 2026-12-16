import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import MinutesNote from './MinutesNote';
import { DropInHelp } from './DropInHelp';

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

test('Drop in minutes how-it-works is a dropdown, closed to start, opens on click', () => {
  const Probe = () => { const [o, setO] = React.useState(false); return <DropInHelp open={o} onToggle={() => setO(v => !v)} />; };
  const c = mount(<Probe />);
  expect(c.textContent).toContain('How Drop in minutes works');
  expect(c.querySelector('[data-testid="dropin-help"]')).toBeNull();
  act(() => { c.querySelector('[data-testid="dropin-help-toggle"]').click(); });
  expect(c.querySelector('[data-testid="dropin-help"]').textContent).toContain('jobs, risks, decisions, assets and grants');
});
