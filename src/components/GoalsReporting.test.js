import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import GoalsReporting from './GoalsReporting';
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

const past = '2026-01-01';
const later = '2099-01-01';
const base = { description: '', focus_area: 'General', related_module: '', responsible_name: null, status: 'in_progress', progress: 10, notes: '', entity_id: null, start_date: null };
const BEHIND = { ...base, id: 'g1', name: 'Behind goal', target_date: past };
const FINE = { ...base, id: 'g2', name: 'Fine goal', target_date: later };

async function render() {
  localStorage.clear();
  __setResponses({ goals: [BEHIND, FINE] });
  const c = document.createElement('div'); document.body.appendChild(c);
  await act(async () => { createRoot(c).render(<GoalsReporting />); });
  const manage = Array.from(c.querySelectorAll('button')).find(b => b.textContent.includes('Manage Goals'));
  await act(async () => { manage.click(); });
  return c;
}

test('behind goals come first and the rest is folded with its count', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="goals-needs-heading"]').textContent).toBe('Behind or at risk (1)');
  expect(c.textContent).toContain('Behind goal');
  expect(c.textContent).not.toContain('Fine goal');
  const t = c.querySelector('[data-testid="goals-rest-toggle"]');
  expect(t.textContent).toContain('Everything else (1)');
  await act(async () => { t.click(); });
  expect(c.textContent).toContain('Fine goal');
});

test('a goal with no owner shows Choose an owner', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="goal-owner-select"]')).toBeTruthy();
});

test('clicking a goal row opens it for editing, but its owner picker does not', async () => {
  const c = await render();
  const sel = c.querySelector('[data-testid="goal-owner-select"]');
  await act(async () => { sel.click(); });
  expect(c.textContent).not.toContain('Edit Goal');
  const row = Array.from(c.querySelectorAll('.list-row')).find(r => r.textContent.includes('Behind goal'));
  await act(async () => { row.click(); });
  expect(c.textContent).toContain('Edit Goal');
});
