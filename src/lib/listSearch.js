// Plain-text search shared by the lists (checks, documents, assets, maintenance history).
// Ignores capitals and macrons, so "kaumatua" finds "kaumātua".

export function normaliseSearch(text) {
  return String(text == null ? '' : text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// True when every word typed appears somewhere in the given fields (name, notes, ...).
// An empty search matches everything.
export function matchesQuery(fields, query) {
  const words = normaliseSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normaliseSearch((fields || []).filter(f => f != null).join(' '));
  return words.every(w => haystack.includes(w));
}
