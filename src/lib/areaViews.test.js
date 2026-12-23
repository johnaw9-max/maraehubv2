import { logAreaView, resetAreaViewsForTests } from './areaViews';

function fakeClient(user = { id: 'u1' }) {
  const calls = [];
  return {
    calls,
    auth: { getUser: async () => ({ data: { user } }) },
    from: (t) => ({ upsert: async (row, opts) => { calls.push({ t, row, opts }); return { error: null }; } }),
  };
}

beforeEach(() => resetAreaViewsForTests());

test('records the area name and person only, ignoring a repeat on the same day', async () => {
  const c = fakeClient();
  expect(await logAreaView('compliance', c)).toBe(true);
  expect(c.calls).toHaveLength(1);
  expect(c.calls[0].t).toBe('area_views');
  expect(c.calls[0].row).toEqual({ user_id: 'u1', area: 'compliance' });
  expect(c.calls[0].opts.ignoreDuplicates).toBe(true);
});

test('counts an area only once per visit', async () => {
  const c = fakeClient();
  await logAreaView('minutes', c);
  expect(await logAreaView('minutes', c)).toBe(false);
  expect(c.calls).toHaveLength(1);
});

test('does nothing when nobody is signed in or the name is odd', async () => {
  const c = fakeClient(null);
  expect(await logAreaView('assets', c)).toBe(false);
  expect(await logAreaView('Bad Name!', c)).toBe(false);
  expect(c.calls).toHaveLength(0);
});

test('never throws if the database call fails', async () => {
  const c = fakeClient();
  c.from = () => ({ upsert: async () => { throw new Error('down'); } });
  await expect(logAreaView('goals', c)).resolves.toBe(false);
});

describe('logAreaSeconds', () => {
  const { logAreaSeconds } = require('./areaViews');
  it('sends whole seconds for a valid area', async () => {
    const client = { rpc: jest.fn().mockResolvedValue({}) };
    expect(await logAreaSeconds('board', 12.4, client)).toBe(true);
    expect(client.rpc).toHaveBeenCalledWith('log_area_seconds', { p_area: 'board', p_seconds: 12 });
  });
  it('ignores zero seconds and bad names, and never throws', async () => {
    const client = { rpc: jest.fn().mockRejectedValue(new Error('x')) };
    expect(await logAreaSeconds('board', 0, client)).toBe(false);
    expect(await logAreaSeconds('Bad Name', 5, client)).toBe(false);
    expect(await logAreaSeconds('board', 5, client)).toBe(false);
  });
});
