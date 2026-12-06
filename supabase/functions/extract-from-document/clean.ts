// Pure helpers for the document reader. No network, no database, so they can be tested.
// The AI only SUGGESTS. A suggestion survives only if its quote really appears in the
// document's own text, and it names the page the quote is on.

export const RISK_CATEGORIES = ['Health & Safety', 'Financial', 'Governance', 'Environmental', 'Reputational'];
export const LEVELS = ['Low', 'Medium', 'High'];
export const ASSET_CATEGORIES = ['Building', 'Equipment', 'Vehicle', 'Technology', 'Grounds', 'Inventory', 'Other'];
export const GRANT_CATEGORIES = ['Community', 'Cultural', 'Education', 'Environment', 'Health', 'Infrastructure', 'Sport & Recreation', 'Other'];
export const FOCUS_AREAS = ['Cultural', 'Facilities', 'Health & Wellbeing', 'Rangatahi', 'Taonga preservation', 'General'];

export const MAX_SUGGESTIONS = 40;
// A page with fewer letters and digits than this is treated as a picture (a scan or a photo).
export const MIN_TEXT_CHARS = 40;

export type Page = { page: number; text: string };

export function norm(s: string) {
  return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const pick = (v: unknown, list: string[], fallback: string) => (typeof v === 'string' && list.includes(v) ? v : fallback);
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : null);

// A date must be a real date that the document states. Anything wildly outside a sensible
// range is dropped rather than guessed.
const sensibleDate = (d: string | null) => {
  if (!d) return null;
  const y = Number(d.slice(0, 4));
  return y >= 2000 && y <= 2100 ? d : null;
};

// Which pages hold typed text, and which are pictures.
export function splitPages(pages: Page[]) {
  const readable: Page[] = [];
  const pictures: number[] = [];
  for (const p of pages) {
    const letters = (p.text || '').replace(/[^\p{L}\p{N}]/gu, '');
    if (letters.length >= MIN_TEXT_CHARS) readable.push(p); else pictures.push(p.page);
  }
  return { readable, pictures };
}

// The text sent to the AI: every page marked, so the AI can name the page it quotes from.
export function buildPageText(pages: Page[]) {
  return pages.map((p) => `=== PAGE ${p.page} ===\n${p.text.trim()}`).join('\n\n');
}

// Keeps only well-formed suggestions whose quote really appears in the document.
// If the AI names the wrong page but the quote is on another page, the page is corrected.
export function cleanDocSuggestions(raw: unknown, pages: Page[]) {
  if (!Array.isArray(raw)) return [];
  const normPages = pages.map((p) => ({ page: p.page, text: norm(p.text) }));
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();

  const findPage = (quote: string, claimed: unknown) => {
    const q = norm(quote);
    const claimedNum = typeof claimed === 'number' ? claimed : Number(claimed);
    const onClaimed = normPages.find((p) => p.page === claimedNum && p.text.includes(q));
    if (onClaimed) return onClaimed.page;
    const elsewhere = normPages.find((p) => p.text.includes(q));
    return elsewhere ? elsewhere.page : null;
  };

  for (const s of raw) {
    if (out.length >= MAX_SUGGESTIONS) break;
    if (!s || typeof s !== 'object') continue;
    const item = s as Record<string, unknown>;
    const quote = str(item.quote, 250);
    if (!quote) continue;
    const page = findPage(quote, item.page);
    if (page === null) continue;

    let clean: Record<string, unknown> | null = null;
    switch (item.kind) {
      case 'goal': {
        const name = str(item.name, 120);
        if (name) clean = {
          kind: 'goal', name,
          description: str(item.description, 400),
          focus_area: pick(item.focus_area, FOCUS_AREAS, 'General'),
          responsible_name: str(item.responsible_name, 80),
          target_date: sensibleDate(isoDate(item.target_date)),
          timing: str(item.timing, 80),
        };
        break;
      }
      case 'risk': {
        const description = str(item.description, 400);
        if (description) clean = {
          kind: 'risk', description,
          category: pick(item.category, RISK_CATEGORIES, 'Health & Safety'),
          likelihood: pick(item.likelihood, LEVELS, 'Medium'),
          consequence: pick(item.consequence, LEVELS, 'Medium'),
          controls: str(item.controls, 400), owner: str(item.owner, 80),
        };
        break;
      }
      case 'asset': {
        const name = str(item.name, 120);
        if (name) clean = { kind: 'asset', name, category: pick(item.category, ASSET_CATEGORIES, 'Building'), notes: str(item.notes, 300) };
        break;
      }
      case 'grant': {
        const funder = str(item.funder, 120);
        if (funder) clean = {
          kind: 'grant', funder, name: str(item.name, 120) ?? funder,
          amount: typeof item.amount === 'number' && isFinite(item.amount) && item.amount >= 0 ? item.amount : null,
          category: pick(item.category, GRANT_CATEGORIES, 'Community'),
          deadline: sensibleDate(isoDate(item.deadline)), notes: str(item.notes, 300),
        };
        break;
      }
    }
    if (!clean) continue;
    const key = `${clean.kind}:${norm(String(clean.description ?? clean.name ?? clean.funder))}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...clean, quote, page });
  }
  return out;
}

// Turns a stored file reference (a path, or an old full storage URL) into bucket + path.
export function storageLocation(defaultBucket: string, ref: string | null | undefined) {
  if (!ref) return null;
  if (!/^https?:\/\//i.test(ref)) return { bucket: defaultBucket, path: ref };
  const m = ref.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?#]+)/);
  if (!m) return null;
  let path = m[2];
  try { path = decodeURIComponent(path); } catch (_e) { /* keep as is */ }
  return { bucket: m[1], path };
}
