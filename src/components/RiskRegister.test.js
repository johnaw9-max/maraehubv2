import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import RiskRegister from './RiskRegister';
import { __setResponses } from '../lib/supabase';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../lib/supabase', () => {
  let responses = {};
  function builder(table) {
    const b = {
      select: () => b, order: () => b, is: () => b, not: () => b, in: () => b, eq: () => b, gte: () => b, limit: () => b,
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

const base = { category: 'Governance', likelihood: 'Low', consequence: 'Low', controls: '', notes: '', entity_id: null, owner: null, review_date: null, status: 'Open' };
const HIGH = { ...base, id: 'r1', risk_description: 'High one', risk_rating: 'High' };
const LOW = { ...base, id: 'r2', risk_description: 'Low one', risk_rating: 'Low' };

async function render() {
  localStorage.clear();
  __setResponses({ risk_register: [HIGH, LOW] });
  const c = document.createElement('div'); document.body.appendChild(c);
  await act(async () => { createRoot(c).render(<RiskRegister />); });
  return c;
}

test('high-rated open risks come first, the rest is folded with its count', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="risk-needs-heading"]').textContent).toBe('High, overdue or due soon (1)');
  expect(c.textContent).toContain('High one');
  expect(c.textContent).not.toContain('Low one');
  const t = c.querySelector('[data-testid="risk-rest-toggle"]');
  expect(t.textContent).toContain('Everything else (1)');
  await act(async () => { t.click(); });
  expect(c.textContent).toContain('Low one');
});

test('a risk with no owner shows Choose an owner and a risk with no review date says No date', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="risk-owner-select"]')).toBeTruthy();
  expect(c.textContent).toContain('No date');
});

test('clicking a risk row opens it for editing, but its owner picker does not', async () => {
  const c = await render();
  const sel = c.querySelector('[data-testid="risk-owner-select"]');
  await act(async () => { sel.click(); });
  expect(c.textContent).not.toContain('Edit Risk');
  const row = Array.from(c.querySelectorAll('.list-row')).find(r => r.textContent.includes('High one'));
  await act(async () => { row.click(); });
  expect(c.textContent).toContain('Edit Risk');
});
