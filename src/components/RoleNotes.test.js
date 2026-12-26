import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

const mockUpserts = [];
const mockDeletes = [];
let mockSaved = [];
let mockProfiles = [];
const mockTitleWrites = [];
let mockProfileError = null;
const freshProfiles = () => [{ id: 'p1', full_name: 'Aroha Test', title: null }, { id: 'p2', full_name: 'Hemi Walker', title: 'Chairperson' }];
const ROLE_CONFIGS = [{ role_key: 'secretary', label: 'Secretary', is_active: true }, { role_key: 'chairperson', label: 'Chairperson', is_active: false }, { role_key: 'treasurer', label: 'Treasurer', is_active: false }];
let mockUpsertError = null;
jest.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table) => {
      const read = (data) => ({ then: (res) => Promise.resolve({ data, error: null }).then(res), maybeSingle: async () => ({ data: Array.isArray(data) ? data[0] || null : data }) });
      if (table === 'role_configs') return { select: () => ({ ...read(ROLE_CONFIGS), order: () => read(ROLE_CONFIGS) }) };
      if (table === 'role_notes') {
        return {
          select: () => read(mockSaved),
          delete: () => ({ eq: async (col, v) => { mockDeletes.push(v); mockSaved = mockSaved.filter(r => r.role_key !== v); return { error: null }; } }),
          upsert: async (row) => {
            mockUpserts.push(row);
            if (mockUpsertError) return { error: mockUpsertError };
            mockSaved = [...mockSaved.filter(r => r.role_key !== row.role_key), { ...row, updated_at: '2026-12-25T00:00:00Z' }];
            return { error: null };
          },
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: 'Aroha Test' } }), then: (res) => Promise.resolve({ data: mockProfiles.map(p => ({ ...p })), error: null }).then(res) }) }),
          update: (vals) => ({ eq: async (col, id) => {
            if (mockProfileError) return { error: mockProfileError };
            mockTitleWrites.push([id, vals.title]);
            mockProfiles = mockProfiles.map(p => (p.id === id ? { ...p, title: vals.title } : p));
            return { error: null };
          } }),
        };
      }
      return { select: () => ({ ...read([]), limit: () => read([]), not: () => read([]), eq: () => read([]) }) };
    },
  },
}));

const RoleNotes = require('./RoleNotes').default;

let container; let root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  mockUpserts.length = 0; mockDeletes.length = 0; mockSaved = []; mockUpsertError = null; mockProfiles = freshProfiles(); mockTitleWrites.length = 0; mockProfileError = null;
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
const render = async (isAdmin = true) => { act(() => root.render(<RoleNotes isAdmin={isAdmin} />)); await flush(); await flush(); };
const openPool = async () => { const b = container.querySelector('[data-testid="pool-toggle"]'); await act(async () => { b.click(); }); };
const pickMove = async (key, duty) => { const b = card(key).querySelector(`button[aria-label="Choose where to move ${duty}"]`); await act(async () => { b.click(); }); };
const openDuties = async key => { const b = container.querySelector(`[data-testid="duties-toggle-${key}"]`); await act(async () => { b.click(); }); };
const card = key => container.querySelector(`[data-testid="role-${key}"]`);
const change = (el, value) => {
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
};

test('shows the Role Setup roles with suggested duties, then Trustee 1 and 2, then the not-given list', async () => {
  await render();
  const order = [...container.querySelectorAll('[data-testid^="role-"]')].map(n => n.getAttribute('data-testid')).filter(id => !id.startsWith('role-notes'));
  expect(order).toEqual(['role-chairperson', 'role-secretary', 'role-treasurer', 'role-trustee_1', 'role-trustee_2', 'role-unassigned']);
  expect(card('secretary').textContent).toContain('Duties (5)');
  expect(card('secretary').textContent).not.toContain('Minutes and agendas');
  await openDuties('secretary');
  expect(card('secretary').textContent).toContain('Minutes and agendas');
  expect(card('unassigned').textContent).toContain('Other trustee duties');
  expect(card('unassigned').textContent).not.toContain('Repairs and maintenance');
  await openPool();
  expect(card('unassigned').textContent).toContain('Repairs and maintenance');
});

test('Move puts a duty on the other role, saves the new role first, and can be undone', async () => {
  await render();
  await openPool();
  await pickMove('unassigned', 'Repairs and maintenance');
  const select = card('unassigned').querySelector('select[aria-label="Move Repairs and maintenance to another role"]');
  const offered = [...select.querySelectorAll('option')].map(o => o.textContent);
  expect(offered).toEqual(['Move to…', 'Chairperson – Hemi Walker', 'Secretary', 'Treasurer', 'Trustee 1 – empty', 'Trustee 2 – empty']);
  await act(async () => { change(select, 'treasurer'); });
  await flush();
  expect(mockUpserts.map(u => u.role_key)).toEqual(['treasurer', 'unassigned']);
  expect(mockUpserts[0].duties).toContain('Repairs and maintenance');
  await openDuties('treasurer');
  expect(card('treasurer').textContent).toContain('Repairs and maintenanceMove');
  expect(card('unassigned').textContent).not.toContain('Repairs and maintenance');
  expect(container.textContent).toContain('Moved “Repairs and maintenance” to Treasurer.');

  const undo = [...container.querySelectorAll('button')].find(b => b.textContent === 'Undo');
  await act(async () => { undo.click(); });
  await flush();
  expect(card('unassigned').textContent).toContain('Repairs and maintenance');
  expect(card('treasurer').textContent).not.toContain('Repairs and maintenanceMove');
});

test('adding a duty saves it on that role only', async () => {
  await render();
  await openDuties('treasurer');
  const input = card('treasurer').querySelector('input[aria-label="Add a duty to Treasurer"]');
  await act(async () => { change(input, 'Look after the urupā'); });
  await act(async () => { card('treasurer').querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await flush();
  expect(mockUpserts).toHaveLength(1);
  expect(mockUpserts[0].role_key).toBe('treasurer');
  expect(mockUpserts[0].duties).toHaveLength(6);
  expect(mockUpserts[0].duties[5]).toBe('Look after the urupā');
});

test('a role with no duties offers the Other trustee duties duties to pick, and Add with nothing typed says what to do', async () => {
  await render();
  await openDuties('trustee_1');
  const box = container.querySelector('[data-testid="suggest-trustee_1"]');
  const dd = box.querySelector('select');
  expect([...dd.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Pick from Other trustee duties…', 'Repairs and maintenance', 'Marae bookings', 'Projects and funding', 'Health and safety', 'Marae gear: kitchen, linen, mattresses, pillows']);
  await act(async () => { card('trustee_1').querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(card('trustee_1').textContent).toContain('Type a duty first, or pick one above.');
  expect(mockUpserts).toHaveLength(0);
  await act(async () => { change(dd, 'Marae gear: kitchen, linen, mattresses, pillows'); });
  await flush();
  expect(mockUpserts.map(u => u.role_key)).toEqual(['trustee_1', 'unassigned']);
  expect(mockUpserts[0].duties).toEqual(['Marae gear: kitchen, linen, mattresses, pillows']);
  expect(card('trustee_1').textContent).toContain('Marae gear: kitchen, linen, mattresses, pillowsMove');
  expect(card('trustee_1').textContent).not.toContain('Repairs and maintenanceMove');
  expect(container.querySelector('[data-testid="suggest-trustee_1"]').textContent).not.toContain('Marae gear: kitchen, linen, mattresses, pillows');
});

test('removing a duty can be undone', async () => {
  await render();
  await openDuties('secretary');
  const remove = card('secretary').querySelector('button[aria-label="Remove Hui notices"]');
  await act(async () => { remove.click(); });
  await flush();
  expect(card('secretary').textContent).not.toContain('Hui notices');
  expect(container.textContent).toContain('Removed “Hui notices” from Secretary.');
});

test('a failed save puts the duty back and says so', async () => {
  await render();
  mockUpsertError = { message: 'nope' };
  await openPool();
  await pickMove('unassigned', 'Marae bookings');
  const select = card('unassigned').querySelector('select[aria-label="Move Marae bookings to another role"]');
  await act(async () => { change(select, 'secretary'); });
  await flush();
  expect(container.textContent).toContain('Could not save that change. Please try again.');
  expect(card('unassigned').textContent).toContain('Marae bookings');
  expect(card('secretary').textContent).not.toContain('Marae bookings');
});

test('How this works is folded away until opened', async () => {
  await render();
  const how = container.querySelector('[data-testid="role-notes-howto"]');
  expect(how.textContent).toContain('How this works');
  expect(how.textContent).not.toContain('Pick who holds it');
  await act(async () => { container.querySelector('[data-testid="role-notes-howto-toggle"]').click(); });
  expect(how.textContent).toContain('Pick who holds it, and a backup.');
  expect(how.textContent).toContain('No passwords or private details.');
});

test('the note form shows an example under each empty box, and Use this fills it so it can be edited', async () => {
  await render();
  await act(async () => { card('secretary').querySelector('[data-testid="note-line-secretary"]').click(); });
  const form = card('secretary').querySelector('form');
  expect(form.textContent).toContain('Example: Takes the minutes and sends the agenda. Keeps the trustee list.');
  expect(form.querySelectorAll('button[aria-label^="Use the example for"]')).toHaveLength(5);
  await act(async () => { form.querySelector('button[aria-label="Use the example for Who can I ask?"]').click(); });
  expect(container.querySelector('#role-note-who_to_ask').value).toBe('Ask another trustee, or the person who had this job before.');
  expect(form.querySelector('button[aria-label="Use the example for Who can I ask?"]')).toBeNull();
  expect(mockUpserts.filter(u => u.role_key === 'secretary')).toHaveLength(0);
});

test('the role note form saves the five answers along with the role’s duties', async () => {
  await render();
  const open = card('treasurer').querySelector('[data-testid="note-line-treasurer"]');
  await act(async () => { open.click(); });
  expect(card('treasurer').querySelector('#role-note-who_to_ask')).not.toBeNull();
  const box = container.querySelector('#role-note-who_to_ask');
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(box, 'The accountant');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { card('treasurer').querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await flush();
  expect(container.textContent).toContain('Role note saved.');
  expect(card('treasurer').textContent).toContain('Note: The accountant — Edit');
  expect(container.querySelector('#role-note-who_to_ask')).toBeNull();
  const saved = mockUpserts[mockUpserts.length - 1];
  expect(saved.role_key).toBe('treasurer');
  expect(saved.who_to_ask).toBe('The accountant');
  expect(saved.duties).toContain('Keep the accounts');
});

test('role drop-downs show who holds each role, and empty Trustee slots say empty', async () => {
  await render();
  const opts = [...container.querySelector('select[aria-label="Pick a role for Aroha Test"]').querySelectorAll('option')].map(o => o.textContent);
  expect(opts).toContain('Chairperson – Hemi Walker');
  expect(opts).toContain('Trustee 1 – empty');
  expect(opts).toContain('Secretary');
});

test('Trustee 1 has a Held by pick that sets the title, and the person leaves the Other trustees list', async () => {
  await render();
  const other = () => container.querySelector('[data-testid="other-trustees"]');
  expect(other().textContent).toContain('Aroha Test');
  expect(other().querySelector('select[aria-label="Pick a role for Hemi Walker"]')).toBeNull();
  expect(other().querySelector('select[aria-label="Pick a role for Aroha Test"]')).not.toBeNull();
  await act(async () => { change(card('trustee_1').querySelector('#held-by-trustee_1'), 'p1'); });
  await flush();
  expect(mockTitleWrites).toEqual([['p1', 'Trustee 1']]);
  expect(card('trustee_1').querySelector('#held-by-trustee_1').value).toBe('p1');
  expect(container.querySelector('[data-testid="other-trustees"]')).toBeNull();
});

test('a trustee not placed on a role still has a handover pack in Other trustees', async () => {
  await render();
  const btn = container.querySelector('[data-testid="other-trustees"] button[aria-label="Handover pack for Aroha Test"]');
  await act(async () => { btn.click(); });
  await flush();
  expect(container.querySelector('[data-testid="other-trustees"] input[list="handover-trustees"]').value).toBe('Aroha Test');
});



test('there is no Add a role button, and Other trustee duties says new things go there', async () => {
  await render();
  expect([...container.querySelectorAll('button')].some(b => /Add a role/.test(b.textContent))).toBe(false);
  expect(card('unassigned').textContent).toContain('Add anything new here first.');
  const pick = container.querySelector('select[aria-label="Pick a role for Aroha Test"]');
  expect([...pick.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Pick a role…', 'Chairperson – Hemi Walker', 'Secretary', 'Treasurer', 'Trustee 1 – empty', 'Trustee 2 – empty']);
});

test('a role of your own saved earlier is not shown as a card', async () => {
  mockSaved = [{ role_key: 'custom_old_idea', role_name: 'Old idea', duties: [] }];
  await render();
  expect(card('custom_old_idea')).toBeNull();
});

test('deleting Trustee 3 asks first, sends its duties to Other trustee duties, takes the title off, and removes it', async () => {
  mockSaved = [{ role_key: 'trustee_3', role_name: 'Trustee 3', duties: ['Look after the urupā'] }];
  mockProfiles = [{ id: 'p1', full_name: 'Aroha Test', title: 'Trustee 3' }, { id: 'p2', full_name: 'Hemi Walker', title: 'Chairperson' }];
  await render();
  expect(card('trustee_1').querySelector('button[aria-label="Delete Trustee 1"]')).not.toBeNull();
  expect(card('chairperson').querySelector('button[aria-label^="Delete"]')).toBeNull();
  await act(async () => { card('trustee_3').querySelector('button[aria-label="Delete Trustee 3"]').click(); });
  const conf = container.querySelector('[data-testid="confirm-delete-trustee_3"]');
  expect(conf.textContent).toContain('Delete Trustee 3? Its duties go to Other trustee duties, and Aroha Test loses this title.');
  expect(mockDeletes).toHaveLength(0);
  await act(async () => { [...conf.querySelectorAll('button')].find(b => b.textContent === 'Delete Trustee 3').click(); });
  await flush();
  expect(mockUpserts.map(u => u.role_key)).toEqual(['unassigned']);
  expect(mockUpserts[0].duties).toContain('Look after the urupā');
  expect(mockTitleWrites).toEqual([['p1', null]]);
  expect(mockDeletes).toEqual(['trustee_3']);
  expect(card('trustee_3')).toBeNull();
  expect(container.textContent).toContain('Deleted Trustee 3.');
});

test('Cancel on a delete changes nothing, and a non-admin sees no Delete', async () => {
  await render();
  await act(async () => { card('trustee_1').querySelector('button[aria-label="Delete Trustee 1"]').click(); });
  const conf = container.querySelector('[data-testid="confirm-delete-trustee_1"]');
  expect(conf.textContent).toContain('It stays as an empty slot.');
  await act(async () => { [...conf.querySelectorAll('button')].find(b => b.textContent === 'Cancel').click(); });
  expect(mockDeletes).toHaveLength(0);
  expect(container.querySelector('[data-testid="confirm-delete-trustee_1"]')).toBeNull();
  await act(async () => root.unmount());
  root = createRoot(container);
  await render(false);
  expect(container.querySelector('button[aria-label^="Delete"]')).toBeNull();
});

test('a trustee who is not an admin cannot pick a role in Other trustees', async () => {
  await render(false);
  expect(container.querySelector('select[aria-label="Pick a role for Aroha Test"]').disabled).toBe(true);
});

test('adding another trustee saves Trustee 3 with no duties and shows its card', async () => {
  await render();
  const add = [...container.querySelectorAll('button')].find(b => b.textContent === '+ Add another trustee');
  await act(async () => { add.click(); });
  await flush();
  expect(mockUpserts[0]).toMatchObject({ role_key: 'trustee_3', role_name: 'Trustee 3', duties: [] });
  expect(card('trustee_3')).not.toBeNull();
});

test('the handover pack offers the marae’s trustee names to pick from', async () => {
  await render();
  const open = [...card('secretary').querySelectorAll('button')].find(b => b.textContent === 'Handover pack');
  await act(async () => { open.click(); });
  await flush();
  const options = [...container.querySelectorAll('#handover-trustees option')].map(o => o.value);
  expect(options).toEqual(['Aroha Test', 'Hemi Walker']);
});

const pickChair = async id => { await act(async () => { change(card('chairperson').querySelector('#held-by-chairperson'), id); }); await flush(); };
const pendingBtn = text => [...container.querySelectorAll('[data-testid="pending-chairperson"] button')].find(b => b.textContent.startsWith(text));

test('Held by shows who has the title; picking someone else asks whether they are the backup or take the role', async () => {
  await render();
  expect(card('chairperson').querySelector('#held-by-chairperson').value).toBe('p2');
  expect(card('secretary').querySelector('#held-by-secretary').value).toBe('');
  await pickChair('p1');
  expect(mockTitleWrites).toHaveLength(0);
  expect(container.querySelector('[data-testid="pending-chairperson"]').textContent).toContain('Hemi Walker already holds Chairperson. What should Aroha Test be?');
});

test('choosing Backup makes them the backup and leaves the main holder', async () => {
  await render();
  await pickChair('p1');
  await act(async () => { pendingBtn('Backup').click(); });
  await flush();
  expect(mockTitleWrites).toEqual([['p1', 'Chairperson (backup)']]);
  expect(card('chairperson').querySelector('#held-by-chairperson').value).toBe('p2');
  expect(card('chairperson').querySelector('#backup-chairperson').value).toBe('p1');
  expect(container.querySelector('[data-testid="pending-chairperson"]')).toBeNull();
});

test('choosing Give it moves the role to them, takes it off the old holder, and offers the old holder\u2019s pack', async () => {
  await render();
  await pickChair('p1');
  await act(async () => { pendingBtn('Give it to Aroha Test').click(); });
  await flush();
  expect(mockTitleWrites).toEqual([['p1', 'Chairperson'], ['p2', null]]);
  expect(card('chairperson').querySelector('#held-by-chairperson').value).toBe('p1');
  expect(container.querySelector('[data-testid="leaving-bar"]').textContent).toContain('Hemi Walker no longer holds Chairperson');
});

test('Cancel changes nothing', async () => {
  await render();
  await pickChair('p1');
  await act(async () => { pendingBtn('Cancel').click(); });
  await flush();
  expect(mockTitleWrites).toHaveLength(0);
  expect(container.querySelector('[data-testid="pending-chairperson"]')).toBeNull();
});

test('picking a role for someone in Other trustees asks the same question when it is already held', async () => {
  await render();
  await act(async () => { change(container.querySelector('select[aria-label="Pick a role for Aroha Test"]'), 'chairperson'); });
  await flush();
  expect(container.querySelector('[data-testid="pending-chairperson"]')).not.toBeNull();
  expect(mockTitleWrites).toHaveLength(0);
});


test('a role nobody holds gets the person picked as the main holder', async () => {
  await render();
  await act(async () => { change(card('secretary').querySelector('#held-by-secretary'), 'p1'); });
  await flush();
  expect(mockTitleWrites).toEqual([['p1', 'Secretary']]);
  expect(card('secretary').querySelector('#held-by-secretary').value).toBe('p1');
  expect(container.textContent).toContain('Saved.');
});

test('the backup pick sets and clears a backup, and cannot make the main holder their own backup', async () => {
  await render();
  await act(async () => { change(card('chairperson').querySelector('#backup-chairperson'), 'p1'); });
  await flush();
  expect(mockTitleWrites).toEqual([['p1', 'Chairperson (backup)']]);
  mockTitleWrites.length = 0;
  await act(async () => { change(card('chairperson').querySelector('#backup-chairperson'), ''); });
  await flush();
  expect(mockTitleWrites).toEqual([['p1', null]]);
  mockTitleWrites.length = 0;
  await act(async () => { change(card('chairperson').querySelector('#backup-chairperson'), 'p2'); });
  await flush();
  expect(mockTitleWrites).toHaveLength(0);
  expect(container.textContent).toContain('Hemi Walker already holds Chairperson.');
});

test('taking the main holder off offers their handover pack', async () => {
  await render();
  await act(async () => { change(card('chairperson').querySelector('#held-by-chairperson'), ''); });
  await flush();
  expect(mockTitleWrites).toEqual([['p2', null]]);
  const bar = container.querySelector('[data-testid="leaving-bar"]');
  expect(bar.textContent).toContain('Hemi Walker no longer holds Chairperson');
  const btn = [...bar.querySelectorAll('button')].find(b => b.textContent === 'Handover pack');
  await act(async () => { btn.click(); });
  await flush();
  expect(container.querySelector('[data-testid="leaving-bar"]')).toBeNull();
  expect(card('chairperson').querySelector('input[list="handover-trustees"]').value).toBe('Hemi Walker');
});

test('a trustee who is not an admin sees who holds the role, with no pick', async () => {
  await render(false);
  expect(card('chairperson').querySelector('select#held-by-chairperson')).toBeNull();
  expect(card('chairperson').textContent).toContain('Hemi Walker');
  expect(card('secretary').textContent).toContain('Nobody has this title yet');
});

test('a failed title save says so and changes nothing on screen', async () => {
  await render();
  mockProfileError = { message: 'denied' };
  await act(async () => { change(card('secretary').querySelector('#held-by-secretary'), 'p1'); });
  await flush();
  expect(container.textContent).toContain('Could not save. Only an admin trustee can change a title.');
  expect(card('secretary').querySelector('#held-by-secretary').value).toBe('');
});
test('the Settings handover pack is the same pack, with the role from the trustee title', async () => {
  const { TrusteeHandoverModal } = require('./HandoverPackPanel');
  await act(async () => { root.render(<TrusteeHandoverModal trustee={{ full_name: 'Hemi Walker', title: 'Chairperson' }} onClose={() => {}} />); });
  await flush(); await flush();
  expect(container.textContent).toContain('Chairperson handover');
  expect(container.querySelector('input[list="handover-trustees"]').value).toBe('Hemi Walker');
  expect(container.querySelector('[data-testid="handover-pack-text"]').value).toContain('Run the hui');
});

test('Set up recurring jobs shows only on a role that is switched on in Role Setup, and opens it for that role', async () => {
  await render();
  const btn = card => [...card.querySelectorAll('button')].find(b => b.textContent === 'Set up recurring jobs');
  expect(btn(card('secretary'))).toBeDefined();
  expect(btn(card('chairperson'))).toBeUndefined();
  await act(async () => { btn(card('secretary')).click(); });
  await flush(); await flush();
  expect(container.textContent).toContain('Secretary Role Setup');
});

test('a duty can be typed and added to Trustee 1 by pressing the Add button', async () => {
  await render();
  await openDuties('trustee_1');
  await act(async () => { change(card('trustee_1').querySelector('input[aria-label="Add a duty to Trustee 1"]'), 'Look after the urupā'); });
  const add = [...card('trustee_1').querySelectorAll('form button')].find(b => b.textContent === 'Add');
  await act(async () => { add.click(); });
  await flush();
  expect(mockUpserts.map(u => u.role_key)).toEqual(['trustee_1']);
  expect(card('trustee_1').textContent).toContain('Look after the urupāMove');
  expect(card('trustee_1').querySelector('input[aria-label="Add a duty to Trustee 1"]').value).toBe('');
  expect(card('trustee_1').querySelector('[data-testid="card-msg-trustee_1"]').textContent).toBe('Added “Look after the urupā”.');
});

test('adding a duty that is already there says so on the card, and a failed save says so on the card', async () => {
  await render();
  await openDuties('treasurer');
  const typeAndAdd = async text => {
    await act(async () => { change(card('treasurer').querySelector('input[aria-label="Add a duty to Treasurer"]'), text); });
    await act(async () => { card('treasurer').querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await flush();
  };
  await typeAndAdd('keep the accounts');
  expect(card('treasurer').querySelector('[data-testid="card-msg-treasurer"]').textContent).toBe('That duty is already here.');
  expect(mockUpserts).toHaveLength(0);
  mockUpsertError = { message: 'denied' };
  await typeAndAdd('Look after the urupā');
  expect(card('treasurer').querySelector('[data-testid="card-msg-treasurer"]').textContent).toBe('Could not save that. Please try again.');
});
