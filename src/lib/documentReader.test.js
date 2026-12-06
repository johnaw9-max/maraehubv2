jest.mock('./supabase', () => ({ supabase: {} }));
jest.mock('./audit', () => ({ logAudit: jest.fn() }));

import { groupByKind, fromDocument, buildPayload, flagExisting, nameOf, normaliseName } from './documentReader';

const doc = { id: 'd1', title: 'Development Plan 2025' };

describe('documentReader', () => {
  test('fromDocument keeps title, page and the exact words', () => {
    expect(fromDocument(doc, 11, 'Floorboards are failing')).toBe(
      'From the document “Development Plan 2025”, page 11: “Floorboards are failing”.'
    );
    expect(fromDocument(doc, null, null)).toBe('From the document “Development Plan 2025”.');
  });

  test('groupByKind orders Goals, Risks, Assets, Grants and ignores other kinds', () => {
    const g = groupByKind([
      { kind: 'risk' }, { kind: 'goal' }, { kind: 'task' }, { kind: 'grant' }, { kind: 'asset' }, { kind: 'goal' },
    ]);
    expect(g.map(x => x.kind)).toEqual(['goal', 'risk', 'asset', 'grant']);
    expect(g[0].items).toHaveLength(2);
  });

  test('a goal is saved as Not started with no invented date, and keeps its timing words in the notes', () => {
    const p = buildPayload('goal', {
      kind: 'goal', name: ' Wharenui upgrade ', description: 'Warm and dry.', focus_area: 'Facilities',
      responsible_name: null, target_date: null, timing: 'Immediate', quote: 'Wharenui upgrade', page: 11,
    }, doc);
    expect(p.name).toBe('Wharenui upgrade');
    expect(p.status).toBe('not_started');
    expect(p.progress).toBe(0);
    expect(p.target_date).toBeNull();
    expect(p.responsible_name).toBeNull();
    expect(p.notes).toContain('page 11');
    expect(p.notes).toContain('Timing in the document: Immediate.');
  });

  test('a risk carries a rating, the source and a "please check" note, and is linked to no meeting', () => {
    const p = buildPayload('risk', {
      kind: 'risk', description: 'Floorboards are failing.', category: 'Health & Safety',
      likelihood: 'High', consequence: 'High', quote: 'Floorboards are failing', page: 11,
    }, doc);
    expect(p.status).toBe('Open');
    expect(p.risk_rating).toBeTruthy();
    expect(p.notes).toContain('Please check them');
    expect(p).not.toHaveProperty('source_meeting_id');
  });

  test('assets and grants are built from the same fields as the minutes reader', () => {
    const a = buildPayload('asset', { kind: 'asset', name: 'Wharekai', category: 'Building', notes: 'Roof leaks.', quote: 'q', page: 3 }, doc);
    expect(a.name).toBe('Wharekai');
    expect(a.condition).toBeNull();
    expect(a.notes).toContain('Condition not stated');
    const g = buildPayload('grant', { kind: 'grant', funder: 'Lotteries', name: 'Lotteries', amount: null, category: 'Community', quote: 'q', page: 4 }, doc);
    expect(g.status).toBe('researching');
    expect(g.amount).toBeNull();
  });

  test('an unknown kind builds nothing', () => {
    expect(buildPayload('task', { description: 'x' }, doc)).toBeNull();
  });

  test('flagExisting marks suggestions that are already recorded, ignoring case and spacing', () => {
    const out = flagExisting(
      [{ kind: 'goal', name: 'Wharenui  Upgrade' }, { kind: 'goal', name: 'New thing' }, { kind: 'risk', description: 'Roof leaks.' }],
      { goal: ['wharenui upgrade'], risk: ['Roof leaks.'], asset: [], grant: [] },
    );
    expect(out.map(s => s.exists)).toEqual([true, false, true]);
  });

  test('nameOf and normaliseName', () => {
    expect(nameOf({ kind: 'risk', description: ' A ' })).toBe('A');
    expect(nameOf({ kind: 'asset', name: ' B ' })).toBe('B');
    expect(normaliseName('  It’s   X ')).toBe("it's x");
  });
});

test('the source note keeps the quote on one line', () => {
  expect(fromDocument({ title: 'T' }, 3, 'one\ntwo   three')).toBe('From the document “T”, page 3: “one two three”.');
});
