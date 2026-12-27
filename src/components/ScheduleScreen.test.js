import React from 'react';
import { createRoot } from 'react-dom/client';
import { act, Simulate } from 'react-dom/test-utils';

global.IS_REACT_ACT_ENVIRONMENT = true;

// The new Maintenance Schedule screen is switched on per app with REACT_APP_TASK_CYCLE=on.
process.env.REACT_APP_TASK_CYCLE = 'on';
process.env.REACT_APP_SCHEDULE_NO_DONE = 'on';
process.env.REACT_APP_COMPLIANCE_LABEL = 'Maintenance Schedule';
const ComplianceTracker = require('./ComplianceTracker').default;
const { __reset, __setResponses } = require('../lib/supabase');
const { TASK_SOURCES } = require('../lib/taskSync');

jest.mock('../lib/supabase', () => {
  let responses = {};
  function builder(table) {
    const b = {
      select: () => b, order: () => b, is: () => b, not: () => b, like: () => b,
      gte: () => b, limit: () => b, in: () => b, eq: () => b,
      single: () => Promise.resolve({ data: null, error: null }),
      maybeSingle: () => Promise.resolve({ data: Array.isArray(responses[table]) ? (responses[table][0] || null) : null, error: null }),
      update: () => b,
      insert: () => Promise.resolve({ data: null, error: null }),
      delete: () => b,
      then: resolve => resolve({ data: responses[table] || [], error: null }),
    };
    return b;
  }
  return {
    supabase: {
      from: table => builder(table),
      auth: { getUser: () => Promise.resolve({ data: { user: { email: 'test@example.com' } } }) },
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    },
    __reset: () => { responses = {}; },
    __setResponses: r => { responses = r; },
  };
});

function daysFromToday(n) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
}
const BASE = {
  category: 'building', classification: 'task', notes: null, legal_basis: null, legal_basis_detail: null,
  entity_id: null, linked_service_reminder_id: null, linked_document_id: null, linked_expense_id: null,
  workflow_template_id: null, document_url: null, risk_prompt_dismissed_at: null, last_checked_date: null,
};
const EP_MARKER = { ...BASE, id: 'ep1', category: 'emergency_preparedness', name: 'EP Marker Item', due_date: daysFromToday(300), last_checked_date: '2026-09-01', renewal_months: 12, responsible_name: 'Bea Owner' };
const OVERDUE = { ...BASE, id: 's1', name: 'Oven service', due_date: daysFromToday(-10), renewal_months: 12, responsible_name: 'Alice Owner' };
const LATER = { ...BASE, id: 's3', name: 'Insurance renewal', due_date: daysFromToday(200), last_checked_date: '2026-09-01', renewal_months: 6, responsible_name: null };
const NO_DATE = { ...BASE, id: 's4', name: 'Water assessment', due_date: null, renewal_months: null, responsible_name: null };
// The real shapes: an overdue task carries only a source id; a due-soon task also carries a source type.
const ON_TASK = [{ id: 'tk1', title: 'OVERDUE: Oven service', description: 'Compliance item overdue. Arrange renewal immediately. [source_id:s1]' }];
const UPCOMING_TASK = [{ id: 'tk2', title: 'UPCOMING: Insurance renewal — due in 12 days', description: 'Due soon. [source_type:compliance] [source_id:s3]' }];
const OTHER_TASK = [{ id: 'tk3', title: 'ACTION: Ring the builder', description: 'From the hui. [source_type:minutes] [source_id:s3]' }];

let containers = [];
beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  containers.forEach(({ root, container }) => { act(() => { root.unmount(); }); container.remove(); });
  containers = [];
});

async function renderScreen(items, extra = {}) {
  __reset();
  __setResponses({ compliance_items: items, tasks: [{ id: 'tk0' }], ...extra });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<ComplianceTracker />); });
  containers.push({ root, container });
  return container;
}
const q = (c, id) => c.querySelector('[data-testid="' + id + '"]');
async function click(el) { await act(async () => { Simulate.click(el); }); }
function rowOf(c, text) { return Array.from(c.querySelectorAll('.panel')).find(p => p.textContent.includes(text)); }

describe('the Maintenance Schedule screen', () => {
  test('one list, no tabs, no filter fold-out, no Getting Started style extras', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE, LATER, NO_DATE]);
    expect(q(c, 'schedule-oneline').textContent).toContain('They stay on this list all year');
    expect(q(c, 'dated-heading').textContent).toBe('Next due first');
    expect(q(c, 'stage-tab-1')).toBeNull();
    expect(c.textContent).not.toContain('Filter and sort');
    expect(c.textContent).not.toContain('Start here');
    expect(c.textContent).not.toContain('Everything else');
    expect(c.textContent).not.toContain('Overdue or due soon');
    expect(q(c, 'howto-help')).toBeNull();
    expect(q(c, 'schedule-howto')).toBeNull();
    expect(q(c, 'schedule-footer').textContent).toContain('Does not apply to us');
    expect(c.textContent).toContain('+ Add job');
  });

  test('jobs are listed with the soonest date first', async () => {
    const c = await renderScreen([EP_MARKER, LATER, OVERDUE]);
    const t = c.textContent;
    expect(t.indexOf('Oven service')).toBeLessThan(t.indexOf('Insurance renewal'));
    expect(t.indexOf('Insurance renewal')).toBeLessThan(t.indexOf('EP Marker Item'));
  });

  test('a job with a task waiting says On Tasks, and the tiles count it', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE, LATER, NO_DATE], { tasks: ON_TASK });
    const onTasks = c.querySelectorAll('[data-testid="on-tasks"]');
    expect(onTasks.length).toBe(1);
    expect(rowOf(c, 'Oven service').querySelector('[data-testid="on-tasks"]')).not.toBeNull();
    expect(q(c, 'tile-ontasks').textContent).toContain('1');
    expect(q(c, 'tile-ontasks').textContent).toContain('On Tasks');
    expect(q(c, 'tile-later').textContent.startsWith('2')).toBe(true);
    expect(q(c, 'tile-nodate').textContent.startsWith('1')).toBe(true);
  });

  test('a due-soon task and a set-up task also give the label, but another kind of task does not', async () => {
    const withUpcoming = await renderScreen([EP_MARKER, LATER], { tasks: UPCOMING_TASK });
    expect(rowOf(withUpcoming, 'Insurance renewal').querySelector('[data-testid="on-tasks"]')).not.toBeNull();
    const withOther = await renderScreen([EP_MARKER, LATER], { tasks: OTHER_TASK });
    expect(rowOf(withOther, 'Insurance renewal').querySelector('[data-testid="on-tasks"]')).toBeNull();
  });

  test('dates stay plain: the schedule never says overdue', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE]);
    expect(c.textContent).not.toMatch(/overdue/i);
    expect(rowOf(c, 'Oven service').textContent).toContain('Every year');
  });

  test('opening a row shows who looks after it, the date and the buttons', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE], { tasks: ON_TASK });
    const row = rowOf(c, 'Oven service');
    await click(row.querySelector('.list-row'));
    expect(row.textContent).toContain('Who looks after it');
    expect(row.querySelector('[data-testid="schedule-owner"]')).not.toBeNull();
    expect(row.querySelector('[data-testid="see-on-tasks"]')).not.toBeNull();
    expect(row.querySelector('[data-testid="set-date-repeat"]').textContent).toBe('Change date or repeat');
    expect(row.querySelector('[data-testid="does-not-apply"]').textContent).toBe('Does not apply to us');
    // this marae has no Done button on the schedule
    expect(row.querySelector('[data-testid="schedule-mark-done"]')).toBeNull();
  });

  test('a job with no task waiting has no See it on Tasks button', async () => {
    const c = await renderScreen([EP_MARKER, LATER]);
    const row = rowOf(c, 'Insurance renewal');
    await click(row.querySelector('.list-row'));
    expect(row.querySelector('[data-testid="see-on-tasks"]')).toBeNull();
  });

  test('See it on Tasks goes to the Tasks page', async () => {
    const seen = jest.fn();
    window.addEventListener('marae:navigate', seen);
    const c = await renderScreen([EP_MARKER, OVERDUE], { tasks: ON_TASK });
    const row = rowOf(c, 'Oven service');
    await click(row.querySelector('.list-row'));
    await click(row.querySelector('[data-testid="see-on-tasks"]'));
    window.removeEventListener('marae:navigate', seen);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0][0].detail).toEqual({ tab: 'tasks' });
  });

  test('Does not apply to us opens the reason box for any job, dated or not', async () => {
    const c = await renderScreen([EP_MARKER, LATER]);
    const row = rowOf(c, 'Insurance renewal');
    await click(row.querySelector('.list-row'));
    await click(row.querySelector('[data-testid="does-not-apply"]'));
    expect(c.querySelector('[data-testid="not-applicable-reason"]')).not.toBeNull();
  });

  test('jobs with no date wait behind one Show button, with a line saying what to do', async () => {
    const c = await renderScreen([EP_MARKER, NO_DATE]);
    expect(q(c, 'no-date-explainer').textContent).toContain('add when it was last done');
    expect(c.textContent).not.toContain('Water assessment');
    await click(q(c, 'no-date-toggle'));
    expect(c.textContent).toContain('Water assessment');
    expect(q(c, 'no-date-toggle').textContent).toBe('Hide these jobs');
  });

  test('searching shows matching jobs even when they have no date', async () => {
    const c = await renderScreen([EP_MARKER, NO_DATE]);
    const input = c.querySelector('input[type="search"], input');
    await act(async () => { Simulate.change(input, { target: { value: 'water' } }); });
    expect(c.textContent).toContain('Water assessment');
  });

  test('only the first ten show until Show all', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...BASE, id: 'm' + i, name: 'Job number ' + (100 + i), due_date: daysFromToday(20 + i), last_checked_date: '2026-09-01', renewal_months: 12, responsible_name: 'Alice Owner' }));
    const c = await renderScreen([EP_MARKER, ...many]);
    expect(c.textContent).toContain('Job number 109');
    expect(c.textContent).not.toContain('Job number 111');
    expect(q(c, 'show-all-dated').textContent).toBe('Show all 13');
    await click(q(c, 'show-all-dated'));
    expect(c.textContent).toContain('Job number 111');
  });

  test('the Everyone drop-down narrows the list to one person', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE, LATER]);
    const sel = c.querySelector('select[aria-label="Filter by owner"]');
    expect(sel.textContent).toContain('Everyone');
    await act(async () => { Simulate.change(sel, { target: { value: 'Alice Owner' } }); });
    expect(c.textContent).toContain('Oven service');
    expect(c.textContent).not.toContain('Insurance renewal');
  });
});

describe('the shortcut buttons under the intro line', () => {
  test('History and Incident Register are always showing, with no menu to open', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE], { compliance_completions: [] });
    expect(q(c, 'more-toggle')).toBeNull();
    expect(q(c, 'shortcut-history').textContent).toContain('Maintenance History');
    expect(q(c, 'shortcut-incidents').textContent).toContain('Incident Register');
    await click(q(c, 'shortcut-incidents'));
    expect(c.textContent).toContain('← Compliance Items');
  });

  test('Ask a question is not shown when AI is off', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE]);
    expect(q(c, 'shortcut-ask')).toBeNull();
    expect(q(c, 'ask-compliance')).toBeNull();
  });

  test('Ask a question is shown when AI is on, opens straight away, and closes', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE], { marae_settings: [{ id: 'ms1', ai_drafting_enabled: true }] });
    expect(q(c, 'ask-compliance')).toBeNull();
    await click(q(c, 'shortcut-ask'));
    expect(q(c, 'ask-compliance')).not.toBeNull();
    expect(c.textContent).toContain('Type your question in plain words');
    await click(q(c, 'ask-toggle'));
    expect(q(c, 'ask-compliance')).toBeNull();
  });
});

describe('one name for the page', () => {
  test('the page title is Maintenance Schedule', async () => {
    const c = await renderScreen([EP_MARKER, OVERDUE]);
    expect(c.textContent).toContain('Maintenance Schedule');
  });

  test('tasks made from the schedule are tagged with the same name', () => {
    expect(TASK_SOURCES.find(t => t.prefix === 'OVERDUE: ').label).toBe('Maintenance Schedule');
    expect(TASK_SOURCES.find(t => t.prefix === 'SET UP: ').label).toBe('Maintenance Schedule set-up');
  });
});
