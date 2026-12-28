import React from 'react';
import { createRoot } from 'react-dom/client';
import { act, Simulate } from 'react-dom/test-utils';

global.IS_REACT_ACT_ENVIRONMENT = true;

process.env.REACT_APP_AI_SECRETARY = 'on';
process.env.REACT_APP_CALENDAR_EVENTS = 'on';
const SecretaryScreen = require('./SecretaryScreen').default;
const { AI_SECRETARY_ON } = require('./SecretaryScreen');
const { __state } = require('../lib/supabase');

jest.mock('../lib/audit', () => ({ logAudit: jest.fn() }));
jest.mock('../lib/supabase', () => {
  const state = { invoked: [], inserted: [], reply: null, meetings: [], events: [], tables: {}, aiEnabled: true };
  function builder(table) {
    const b = {
      select: () => b,
      single: () => Promise.resolve({ data: table === 'marae_settings' ? { id: 'ent-1', marae_name: 'Test Marae', ai_drafting_enabled: state.aiEnabled } : null, error: null }),
      insert: (rows) => { state.inserted.push({ table, rows }); return Promise.resolve({ error: null }); },
      then: (resolve) => resolve({ data: table === 'meetings' ? state.meetings : table === 'calendar_events' ? state.events : (state.tables[table] || []), error: null }),
    };
    return b;
  }
  return {
    __state: state,
    supabase: {
      from: (t) => builder(t),
      functions: { invoke: (name, opts) => { state.invoked.push({ name, body: opts.body }); return Promise.resolve({ data: state.reply, error: null }); } },
      auth: { getUser: () => Promise.resolve({ data: { user: { email: 't@example.com' } } }) },
    },
  };
});

let container, root;
async function mount() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<SecretaryScreen />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function pasteAndRead(text) {
  const ta = container.querySelector('[data-testid="secretary-text"]');
  await act(async () => { ta.value = text; Simulate.change(ta, { target: ta }); });
  await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-read"]')); });
  await flush();
}

beforeEach(() => { __state.invoked = []; __state.inserted = []; __state.reply = null; __state.meetings = []; __state.events = []; __state.tables = {}; __state.aiEnabled = true; });
afterEach(() => { if (root) { act(() => root.unmount()); container.remove(); root = null; } });

describe('Secretary screen', () => {
  it('is switched on by the app setting', () => {
    expect(AI_SECRETARY_ON).toBe(true);
  });

  it('reads a list of dates, shows a draft, and saves only what is ticked', async () => {
    __state.reply = { job: 'dates', skipped: 1, items: [
      { date: '2099-02-14', title: null, meeting_type: null, date_note: 'The year was not written, so it was taken as 2099.', quote: 'x' },
      { date: '2099-03-14', title: null, meeting_type: 'AGM', date_note: null, quote: 'y' },
    ] };
    await mount();
    await pasteAndRead('Sunday 14 February\nSunday 14 March 2099 AGM');
    expect(__state.invoked[0].name).toBe('secretary-read');
    expect(__state.invoked[0].body).toEqual({ maraeName: 'Test Marae', text: 'Sunday 14 February\nSunday 14 March 2099 AGM' });
    expect(container.textContent).toContain('Draft by AI');
    expect(container.textContent).toContain('I found 2 meeting dates.');
    expect(container.textContent).toContain('1 could not be read');
    const rows = container.querySelectorAll('[data-testid="secretary-row"]');
    expect(rows).toHaveLength(2);
    // untick the first, then add
    const box = rows[0].querySelector('input[type="checkbox"]');
    await act(async () => { Simulate.change(box, { target: { checked: false } }); });
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
    await flush();
    expect(__state.inserted).toHaveLength(1);
    expect(__state.inserted).toHaveLength(1);
    expect(__state.inserted[0].table).toBe('calendar_events');
    expect(__state.inserted[0].rows).toEqual([{ title: 'AGM', event_date: '2099-03-14', note: null }]);
    expect(container.querySelector('[data-testid="secretary-done"]').textContent).toContain('Added 1 date to the Calendar.');
    expect(__state.inserted.some((i) => i.table === 'meetings')).toBe(false);
  });

  it('saves nothing until the trustee presses Add', async () => {
    __state.reply = { job: 'dates', skipped: 0, items: [{ date: '2099-02-14', title: null, meeting_type: null, date_note: null, quote: 'x' }] };
    await mount();
    await pasteAndRead('14 February 2099');
    expect(__state.inserted).toHaveLength(0);
  });

  it('a meeting already in the app starts unticked and is not added again', async () => {
    __state.meetings = [{ title: 'Trustee Meeting', meeting_type: 'Trustee Meeting', meeting_date: '2099-02-14' }];
    __state.reply = { job: 'dates', skipped: 0, items: [{ date: '2099-02-14', title: null, meeting_type: null, date_note: null, quote: 'x' }] };
    await mount();
    await pasteAndRead('14 February 2099');
    expect(container.textContent).toContain('Already added');
    expect(container.querySelector('[data-testid="secretary-add"]').disabled).toBe(true);
  });

  it('a date already on the Calendar as an event starts unticked too', async () => {
    __state.events = [{ title: 'Trustee Meeting', event_date: '2099-02-14' }];
    __state.reply = { job: 'dates', skipped: 0, items: [{ date: '2099-02-14', title: null, meeting_type: null, date_note: null, quote: 'x' }] };
    await mount();
    await pasteAndRead('14 February 2099');
    expect(container.textContent).toContain('Already added');
    expect(container.querySelector('[data-testid="secretary-add"]').disabled).toBe(true);
  });

  it('says so plainly when it cannot tell what the text is, and saves nothing', async () => {
    __state.reply = { job: 'unknown', items: [], skipped: 0 };
    await mount();
    await pasteAndRead('Some minutes about the roof');
    expect(container.querySelector('[data-testid="secretary-unknown"]').textContent).toContain('could not tell');
    expect(__state.inserted).toHaveLength(0);
  });

  it('says what it can, cannot and never does, using its list of jobs', async () => {
    await mount();
    const t = container.querySelector('[data-testid="secretary-can"]').textContent;
    expect(t).toContain('It can:');
    expect(t).toContain('add a list of meeting dates to the Calendar');
    expect(t).toContain('add jobs to Tasks');
    expect(t).toContain("It can't yet:");
    expect(t).toContain('It never: changes or deletes what you already have, or sends anything.');
  });

  it.each([
    ['contacts', { fields: { full_name: 'Hana Smith', phone: '021 123 4567' }, notes: [], quote: 'Hana Smith 021 123 4567' }, { full_name: 'Hana Smith', phone: '021 123 4567', email: null, notes: null }, 'Added 1 contact to Contacts.'],
    ['blocked_dates', { fields: { from_date: '2099-12-25', to_date: '2099-12-25' }, notes: [], quote: 'x' }, { from_date: '2099-12-25', to_date: '2099-12-25', reason: 'Blocked' }, 'Added 1 blocked date to the Calendar.'],
    ['grants', { fields: { name: 'Lotteries', amount: 25000 }, notes: [], quote: 'x' }, { name: 'Lotteries', funder: null, amount: 25000, deadline: null, notes: null, category: 'Other', status: 'researching' }, 'Added 1 grant to Grants.'],
    ['tasks', { fields: { title: 'Book the van', assigned_to: 'Hana' }, notes: [], quote: 'x' }, { title: 'Book the van', description: '', assigned_to: 'Hana', due_date: null, priority: 'Medium', status: 'open' }, 'Added 1 task to Tasks.'],
    ['assets', { fields: { name: 'Kitchen fridge' }, notes: [], quote: 'x' }, { name: 'Kitchen fridge', category: 'Other', location: null, notes: null }, 'Added 1 asset to Assets.'],
    ['interest_register', { fields: { trustee_name: 'Rangi Ngata', nature_of_interest: 'brother owns the roofing company' }, notes: [], quote: 'x' }, { trustee_name: 'Rangi Ngata', nature_of_interest: 'brother owns the roofing company', related_matter: null, date_declared: null }, 'Added 1 declared interest to the Interest Register.'],
    ['goals', { fields: { name: 'Fix the roof' }, notes: [], quote: 'x' }, { name: 'Fix the roof', description: null, responsible_name: null, target_date: null, focus_area: 'General', status: 'not_started', progress: 0 }, 'Added 1 goal to Goals.'],
    ['contractors', { fields: { name: 'Rangi Plumbing', trade: 'Plumber' }, notes: [], quote: 'x' }, { name: 'Rangi Plumbing', trade: 'Plumber', company: null, phone: null, email: null, address: null, notes: null }, 'Added 1 contractor to Contractors.'],
  ])('%s: saves only to its own table, and says where', async (job, item, payload, message) => {
    __state.reply = { job, skipped: 0, items: [item] };
    await mount();
    await pasteAndRead('some pasted text');
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
    await flush();
    expect(__state.inserted).toHaveLength(1);
    expect(__state.inserted[0].table).toBe(job);
    expect(__state.inserted[0].rows).toEqual([payload]);
    expect(container.querySelector('[data-testid="secretary-done"]').textContent).toContain(message);
  });

  it('a risk cannot be added until a trustee chooses how likely and how serious, and goes to risk_register only', async () => {
    __state.reply = { job: 'risks', skipped: 0, items: [{ fields: { risk_description: 'Fire in the kitchen' }, notes: [], quote: 'x' }] };
    await mount();
    await pasteAndRead('Fire in the kitchen');
    expect(container.querySelector('[data-testid="secretary-add"]').disabled).toBe(true);
    const pick = async (label, value) => { const el = container.querySelector(`select[aria-label="${label}"]`); await act(async () => { el.value = value; Simulate.change(el, { target: el }); }); };
    await pick('How likely', 'Medium');
    await pick('How serious', 'High');
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
    await flush();
    expect(__state.inserted).toHaveLength(1);
    expect(__state.inserted[0].table).toBe('risk_register');
    expect(__state.inserted[0].rows[0]).toMatchObject({ risk_description: 'Fire in the kitchen', likelihood: 'Medium', consequence: 'High', risk_rating: 'High', status: 'Open' });
  });

  it('a record already in the app starts unticked and is not added again', async () => {
    __state.tables.contacts = [{ full_name: 'Hana Smith', phone: '021 123 4567' }];
    __state.reply = { job: 'contacts', skipped: 0, items: [{ fields: { full_name: 'Hana Smith', phone: '021 123 4567' }, notes: [], quote: 'x' }] };
    await mount();
    await pasteAndRead('Hana Smith 021 123 4567');
    expect(container.textContent).toContain('Already added');
    expect(container.querySelector('[data-testid="secretary-add"]').disabled).toBe(true);
  });

  it('a records job saves nothing until Add is pressed', async () => {
    __state.reply = { job: 'tasks', skipped: 0, items: [{ fields: { title: 'Book the van' }, notes: [], quote: 'x' }] };
    await mount();
    await pasteAndRead('Book the van');
    expect(__state.inserted).toHaveLength(0);
  });

  it('asks for text before it reads', async () => {
    await mount();
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-read"]')); });
    expect(container.textContent).toContain('Paste something first.');
    expect(__state.invoked).toHaveLength(0);
  });

  it('shows what was pasted beside the draft, with the words each date came from and any line it missed', async () => {
    __state.reply = { job: 'dates', skipped: 0, items: [
      { date: '2099-02-14', title: null, meeting_type: null, date_note: null, quote: 'Sunday 14 February 2099' },
    ] };
    await mount();
    await pasteAndRead('Sunday 14 February 2099\nKarakia to open every hui');
    const lines = container.querySelectorAll('[data-testid="secretary-line"]');
    expect(lines).toHaveLength(2);
    expect(lines[0].getAttribute('data-picked')).toBe('yes');
    expect(lines[1].getAttribute('data-picked')).toBe('no');
    expect(lines[1].textContent).toContain('No date picked up');
    expect(container.querySelector('[data-testid="secretary-original"]').textContent).toContain('Karakia to open every hui');
    expect(container.querySelector('[data-testid="secretary-quote"]').textContent).toContain('Sunday 14 February 2099');
  });
});
