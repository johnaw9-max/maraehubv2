// Match a name the AI wrote to a person on the marae's own list.
// Only an exact match (ignoring capital letters and extra spaces) counts.
// Anything else returns '' so a wrong or made-up name is never saved.
export function matchPersonName(aiName, profiles) {
  const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const wanted = clean(aiName);
  if (!wanted || !Array.isArray(profiles)) return '';
  const found = profiles.find((p) => clean(p && p.full_name) === wanted);
  return found ? found.full_name : '';
}
