import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import MaintenanceHistoryBoard from './MaintenanceHistoryBoard';

jest.mock('../lib/supabase', () => ({
  supabase: { from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const categories = {
  emergency: { label: 'Emergency', icon: '🆘', bg: '#eee', color: '#111' },
  trustee: { label: 'Trustee', icon: '👥', bg: '#eee', color: '#111' },
};
const items = [
  { id: 'a', name: 'Generator — tested, fuelled, serviced', category: 'emergency', renewal_months: 3 },
  { id: 'b', name: 'Fire extinguishers — inspected and serviced', category: 'emergency', renewal_months: 12 },
  { id: 'c', name: 'Current list of trustees', category: 'trustee', renewal_months: 12 },
];

async function mount(props = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(<MaintenanceHistoryBoard items={items} categories={categories} refreshKey={0}
      onOpenHistory={() => {}} maraeName="Test" {...props} />);
  });
  return { el, root };
}

async function type(el, text) {
  const input = el.querySelector('input[type="search"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const rowNames = el => [...el.querySelectorAll('tbody tr')].map(r => r.textContent).filter(t => /—/.test(t) || /Current list/.test(t));

test('shows every row with no search, and says nothing is recorded yet', async () => {
  const { el } = await mount();
  expect(el.textContent).toMatch(/Generator/);
  expect(el.textContent).toMatch(/Fire extinguishers/);
  expect(el.textContent).toMatch(/Current list of trustees/);
  expect(el.textContent).toMatch(/Nothing is recorded yet, so nothing counts as compliant/);
});

test('the no-record list is folded away until asked for', async () => {
  const { el } = await mount();
  expect(el.textContent).toMatch(/3 regular checks have no record yet/);
  expect(el.textContent).not.toMatch(/It may have been done but not written down/);
  const toggle = [...el.querySelectorAll('button')].find(b => b.textContent === 'Show the list');
  await act(async () => { toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  expect(el.textContent).toMatch(/It may have been done but not written down/);
});

test('search narrows the grid, ignores capitals, and hides empty categories', async () => {
  const { el } = await mount();
  await type(el, 'GENERATOR');
  expect(el.textContent).toMatch(/1 of 3 shown/);
  expect(el.querySelector('tbody').textContent).toMatch(/Generator/);
  expect(el.querySelector('tbody').textContent).not.toMatch(/Fire extinguishers/);
  expect(el.querySelector('tbody').textContent).not.toMatch(/Trustee/);
});

test('no match offers to add it as a new check, with the typed words', async () => {
  const onAddItem = jest.fn();
  const { el } = await mount({ onAddItem });
  await type(el, 'lawn mowing');
  expect(el.querySelector('table')).toBeNull();
  expect(el.textContent).toMatch(/No check called “lawn mowing” yet/);
  const add = [...el.querySelectorAll('button')].find(b => /Add “lawn mowing” as a new check/.test(b.textContent));
  await act(async () => { add.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  expect(onAddItem).toHaveBeenCalledWith('lawn mowing');
});

test('clearing the search brings the full grid back', async () => {
  const { el } = await mount();
  await type(el, 'zzz');
  expect(el.querySelector('table')).toBeNull();
  const clear = [...el.querySelectorAll('button')].find(b => /Clear/.test(b.textContent));
  await act(async () => { clear.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  expect(el.querySelector('table')).not.toBeNull();
  expect(el.querySelector('tbody').textContent).toMatch(/Fire extinguishers/);
});
