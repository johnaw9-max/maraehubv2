import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import ProjectsManager from './ProjectsManager';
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

const base = { progress: 10, lead: null, notes: '', subtasks: [], status: 'in-progress', entity_id: null };
const LATE = { ...base, id: 'p1', name: 'Late project', due_date: '2026-01-01' };
const FINE = { ...base, id: 'p2', name: 'Fine project', due_date: '2099-01-01' };

async function render() {
  localStorage.clear();
  __setResponses({ projects: [LATE, FINE] });
  const c = document.createElement('div'); document.body.appendChild(c);
  await act(async () => { createRoot(c).render(<ProjectsManager />); });
  return c;
}

test('an overdue project comes first and the rest is folded with its count', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="projects-needs-heading"]').textContent).toBe('Overdue or due soon (1)');
  expect(c.textContent).toContain('Late project');
  expect(c.textContent).not.toContain('Fine project');
  const t = c.querySelector('[data-testid="projects-rest-toggle"]');
  expect(t.textContent).toContain('Everything else (1)');
  await act(async () => { t.click(); });
  expect(c.textContent).toContain('Fine project');
});

test('a project with no lead shows Choose an owner', async () => {
  const c = await render();
  expect(c.querySelector('[data-testid="project-owner-select"]')).toBeTruthy();
});
