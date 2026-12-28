// Builds the facts a grant draft may use. Shared by the Grants screen and the Secretary, so there is one version.
// Step 6 design: never invent a fact -- every field below is either a real recorded value or an explicit "not recorded".
function fmt(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtMoney(n) {
  if (!n) return '$0';
  return '$' + Number(n).toLocaleString('en-NZ');
}

export function buildGrantDraftContext(grant, goal, maraeSettings) {
  return [
    `MARAE: ${maraeSettings?.marae_name || 'not recorded'}`,
    `LOCATION: ${maraeSettings?.location || 'not recorded'}`,
    (maraeSettings?.iwi || maraeSettings?.hapu) ? `IWI/HAPŪ: ${[maraeSettings?.iwi, maraeSettings?.hapu].filter(Boolean).join(' / ')}` : `IWI/HAPŪ: not recorded`,
    '',
    'GRANT:',
    `- Name: ${grant.name}`,
    `- Funder: ${grant.funder}`,
    `- Amount requested: ${grant.amount ? fmtMoney(grant.amount) : 'not recorded'}`,
    `- Category: ${grant.category || 'not recorded'}`,
    `- Deadline: ${grant.deadline ? fmt(grant.deadline) : 'not recorded'}`,
    `- What this grant funds / eligibility notes (trustee-entered): ${grant.notes || 'not recorded — trustee has not entered this yet'}`,
    '',
    'GOAL / PROJECT THIS APPLICATION IS FOR (explicitly confirmed by a trustee, not an automatic match):',
    `- Name: ${goal.name}`,
    `- Description: ${goal.description || 'not recorded — trustee has not entered this yet'}`,
    `- Focus area: ${goal.focus_area || 'not recorded'}`,
    `- Target date: ${goal.target_date ? fmt(goal.target_date) : 'not recorded'}`,
    '',
    'SUPPORTING FINANCIAL OR ASSET DATA: none included in this draft. Do not infer or invent any -- use a bracketed placeholder for any section that would normally cite financial position or asset details.',
  ].join('\n');
}

// A short typed request like "draft the application for the Lotteries grant".
export function isGrantDraftRequest(text) {
  const q = String(text || '').trim();
  return q.length > 0 && q.length <= 300 && !q.includes('\n') && /^(please\s+)?(draft|write|prepare|start)\b/i.test(q) && /\b(application|grant|funding)\b/i.test(q);
}

// The grant the words point at, only if exactly one grant fits best. Never guessed.
export function pickGrantByWords(text, grants) {
  const words = [...new Set(String(text || '').toLowerCase().match(/[a-zāēīōū]{4,}/g) || [])]
    .filter((w) => !['draft', 'write', 'prepare', 'start', 'application', 'grant', 'funding', 'please', 'for', 'the', 'from', 'with', 'this', 'that'].includes(w));
  const scored = (grants || []).map((g) => {
    const hay = `${g.name || ''} ${g.funder || ''}`.toLowerCase();
    return { g, n: words.filter((w) => hay.includes(w)).length };
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[1].n === scored[0].n) return null;
  return scored[0].g;
}
