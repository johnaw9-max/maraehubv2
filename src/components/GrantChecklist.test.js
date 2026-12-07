import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

const mockUpdates = [];
let mockError = null;
jest.mock('../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      update: (payload) => ({
        eq: async (col, id) => { mockUpdates.push({ table, payload, id }); return { error: mockError }; },
      }),
    }),
  },
}));

const { GrantChecklist, FundingLinks, CHECKLIST_ROWS } = require('./GrantChecklist');

let container; let root;
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); mockUpdates.length = 0; mockError = null; global.IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { act(() => root.unmount()); container.remove(); });

test('shows every row with a count of what is ready', () => {
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: { bank: true } }} />));
  expect(container.querySelectorAll('input[type=checkbox]').length).toBe(CHECKLIST_ROWS.length);
  expect(container.textContent).toContain(`1 of ${CHECKLIST_ROWS.length} ready`);
  expect(container.textContent).toContain('Always check the funder’s own page');
});

test('ticking a row saves it to the grant and calls onSaved', async () => {
  const onSaved = jest.fn();
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {} }} onSaved={onSaved} />));
  await act(async () => { container.querySelectorAll('input[type=checkbox]')[0].click(); });
  expect(mockUpdates).toEqual([{ table: 'grants', payload: { checklist: { entity: true } }, id: 'g1' }]);
  expect(onSaved).toHaveBeenCalledWith('g1', { entity: true });
  expect(container.textContent).toContain(`1 of ${CHECKLIST_ROWS.length} ready`);
});

test('a failed save puts the tick back and says so', async () => {
  mockError = { message: 'nope' };
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {} }} />));
  await act(async () => { container.querySelectorAll('input[type=checkbox]')[0].click(); });
  expect(container.querySelectorAll('input[type=checkbox]')[0].checked).toBe(false);
  expect(container.textContent).toContain('Could not save that tick');
});

test('the funder help line names its source and date', () => {
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {} }} />));
  const btn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'What the funder says');
  act(() => { btn.click(); });
  expect(container.textContent).toContain('read 7 December 2026');
});

test('funding links point at the official pages', () => {
  act(() => root.render(<FundingLinks />));
  const hrefs = Array.from(container.querySelectorAll('a')).map(a => a.getAttribute('href'));
  expect(hrefs).toEqual([
    'https://www.tupu.nz/en/kokiri/search-for-funding-opportunities/',
    'https://www.communitymatters.govt.nz/important-dia-funding-dates',
  ]);
});
