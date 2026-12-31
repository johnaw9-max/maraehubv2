import React from 'react';
import { createRoot } from 'react-dom/client';
import { act, Simulate } from 'react-dom/test-utils';

global.IS_REACT_ACT_ENVIRONMENT = true;

process.env.REACT_APP_AI_SECRETARY = 'on';
process.env.REACT_APP_CALENDAR_EVENTS = 'on';
process.env.REACT_APP_TASK_COMPLETE_PROOF = 'on';
const SecretaryScreen = require('./SecretaryScreen').default;
const { AI_SECRETARY_ON } = require('./SecretaryScreen');
const { __state } = require('../lib/supabase');
const { logAudit } = require('../lib/audit');
const { onTaskCompleted } = require('../lib/taskSync');

jest.mock('../lib/audit', () => ({ logAudit: jest.fn() }));
jest.mock('../lib/taskSync', () => ({ ...jest.requireActual('../lib/taskSync'), onTaskCompleted: jest.fn(() => Promise.resolve()) }));
jest.mock('./TaskProofPrompt', () => ({ __esModule: true, default: ({ itemName }) => <div data-testid="proof">{itemName}</div> }));
jest.mock('../lib/supabase', () => {
  const state = { invoked: [], inserted: [], reply: null, meetings: [], events: [], tables: {}, aiEnabled: true, updated: [], fresh: {}, uploaded: [], removed: [] };
  function builder(table) {
    const b = {
      select: () => b,
      eq: (c, v) => { b._id = v; return b; },
      in: () => b,
      order: () => b,
      limit: () => b,
      like: () => b,
      update: (payload) => { b._update = payload; return b; },
      maybeSingle: () => Promise.resolve({ data: table === 'marae_settings' ? { id: 'ent-1', marae_name: 'Test Marae', location: 'Rotorua' } : null, error: null }),
      single: () => Promise.resolve({ data: table === 'marae_settings' ? { id: 'ent-1', marae_name: 'Test Marae', ai_drafting_enabled: state.aiEnabled } : table === 'tasks' ? (state.fresh[b._id] || null) : null, error: null }),
      insert: (rows) => { state.inserted.push({ table, rows }); const r = Promise.resolve({ error: null }); r.select = () => Promise.resolve({ data: [{ id: `new-${state.inserted.length}`, ...(Array.isArray(rows) ? rows[0] : rows) }], error: null }); return r; },
      then: (resolve) => { if (b._update) { state.updated.push({ table, id: b._id, payload: b._update }); return resolve({ error: null }); } return resolve({ data: table === 'meetings' ? state.meetings : table === 'calendar_events' ? state.events : (state.tables[table] || []), error: null }); },
    };
    return b;
  }
  return {
    __state: state,
    supabase: {
      from: (t) => builder(t),
      functions: { invoke: (name, opts) => { state.invoked.push({ name, body: opts.body }); return Promise.resolve({ data: (state.replies && state.replies[name]) || state.reply, error: null }); } },
      storage: { from: () => ({ upload: (path) => { state.uploaded.push(path); return Promise.resolve({ error: null }); }, remove: (paths) => { state.removed.push(...paths); return Promise.resolve({ error: null }); } }) },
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

beforeEach(() => { __state.invoked = []; __state.uploaded = []; __state.removed = []; __state.replies = {}; __state.inserted = []; __state.reply = null; __state.meetings = []; __state.events = []; __state.tables = {}; __state.aiEnabled = true; __state.updated = []; __state.fresh = {}; logAudit.mockClear(); onTaskCompleted.mockClear(); });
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

  it('a typed question is answered from the compliance items, with the source line, and saves nothing', async () => {
    __state.reply = { answer: 'You need a written plan.\nWhat to do: write it.', items: [] };
    await mount();
    await pasteAndRead('Do we need a written evacuation procedure?');
    expect(__state.invoked[0].name).toBe('ask-compliance');
    expect(__state.invoked[0].body.question).toBe('Do we need a written evacuation procedure?');
    expect(container.querySelector('[data-testid="secretary-answer"]').textContent).toContain('You need a written plan.');
    expect(container.querySelector('[data-testid="ask-sources"]')).not.toBeNull();
    expect(__state.inserted).toHaveLength(0);
  });

  it('only a short single line ending in ? counts as a question', () => {
    const { isQuestion } = require('./SecretaryScreen');
    expect(isQuestion('Do we need a plan?')).toBe(true);
    expect(isQuestion('Sunday 14 March\nSunday 11 April?')).toBe(false);
    expect(isQuestion('Sunday 14 March')).toBe(false);
    expect(isQuestion('x'.repeat(501) + '?')).toBe(false);
  });

  it('drafts minutes from rough notes, saves only what is ticked, to the chosen hui', async () => {
    __state.reply = { job: 'unknown', items: [], skipped: 0 };
    __state.replies['draft-minutes'] = { draft: { minutes: 'Trustees met.', resolutions: [{ description: 'Buy an urn' }], actions: [{ description: 'Get quotes', assigned_to: 'Aroha', due_date: '2027-02-01' }, { description: 'Ring the council', assigned_to: null, due_date: null }] } };
    __state.meetings = [{ id: 'm1', title: 'Trustee Meeting', meeting_date: '2026-12-05', minutes: null }];
    await mount();
    await pasteAndRead('we met and agreed to buy an urn, Aroha to get quotes');
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-minutes-start"]')); });
    await flush();
    const sel = container.querySelector('[data-testid="secretary-minutes-hui"]');
    await act(async () => { sel.value = 'm1'; Simulate.change(sel, { target: sel }); });
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-minutes-draft"]')); });
    await flush();
    expect(__state.invoked.map((i) => i.name)).toEqual(['secretary-read', 'draft-minutes']);
    expect(__state.invoked[1].body.roughNotes).toBe('we met and agreed to buy an urn, Aroha to get quotes');
    expect(__state.inserted).toHaveLength(0); // nothing saved yet
    const acts = container.querySelectorAll('[data-testid="secretary-minutes-act"]');
    expect(acts).toHaveLength(2);
    await act(async () => { Simulate.change(acts[1], { target: { checked: false } }); });
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-minutes-save"]')); });
    await flush();
    const tables = __state.inserted.map((i) => i.table);
    expect(tables).toContain('resolutions');
    expect(tables.filter((t) => t === 'meeting_actions')).toHaveLength(1);
    expect(__state.inserted.find((i) => i.table === 'meeting_actions').rows).toMatchObject({ meeting_id: 'm1', description: 'Get quotes', assigned_to: 'Aroha', due_date: '2027-02-01' });
    expect(__state.updated.find((u) => u.table === 'meetings').payload).toEqual({ minutes: 'Trustees met.' });
    expect(container.textContent).toContain('Saved to Minutes for Trustee Meeting');
  });

  it('an uploaded file is read into the box, then removed, and nothing is saved', async () => {
    __state.replies['read-minutes-header'] = { details: {}, minutes: 'Typed text from the file' };
    await mount();
    const input = container.querySelector('[data-testid="secretary-file"]');
    const file = new File(['x'], 'minutes.pdf', { type: 'application/pdf' });
    await act(async () => { Simulate.change(input, { target: { files: [file], value: '' } }); });
    await flush();
    expect(__state.invoked[0].name).toBe('read-minutes-header');
    expect(__state.uploaded).toHaveLength(1);
    expect(__state.removed).toEqual(__state.uploaded);
    expect(container.querySelector('[data-testid="secretary-text"]').value).toBe('Typed text from the file');
    expect(__state.inserted).toHaveLength(0);
  });

  it('a job worded a little differently that is already on Tasks starts unticked and says so; a finished one is only noted', async () => {
    __state.tables.tasks = [
      { title: 'ACTION: Follow up on the deposit money for marae koha', due_date: null, status: 'open' },
      { title: 'Paint the wharekai', due_date: null, status: 'completed' },
    ];
    __state.reply = { job: 'tasks', skipped: 0, items: [
      { fields: { title: 'Follow up on the deposit money' }, notes: [], quote: 'a' },
      { fields: { title: 'Paint the wharekai' }, notes: [], quote: 'b' },
      { fields: { title: 'Book the van for the hui' }, notes: [], quote: 'c' },
    ] };
    await mount();
    await pasteAndRead('Follow up on the deposit money. Paint the wharekai. Book the van for the hui.');
    expect(container.textContent).toContain('Already on Tasks');
    expect(container.textContent).toContain('Done before');
    const boxes = [...container.querySelectorAll('[data-testid="secretary-row"] input[type="checkbox"]')];
    expect(boxes.map((b) => b.checked)).toEqual([false, true, true]);
  });

  it('Who is matched to a real person only when exactly one fits; otherwise the trustee picks', async () => {
    __state.tables.profiles = [
      { full_name: 'Karaitiana Maxwell', role: 'trustee', notes: 'Also known as: CM' },
      { full_name: 'Maude Maxwell', role: 'trustee', notes: null },
    ];
    __state.reply = { job: 'tasks', skipped: 0, items: [
      { fields: { title: 'Add dates to the chat', assigned_to: 'CM' }, notes: [], quote: 'a' },
      { fields: { title: 'Send the report', assigned_to: 'Maxwell' }, notes: [], quote: 'b' },
    ] };
    await mount();
    await pasteAndRead('CM to add dates to the chat. Maxwell to send the report.');
    const whos = [...container.querySelectorAll('select[aria-label="Who"]')].map((x) => x.value);
    expect(whos).toEqual(['Karaitiana Maxwell', 'Maxwell']);
    expect(container.textContent).toContain('is not clear');
  });

  it('there is no extra check or doubled-jobs button after tasks are added', async () => {
    const minutes = 'Hui – Minutes\nDate: Sunday 20 December 2026\nApologies: nil\nBait stations done\nResolution: That the report be accepted.';
    __state.reply = { job: 'tasks', skipped: 0, items: [{ fields: { title: 'Book the van' }, notes: [], quote: 'x' }] };
    await mount();
    await pasteAndRead(minutes);
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
    await flush();
    expect(container.querySelector('[data-testid="secretary-more-check"]')).toBeNull();
    expect(container.querySelector('[data-testid="secretary-more-doubles"]')).toBeNull();
  });

  it('typing "find doubled jobs" shows doubled jobs, uses no AI, and cancels only the one not kept', async () => {
    __state.tables.tasks = [
      { id: 'a', title: 'ACTION: Get more information on gate, signage and trail cam for river dumping', status: 'open', assigned_to: 'Maude', description: '', created_at: '2026-11-01' },
      { id: 'b', title: 'ACTION: Get more information on gate, signage and trail camera for river dumping site', status: 'in-progress', assigned_to: 'Maude', description: '', created_at: '2026-12-01' },
    ];
    __state.fresh = { a: { id: 'a', title: 'ACTION: Get more information on gate, signage and trail cam for river dumping', status: 'open', description: '' } };
    await mount();
    await pasteAndRead('find doubled jobs');
    expect(__state.invoked).toHaveLength(0);
    expect(container.querySelector('[data-testid="secretary-doubles"]')).not.toBeNull();
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-doubles-save"]')); });
    await flush();
    expect(__state.updated.some((u) => u.table === 'tasks' && u.id === 'a' && u.payload.status === 'cancelled')).toBe(true);
    expect(__state.updated.some((u) => u.id === 'b')).toBe(false);
    expect(container.querySelector('[data-testid="secretary-done"]').textContent).toContain('Cancelled 1 doubled job');
  });

  it('pasted minutes are sent as minutes so they are read as actions, not as a list of dates', async () => {
    __state.reply = { job: 'tasks', skipped: 0, items: [{ fields: { title: 'Book the van' }, notes: [], quote: 'x' }] };
    await mount();
    await pasteAndRead('Hui – Minutes\nDate: Sunday 20 December 2026\nApologies: nil\nNext meeting: Hapu hui - 23 Jan 2027');
    expect(__state.invoked[0].body.mode).toBe('minutes_tasks');
  });

  it('refuses a file type it cannot read', async () => {
    await mount();
    const input = container.querySelector('[data-testid="secretary-file"]');
    await act(async () => { Simulate.change(input, { target: { files: [new File(['x'], 'photo.jpg')], value: '' } }); });
    expect(container.textContent).toContain('Only PDF, Word (.docx) and text files');
    expect(__state.uploaded).toHaveLength(0);
  });

  it('after tasks are added from minutes it goes straight to saving the minutes, then offers the next meeting', async () => {
    const minutes = 'Hui – Minutes\nDate: Sunday 18 October 2026\nApologies: Kahu\nResolution: That the apologies be accepted.\n10. Next Meeting\nSunday 15 November 2026, 1:00 pm, Terere Marae';
    __state.reply = { job: 'tasks', skipped: 0, items: [{ fields: { title: 'Book the van' }, notes: [], quote: 'x' }] };
    await mount();
    await pasteAndRead(minutes);
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
    await flush();
    // the minutes step comes first; going back keeps the jobs message and offers the next meeting
    expect(container.querySelector('[data-testid="secretary-jobs-note"]')).not.toBeNull();
    const back = [...container.querySelectorAll('button')].find((b) => /back/i.test(b.textContent));
    await act(async () => { Simulate.click(back); });
    await flush();
    expect(container.querySelector('[data-testid="secretary-done"]').textContent).toContain('Added 1 task to Tasks.');
    expect(container.querySelector('[data-testid="secretary-more"]')).not.toBeNull();
    // next meeting: only that line is read, as a dates job
    __state.reply = { job: 'dates', skipped: 0, items: [{ date: '2099-11-15', title: null, meeting_type: null, date_note: null, quote: 'Sunday 15 November 2026' }] };
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-more-next"]')); });
    await flush();
    const last = __state.invoked[__state.invoked.length - 1];
    expect(last.name).toBe('secretary-read');
    expect(last.body.text).toBe('Sunday 15 November 2026, 1:00 pm, Terere Marae');
  });

  it('saves pasted minutes word for word, picks the hui by the date written, and adds no actions', async () => {
    const minutes = 'Hui – Minutes\nDate: Sunday 18 October 2026\nApologies: Kahu\nResolution: That the apologies be accepted.';
    __state.reply = { job: 'tasks', skipped: 0, items: [{ fields: { title: 'Book the van' }, notes: [], quote: 'x' }] };
    __state.replies['draft-minutes'] = { draft: { minutes: 'AI REWRITE', resolutions: [{ description: 'Apologies accepted' }], actions: [{ description: 'Do a thing', assigned_to: null, due_date: null }] } };
    __state.meetings = [];
    await mount();
    await pasteAndRead(minutes);
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
    await flush();
    // the minutes step follows straight after the jobs are added
    expect(container.querySelector('[data-testid="secretary-jobs-note"]').textContent).toContain('Added 1 task to Tasks.');
    expect(container.querySelector('[data-testid="secretary-minutes-date"]').value).toBe('2026-10-18');
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-minutes-draft"]')); });
    await flush();
    expect(container.querySelectorAll('[data-testid="secretary-minutes-act"]')).toHaveLength(0);
    await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-minutes-save"]')); });
    await flush();
    expect(__state.inserted.find((i) => i.table === 'meetings').rows).toMatchObject({ meeting_date: '2026-10-18' });
    expect(__state.updated.find((u) => u.table === 'meetings').payload).toEqual({ minutes });
    expect(__state.inserted.filter((i) => i.table === 'meeting_actions')).toHaveLength(0);
  });

  it('a typed request to draft an application picks the grant by its words, needs a goal, and saves nothing', async () => {
    __state.tables.grants = [{ id: 'g1', name: 'Lotteries Community Grant', funder: 'DIA', amount: 5000, category: 'Community', deadline: '2027-03-01', notes: 'roof' }, { id: 'g2', name: 'Pub Charity', funder: 'Pub Charity', amount: 100 }];
    __state.tables.goals = [{ id: 'go1', name: 'Fix the roof', description: 'Roof repair', status: 'active' }];
    __state.replies['generate-grant-draft'] = { draft: 'Dear funder.\nThis is an AI-generated first draft.' };
    await mount();
    await pasteAndRead('Draft the application for the Lotteries grant');
    expect(__state.invoked).toHaveLength(0); // no paperwork reader is called
    expect(container.querySelector('[data-testid="secretary-grant-pick"]').value).toBe('g1');
    const btn = () => container.querySelector('[data-testid="secretary-grant-draft-btn"]');
    expect(btn().disabled).toBe(true); // a goal must be chosen by the trustee
    const sel = container.querySelector('[data-testid="secretary-goal-pick"]');
    await act(async () => { sel.value = 'go1'; Simulate.change(sel, { target: sel }); });
    await act(async () => { Simulate.click(btn()); });
    await flush();
    const call = __state.invoked.find((i) => i.name === 'generate-grant-draft');
    expect(call.body.context).toContain('Name: Lotteries Community Grant');
    expect(call.body.context).toContain('Name: Fix the roof');
    expect(container.querySelector('[data-testid="secretary-grant-draft"]').textContent).toContain('Dear funder.');
    expect(__state.inserted).toHaveLength(0);
  });

  it('the instructions can be hidden and shown again, and the privacy line stays', async () => {
    await mount();
    const btn = container.querySelector('[data-testid="secretary-howto-toggle"]');
    expect(container.querySelector('[data-testid="secretary-can"]')).not.toBeNull();
    await act(async () => { btn.click(); });
    expect(container.querySelector('[data-testid="secretary-can"]')).toBeNull();
    expect(container.textContent).toContain('sent to Anthropic');
    await act(async () => { btn.click(); });
    expect(container.querySelector('[data-testid="secretary-can"]')).not.toBeNull();
  });

  it('says what it can, cannot and never does, using its list of jobs', async () => {
    await mount();
    const t = container.querySelector('[data-testid="secretary-can"]').textContent;
    expect(t).toContain('It can:');
    expect(t).toContain('add a list of meeting dates to the Calendar');
    expect(t).toContain('add jobs to Tasks');
    expect(t).toContain("It can't yet:");
    expect(t).toContain('close or change a job already on Tasks');
    expect(t).toContain('It never: deletes anything, sends anything, or changes anything you did not tick.');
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

  describe('closing or changing a job', () => {
    const reply = (extra = {}) => ({ job: 'task_changes', skipped: 0, unmatched: [], items: [
      { task_id: 't1', title: 'Fix the van brakes', current: { status: 'open', assigned_to: 'Hemi', due_date: '2099-01-10', priority: 'Medium' }, linked: false, changes: { done: true }, notes: [], quote: 'van brakes job is done' },
    ], ...extra });
    const plain = { id: 't1', title: 'Fix the van brakes', description: null, status: 'open', assigned_to: 'Hemi', due_date: '2099-01-10', priority: 'Medium' };

    it('shows the job it found beside your words and saves nothing until the button is pressed', async () => {
      __state.reply = reply();
      await mount();
      await pasteAndRead('van brakes job is done');
      expect(container.textContent).toContain('Fix the van brakes');
      expect(container.querySelector('[data-testid="secretary-change"]').textContent).toContain('Mark as done');
      expect(container.querySelector('[data-testid="secretary-quote"]').textContent).toContain('van brakes job is done');
      expect(__state.updated).toHaveLength(0);
      expect(container.querySelector('[data-testid="secretary-add"]').textContent).toBe('Change 1 on Tasks');
    });

    it('closes the job the same way the Tasks screen does, and records it', async () => {
      __state.reply = reply();
      __state.fresh.t1 = plain;
      await mount();
      await pasteAndRead('van brakes job is done');
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(__state.updated).toHaveLength(1);
      expect(__state.updated[0].table).toBe('tasks');
      expect(__state.updated[0].id).toBe('t1');
      expect(__state.updated[0].payload.status).toBe('completed');
      expect(typeof __state.updated[0].payload.completed_at).toBe('string');
      expect(Object.keys(__state.updated[0].payload).sort()).toEqual(['completed_at', 'status']);
      expect(onTaskCompleted).toHaveBeenCalledTimes(1);
      expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update', resourceType: 'task', resourceId: 't1' }));
      expect(container.querySelector('[data-testid="secretary-done"]').textContent).toContain('Changed 1 job on Tasks.');
    });

    it('changes only what was said', async () => {
      __state.reply = reply({ items: [{ task_id: 't1', title: 'Fix the van brakes', current: { status: 'open' }, linked: false, changes: { due_date: '2099-03-05' }, notes: [], quote: 'move van brakes to 5 March 2099' }] });
      __state.fresh.t1 = plain;
      await mount();
      await pasteAndRead('move van brakes to 5 March 2099');
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(__state.updated[0].payload).toEqual({ due_date: '2099-03-05' });
      expect(onTaskCompleted).not.toHaveBeenCalled();
    });

    it('leaves out a job that was unticked', async () => {
      __state.reply = reply();
      __state.fresh.t1 = plain;
      await mount();
      await pasteAndRead('van brakes job is done');
      const box = container.querySelector('[data-testid="secretary-row"] input[type="checkbox"]');
      await act(async () => { Simulate.change(box, { target: { checked: false } }); });
      expect(container.querySelector('[data-testid="secretary-add"]').disabled).toBe(true);
      expect(__state.updated).toHaveLength(0);
    });

    it('a job made by another part of the app cannot be ticked when the change is not closing it', async () => {
      __state.reply = reply({ items: [{ task_id: 't5', title: 'OVERDUE: Fire safety check', current: { status: 'open' }, linked: true, changes: { due_date: '2099-03-05' }, notes: [], quote: 'fire safety due 5 March 2099' }] });
      await mount();
      await pasteAndRead('fire safety due 5 March 2099');
      const box = container.querySelector('[data-testid="secretary-row"] input[type="checkbox"]');
      expect(box.disabled).toBe(true);
      expect(box.checked).toBe(false);
      expect(container.textContent).toContain('Change its date or person where it comes from');
      expect(container.querySelector('[data-testid="secretary-add"]').disabled).toBe(true);
    });

    it('a job that was closed since it was read is left alone', async () => {
      __state.reply = reply();
      __state.fresh.t1 = { ...plain, status: 'completed' };
      await mount();
      await pasteAndRead('van brakes job is done');
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(__state.updated).toHaveLength(0);
      expect(onTaskCompleted).not.toHaveBeenCalled();
      expect(container.textContent).toContain('Nothing was changed');
    });

    it('says plainly when it could not find one clear job', async () => {
      __state.reply = reply({ items: [], unmatched: [{ quote: 'paint is done', why: 'several' }, { quote: 'roof is done', why: 'none' }] });
      await mount();
      await pasteAndRead('paint is done\nroof is done');
      const u = container.querySelectorAll('[data-testid="secretary-unmatched"]');
      expect(u).toHaveLength(2);
      expect(u[0].textContent).toContain('More than one job fits');
      expect(u[1].textContent).toContain('I could not find that job');
      expect(container.querySelector('[data-testid="secretary-add"]')).toBeNull();
    });

    it('a job made from minutes can be closed, and the minutes hook runs', async () => {
      __state.reply = reply({ items: [{ task_id: 't7', title: 'ACTION: repair this tap', current: { status: 'open' }, linked: false, changes: { done: true }, notes: [], quote: 'the tap repair is done' }] });
      __state.fresh.t7 = { id: 't7', title: 'ACTION: repair this tap', description: '[source_id:abc]', status: 'open' };
      await mount();
      await pasteAndRead('the tap repair is done');
      const box = container.querySelector('[data-testid="secretary-row"] input[type="checkbox"]');
      expect(box.disabled).toBe(false);
      expect(box.checked).toBe(true);
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(__state.updated[0].payload.status).toBe('completed');
      expect(onTaskCompleted).toHaveBeenCalledWith(expect.objectContaining({ id: 't7', status: 'completed' }));
    });

    it('closing a compliance job runs the same hook and offers to add proof, like the Tasks screen', async () => {
      __state.reply = reply({ items: [{ task_id: 't5', title: 'OVERDUE: Fire safety check', current: { status: 'open' }, linked: false, changes: { done: true }, notes: [], quote: 'fire safety is done' }] });
      __state.fresh.t5 = { id: 't5', title: 'OVERDUE: Fire safety check', description: '[source_type:compliance] [source_id:ci-1]', status: 'open' };
      await mount();
      await pasteAndRead('fire safety is done');
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(onTaskCompleted).toHaveBeenCalledWith(expect.objectContaining({ id: 't5' }));
      expect(container.querySelector('[data-testid="proof"]').textContent).toBe('Fire safety check');
    });

    it('changing a minutes job changes the minutes action first, so they match', async () => {
      __state.reply = reply({ items: [{ task_id: 't7', title: 'ACTION: repair this tap', current: { status: 'open' }, linked: false, changes: { due_date: '2099-03-05', assigned_to: 'Hana' }, notes: [], quote: 'tap repair to Hana by 5 March 2099' }] });
      __state.fresh.t7 = { id: 't7', title: 'ACTION: repair this tap', description: 'Meeting action assigned. Due: 2026-08-28. [source_id:act-9]', status: 'open' };
      await mount();
      await pasteAndRead('tap repair to Hana by 5 March 2099');
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(__state.updated[0]).toEqual({ table: 'meeting_actions', id: 'act-9', payload: { due_date: '2099-03-05', assigned_to: 'Hana' } });
      expect(__state.updated[1].table).toBe('tasks');
      expect(__state.updated[1].payload).toEqual({ due_date: '2099-03-05', assigned_to: 'Hana', description: 'Meeting action assigned. Due: 2099-03-05. [source_id:act-9]' });
      expect(onTaskCompleted).not.toHaveBeenCalled();
    });

    it('priority on a system job changes only the job', async () => {
      __state.reply = reply({ items: [{ task_id: 't5', title: 'OVERDUE: Fire safety check', current: { status: 'open' }, linked: false, changes: { priority: 'Low' }, notes: [], quote: 'fire safety low' }] });
      __state.fresh.t5 = { id: 't5', title: 'OVERDUE: Fire safety check', description: '[source_type:compliance] [source_id:ci-1]', status: 'open' };
      await mount();
      await pasteAndRead('fire safety low');
      await act(async () => { Simulate.click(container.querySelector('[data-testid="secretary-add"]')); });
      await flush();
      expect(__state.updated).toHaveLength(1);
      expect(__state.updated[0]).toEqual({ table: 'tasks', id: 't5', payload: { priority: 'Low' } });
    });
  });
});
