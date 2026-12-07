// Claims register for the Grant checklist and Find funding card.
// Rule: every statement the feature makes about a funder points at a source here, with the date the page was read in full.
// grantClaims.test.js fails the build if a row, help line or funding link has no registered source.
// Keys match the Marae Governance and Compliance Framework, Appendix C.2. Change a readOn date only after re-reading the page in full.
export const SOURCES = {
  FUNDLCF: { name: 'Community Matters (Department of Internal Affairs), Lottery Funding for Community Facilities', url: 'https://www.communitymatters.govt.nz/lottery-fund/lottery-facilities', readOn: '2026-12-07' },
  FUNDMMMO: { name: 'Community Matters (Department of Internal Affairs), Mātauranga Māori Marae Ora Fund (now closed)', url: 'https://www.communitymatters.govt.nz/the-matauranga-maori-marae-ora-fund', readOn: '2026-12-07' },
  FUNDCAL: { name: 'Community Matters (Department of Internal Affairs), funding dates', url: 'https://www.communitymatters.govt.nz/important-dia-funding-dates', readOn: '2026-12-07' },
  FUNDTUPU: { name: 'Te Puni Kōkiri, Tupu.nz fund finder', url: 'https://www.tupu.nz/en/kokiri/search-for-funding-opportunities/', readOn: '2026-12-07' },
  FUNDDIA: { name: 'Community Matters (Department of Internal Affairs), email from Community Operations', url: null, kind: 'email', readOn: '2026-12-07' },
  FUNDGIVUS: { name: 'Generosity New Zealand (givUS)', url: 'https://generosity.org.nz/', readOn: '2026-12-07' },
};

// Row id -> where the row comes from. 'MARAEHUB' means our own suggestion, not stated by a funder page we read.
export const ROW_BASIS = {
  entity: 'FUNDMMMO', trustees: 'FUNDMMMO', finance: 'FUNDMMMO', bank: 'FUNDMMMO',
  plan: 'FUNDLCF', quotes: 'FUNDLCF', consents: 'FUNDLCF', need: 'FUNDLCF', partner: 'FUNDLCF',
  land: 'FUNDLCF', insurance: 'FUNDLCF', maintenance: 'FUNDLCF', compliance: 'MARAEHUB',
};

// Other claims shown in the app.
export const CLAIMS = {
  quoteAge: 'FUNDLCF',
  helpLines: 'FUNDLCF',
  tupuLink: 'FUNDTUPU',
  datesLink: 'FUNDCAL',
  givus: 'FUNDGIVUS',
  marae: 'FUNDDIA',
};

export function basisText(rowId) {
  const k = ROW_BASIS[rowId];
  if (k === 'MARAEHUB') return 'MaraeHub suggestion. No funder page we read lists this, so check your funder.';
  if (k === 'FUNDMMMO') return 'Funders usually ask for this. The Mātauranga Māori Marae Ora fund did, but it is now closed, so check what the Lottery application asks.';
  const s = SOURCES[k];
  return s ? `Based on: ${s.name}.` : '';
}
