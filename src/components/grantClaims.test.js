jest.mock('../lib/supabase', () => ({ supabase: {} }));
const { SOURCES, ROW_BASIS, CLAIMS, basisText } = require('./grantClaims');
const { CHECKLIST_ROWS, HELP_READ_ON } = require('./GrantChecklist');

describe('grant claims register', () => {
  test('every source has a name, an https link and a read date', () => {
    Object.entries(SOURCES).forEach(([k, s]) => {
      expect(s.name).toBeTruthy();
      if (s.kind === 'email') expect(s.url).toBeNull(); else expect(s.url).toMatch(/^https:\/\//);
      expect(s.readOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(k).toMatch(/^FUND/);
    });
  });
  test('every checklist row has a registered basis', () => {
    CHECKLIST_ROWS.forEach(r => {
      const k = ROW_BASIS[r.id];
      expect(k).toBeTruthy();
      expect(k === 'MARAEHUB' || SOURCES[k]).toBeTruthy();
      expect(basisText(r.id)).toBeTruthy();
    });
  });
  test('rows with a funder help line are based on the Lottery source it quotes', () => {
    CHECKLIST_ROWS.filter(r => r.help || r.quoteDate).forEach(r => expect(ROW_BASIS[r.id]).toBe('FUNDLCF'));
    expect(HELP_READ_ON).toBe(SOURCES.FUNDLCF.readOn);
  });
  test('rows the Lottery page lists are based on it; rows from the closed fund say so; only compliance is our own', () => {
    ['plan', 'quotes', 'consents', 'need', 'partner', 'land', 'insurance', 'maintenance'].forEach(id => expect(ROW_BASIS[id]).toBe('FUNDLCF'));
    ['entity', 'trustees', 'finance', 'bank'].forEach(id => { expect(ROW_BASIS[id]).toBe('FUNDMMMO'); expect(basisText(id)).toMatch(/now closed/); });
    expect(Object.entries(ROW_BASIS).filter(([, k]) => k === 'MARAEHUB').map(([id]) => id)).toEqual(['compliance']);
  });
  test('every other claim points at a registered source', () => {
    Object.values(CLAIMS).forEach(k => expect(SOURCES[k]).toBeTruthy());
  });
  test('no register entry is unused by a row or claim', () => {
    const used = new Set([...Object.values(ROW_BASIS), ...Object.values(CLAIMS)]);
    Object.keys(SOURCES).forEach(k => expect(used.has(k)).toBe(true));
  });
});
