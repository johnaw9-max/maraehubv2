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

const { GrantChecklist, FundingLinks, CHECKLIST_ROWS, readTick, quoteTooOld, deadlineDays, helpAgeDays } = require('./GrantChecklist');

let container; let root;
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); mockUpdates.length = 0; mockError = null; });
afterEach(() => { act(() => root.unmount()); container.remove(); });

const TODAY = '2026-12-10';
const boxes = () => container.querySelectorAll('input[type=checkbox]');
const render = (grant, extra = {}) => act(() => root.render(<GrantChecklist grant={grant} today={TODAY} {...extra} />));
const allTicked = () => Object.fromEntries(CHECKLIST_ROWS.map(r => [r.id, { on: true, at: '2026-12-08' }]));

test('shows every row with a count of what is ready, and reads older plain ticks', () => {
  render({ id: 'g1', checklist: { bank: true } });
  expect(boxes().length).toBe(CHECKLIST_ROWS.length);
  expect(container.textContent).toContain(`1 of ${CHECKLIST_ROWS.length} ready`);
  expect(container.textContent).toContain('Always check the funder’s own page');
  expect(container.textContent).toContain('does not mean you are eligible or will be funded');
});

test('ticking a row saves who-when detail to the grant and calls onSaved', async () => {
  const onSaved = jest.fn();
  render({ id: 'g1', checklist: {} }, { onSaved });
  await act(async () => { boxes()[0].click(); });
  const saved = { entity: { on: true, at: TODAY, note: '', quoteDate: '' } };
  expect(mockUpdates).toEqual([{ table: 'grants', payload: { checklist: saved }, id: 'g1' }]);
  expect(onSaved).toHaveBeenCalledWith('g1', saved);
  expect(container.textContent).toContain(`1 of ${CHECKLIST_ROWS.length} ready`);
  expect(container.textContent).toContain('ticked 10 Dec 2026');
});

test('a failed save puts the tick back and says so', async () => {
  mockError = { message: 'nope' };
  render({ id: 'g1', checklist: {} });
  await act(async () => { boxes()[0].click(); });
  expect(boxes()[0].checked).toBe(false);
  expect(container.textContent).toContain('Could not save that change');
});

test('the where-is-it-kept box appears only on a ticked row and warns about account numbers', () => {
  render({ id: 'g1', checklist: { entity: { on: true, at: TODAY } } });
  const inputs = container.querySelectorAll('input.form-input[maxlength]');
  expect(inputs.length).toBe(1);
  expect(inputs[0].placeholder).toContain('never type account numbers or passwords');
});

test('when every row is ticked it says that is not eligibility', () => {
  render({ id: 'g1', checklist: allTicked() });
  expect(container.textContent).toContain('Every row is ticked');
  expect(container.textContent).toContain('It does not mean you are eligible or will be funded');
});

test('warns when the deadline is within 30 days and rows are not ticked, but not for a submitted grant', () => {
  render({ id: 'g1', checklist: {}, deadline: '2026-12-20', status: 'in-progress' });
  expect(container.textContent).toContain('The deadline is in 10 days');
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {}, deadline: '2026-12-20', status: 'submitted' }} today={TODAY} />));
  expect(container.textContent).not.toContain('The deadline is in');
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {}, deadline: '2027-03-20', status: 'in-progress' }} today={TODAY} />));
  expect(container.textContent).not.toContain('The deadline is in');
});

test('the funder help line names its source, date and that other funders differ', () => {
  render({ id: 'g1', checklist: {} });
  const btn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'What the Lottery fund says');
  act(() => { btn.click(); });
  expect(container.textContent).toContain('page read 7 Dec 2026');
  expect(container.textContent).toContain('Other funders ask for different things');
  expect(container.querySelector('a[href="https://www.communitymatters.govt.nz/lottery-fund/lottery-facilities"]')).not.toBeNull();
  expect(container.textContent).not.toContain('read more than 90 days ago');
});

test('the help line warns once it is more than 90 days old', () => {
  render({ id: 'g1', checklist: {} }, { today: '2027-03-20' });
  const btn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'What the Lottery fund says');
  act(() => { btn.click(); });
  expect(container.textContent).toContain('read more than 90 days ago');
});

test('quote date: flags a quote that will be over 4 months old by the grant deadline', () => {
  render({ id: 'g1', checklist: { quotes: { on: true, at: '2026-12-01', quoteDate: '2026-08-01' } }, deadline: '2026-12-20', status: 'in-progress' });
  expect(container.textContent).toContain('more than 4 months old on 20 Dec 2026');
});

test('quote date: a recent quote is within 4 months', () => {
  render({ id: 'g1', checklist: { quotes: { on: true, at: '2026-12-01', quoteDate: '2026-11-01' } }, deadline: '2026-12-20', status: 'in-progress' });
  expect(container.textContent).toContain('within 4 months on 20 Dec 2026');
});

test('helper maths', () => {
  expect(readTick({ a: true }, 'a').on).toBe(true);
  expect(readTick({}, 'a').on).toBe(false);
  expect(quoteTooOld('2026-08-10', '2026-12-10')).toBe(false);
  expect(quoteTooOld('2026-08-09', '2026-12-10')).toBe(true);
  expect(quoteTooOld('', '2026-12-10')).toBe(false);
  expect(deadlineDays('2026-12-20', '2026-12-10')).toBe(10);
  expect(deadlineDays(null, '2026-12-10')).toBe(null);
  expect(helpAgeDays('2026-12-10')).toBe(3);
});

test('funding links point at the official pages', () => {
  act(() => root.render(<FundingLinks />));
  const hrefs = Array.from(container.querySelectorAll('a')).map(a => a.getAttribute('href'));
  expect(hrefs).toEqual([
    'https://www.communitymatters.govt.nz/lottery-fund/lottery-facilities',
    'https://www.tupu.nz/en/kokiri/search-for-funding-opportunities/',
    'https://www.communitymatters.govt.nz/important-dia-funding-dates',
    'https://generosity.org.nz/',
  ]);
  expect(container.textContent).toContain('some public libraries give members free access');
  expect(container.textContent).not.toContain('many public libraries');
});

test('shows what the marae already holds without ticking the row', () => {
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {} }} today="2026-12-07" held={{ entity: '2 Governance documents. Check they are current.' }} />));
  expect(container.textContent).toContain('In MaraeHub: 2 Governance documents. Check they are current.');
  expect(container.textContent).toContain('0 of 13 ready');
});

test('says Saved after a tick saves, and does not when the save fails', async () => {
  act(() => root.render(<GrantChecklist grant={{ id: 'g1', checklist: {} }} today="2026-12-07" held={{}} />));
  expect(container.textContent).toContain('Each tick saves by itself');
  expect(container.textContent).not.toContain('Saved ✓');
  await act(async () => { container.querySelector('input[type=checkbox]').click(); });
  expect(container.textContent).toContain('Saved ✓');
  mockError = { message: 'nope' };
  await act(async () => { container.querySelectorAll('input[type=checkbox]')[1].click(); });
  expect(container.textContent).toContain('Could not save that change');
  expect(container.textContent).not.toContain('Saved ✓');
});

test('Find funding says marae now apply through Lottery and cites the DIA email', () => {
  act(() => root.render(<FundingLinks />));
  const t = container.querySelector('[data-testid="marae-pathway"]').textContent;
  expect(t).toContain('Marae building projects now apply through Lottery Funding for Community Facilities');
  expect(t).toContain('no separate marae pathway');
  expect(t).toContain('7 Dec 2026');
});
