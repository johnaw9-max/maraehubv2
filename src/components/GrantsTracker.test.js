import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import GrantsTracker from './GrantsTracker';
import { __setResponses } from '../lib/supabase';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../lib/supabase', () => {
  let responses = {};
  function builder(table) {
    const b = {
      select: () => b, order: () => b, is: () => b, not: () => b, like: () => b, in: () => b, eq: () => b, gte: () => b, limit: () => b,
      single: () => Promise.resolve({ data: null, error: null }),
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      update: () => b, insert: () => Promise.resolve({ data: null, error: null }), delete: () => b,
      then: resolve => resolve({ data: responses[table] || [], error: null }),
    };
    return b;
  }
  return {
    supabase: { from: t => builder(t), auth: { getUser: () => Promise.resolve({ data: { user: { email: 'a@b.c' } } }) } },
    __setResponses: r => { responses = r; },
  };
});
jest.mock('../lib/useProfiles', () => () => [{ full_name: 'Alice Owner', role: 'trustee' }]);

const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
const later = new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10);
const base = { funder: 'F', category: 'Community', amount: 100, status: 'researching', owner: null, entity_id: null };
const NEAR = { ...base, id: 'g1', name: 'Near grant', deadline: soon };
const FAR = { ...base, id: 'g2', name: 'Far grant', deadline: later };

async function render() {
  localStorage.clear();
  __setResponses({ grants: [NEAR, FAR] });
  const c = document.createElement('div'); document.body.appendChild(c);
  await act(async () => { createRoot(c).render(<GrantsTracker />); });
  return c;
}

test('a grant due soon comes first and the rest is folded with its count', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="grants-needs-heading"]').textContent).toBe('Overdue or due soon (1)');
  expect(c.textContent).toContain('Near grant');
  expect(c.textContent).not.toContain('Far grant');
  const t = c.querySelector('[data-testid="grants-rest-toggle"]');
  expect(t.textContent).toContain('Everything else (1)');
  await act(async () => { t.click(); });
  expect(c.textContent).toContain('Far grant');
});

test('a grant with no owner shows Choose an owner', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="grant-owner-select"]')).toBeTruthy();
});

test('clicking a grant row opens it for editing, but its owner picker does not', async () => {
  const c = await render();
  const sel = c.querySelector('[data-testid="grant-owner-select"]');
  await act(async () => { sel.click(); });
  expect(c.querySelector('.modal')).toBeNull();
  const row = Array.from(c.querySelectorAll('.list-row')).find(r => r.textContent.includes('Near grant'));
  await act(async () => { row.click(); });
  expect(c.textContent).toContain('Edit Grant');
});
