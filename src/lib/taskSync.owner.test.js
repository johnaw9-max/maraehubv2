// A system job with no owner takes the owner last used for the same item. Off unless the flag is on.
jest.mock('./supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('./complianceCompletions', () => ({ recordCompletion: jest.fn() }));
jest.mock('./workflowEngine', () => ({ updateWorkflowProgress: jest.fn() }));
const { supabase } = require('./supabase');
const { rememberedOwner } = require('./taskSync');

// Chainable query that resolves to `rows` at .limit()
function q(rows) {
  const c = { select: () => c, like: () => c, not: () => c, neq: () => c, order: () => c, limit: () => Promise.resolve({ data: rows }) };
  return c;
}
afterEach(() => { delete process.env.REACT_APP_REMEMBER_OWNER; });

test('flag off: nothing is remembered', async () => {
  supabase.from.mockImplementation(() => q([{ assigned_to: 'Hana Smith' }]));
  expect(await rememberedOwner({ title: 'GRANT: Roof', description: '[source_id:1]' })).toBeNull();
});

test('flag on: takes the owner last used for the same source item', async () => {
  process.env.REACT_APP_REMEMBER_OWNER = 'on';
  supabase.from.mockImplementation(() => q([{ assigned_to: ' Hana Smith ' }]));
  expect(await rememberedOwner({ title: 'GRANT: Roof', description: 'x [source_id:1]' })).toBe('Hana Smith');
});

test('flag on: no earlier owner means no owner, and errors never throw', async () => {
  process.env.REACT_APP_REMEMBER_OWNER = 'on';
  supabase.from.mockImplementation(() => q([]));
  expect(await rememberedOwner({ title: 'GRANT: Roof', description: '[source_id:1]' })).toBeNull();
  supabase.from.mockImplementation(() => { throw new Error('x'); });
  expect(await rememberedOwner({ title: 'GRANT: Roof' })).toBeNull();
});

test('a job from minutes never gets an owner it was not given', async () => {
  process.env.REACT_APP_REMEMBER_OWNER = 'on';
  const inserted = [];
  supabase.from.mockImplementation(() => {
    let existenceCheck = false;
    const c = { select: () => c, like: () => c, not: () => c, neq: () => c, update: () => c, eq: () => c, order: () => c,
      in: () => { existenceCheck = true; return c; },
      // "does it exist already" checks find nothing; owner look-ups would find Hana Smith
      limit: () => Promise.resolve({ data: existenceCheck ? [] : [{ assigned_to: 'Hana Smith' }] }),
      insert: (row) => { inserted.push(row); return Promise.resolve({}); } };
    return c;
  });
  const { ensureTask } = require('./taskSync');
  await ensureTask({ title: 'ACTION: Get quotes', description: '[source_id:9]', assigned_to: null, keepOwnerBlank: true });
  await ensureTask({ title: 'ACTION: Another', description: '[source_id:10]', assigned_to: null });
  expect(inserted.length).toBe(2);
  expect(inserted.every((r) => r.assigned_to === null)).toBe(true);
});
