import { supabase } from './supabase';
import { logAudit } from './audit';
import { calcRating } from './riskRating';

// Document reader (AI secretary). Reads the typed text of a plan or strategy PDF and SUGGESTS
// goals, risks, assets and grants. Nothing here runs until a named trustee ticks an item and
// presses Save. Each kind is saved with the same fields the normal screen uses, so the rest of
// the app treats it the same. The source (document title, page and the exact words) is kept in
// the item's notes. No database change is needed for that.

export const KIND_LABELS = { goal: 'Goals', risk: 'Risks', asset: 'Assets', grant: 'Grants' };
export const KIND_ORDER = ['goal', 'risk', 'asset', 'grant'];
export const KIND_DEST = { goal: 'Goals', risk: 'Risk Register', asset: 'Assets', grant: 'Grants' };

const TABLE = { goal: 'goals', risk: 'risk_register', asset: 'assets', grant: 'grants' };
const NAME_FIELD = { goal: 'name', risk: 'risk_description', asset: 'name', grant: 'name' };

export function groupByKind(suggestions) {
  const groups = {};
  (suggestions || []).forEach((s, index) => {
    if (!KIND_LABELS[s.kind]) return;
    (groups[s.kind] = groups[s.kind] || []).push({ ...s, _id: index });
  });
  return KIND_ORDER.filter(k => groups[k]).map(k => ({ kind: k, items: groups[k] }));
}

// The source note kept with every item: which document, which page, and the exact words.
export function fromDocument(doc, page, quote) {
  const where = `From the document “${doc.title}”${page ? ', page ' + page : ''}`;
  const q = String(quote || '').replace(/\s+/g, ' ').trim();
  return q ? `${where}: “${q}”.` : `${where}.`;
}

export function normaliseName(s) {
  return String(s || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
}

// The words a suggestion is saved under (also what we compare against what is already recorded).
export function nameOf(item) {
  if (item.kind === 'risk') return (item.description || '').trim();
  return (item.name || '').trim();
}

// Pure: marks suggestions that match something already recorded, so a trustee can skip them.
// existing = { goal: [names], risk: [descriptions], asset: [names], grant: [names] }
export function flagExisting(suggestions, existing) {
  const sets = {};
  Object.keys(TABLE).forEach(k => { sets[k] = new Set((existing?.[k] || []).map(normaliseName)); });
  return (suggestions || []).map(s => ({ ...s, exists: !!sets[s.kind] && sets[s.kind].has(normaliseName(nameOf(s))) }));
}

// Pure: the row each kind is saved as. No database calls, so it can be tested.
export function buildPayload(kind, item, doc) {
  const source = fromDocument(doc, item.page, item.quote);
  switch (kind) {
    case 'goal':
      return {
        name: item.name.trim(),
        description: item.description ? item.description.trim() : null,
        focus_area: item.focus_area || 'General',
        related_module: null,
        responsible_name: item.responsible_name ? item.responsible_name.trim() : null,
        start_date: null,
        target_date: item.target_date || null,
        status: 'not_started',
        progress: 0,
        notes: `${source}${item.timing ? ' Timing in the document: ' + item.timing + '.' : ''} No date was set. Please check.`,
        updated_at: new Date().toISOString(),
      };
    case 'risk':
      return {
        risk_description: item.description.trim(),
        category: item.category,
        likelihood: item.likelihood,
        consequence: item.consequence,
        risk_rating: calcRating(item.likelihood, item.consequence),
        controls: item.controls ? item.controls.trim() : null,
        owner: item.owner ? item.owner.trim() : null,
        review_date: null,
        status: 'Open',
        notes: `${source} Likelihood and consequence are an estimate. Please check them.`,
        entity_id: null,
        asset_id: null,
        compliance_item_id: null,
      };
    case 'asset':
      return {
        name: item.name.trim(),
        category: item.category,
        location: '',
        condition: null,
        notes: `${source}${item.notes ? ' ' + item.notes.trim() : ''} Condition not stated: please check.`,
        value: null, purchase_cost: null, lifespan_years: null, replacement_cost: null,
        purchase_date: null, inventory_category: null, quantity: null, last_stocktake: null,
        entity_id: null, linked_document_id: null,
      };
    case 'grant':
      return {
        name: item.name.trim(),
        funder: item.funder.trim(),
        amount: item.amount != null ? item.amount : null,
        category: item.category,
        status: 'researching',
        deadline: item.deadline || null,
        notes: `${source}${item.notes ? ' ' + item.notes.trim() : ''}`,
      };
    default:
      return null;
  }
}

// What is already recorded, so duplicates can be flagged. Read-only.
export async function loadExisting() {
  const read = async (table, field) => {
    const { data } = await supabase.from(table).select(field);
    return (data || []).map(r => r[field]).filter(Boolean);
  };
  const [goal, risk, asset, grant] = await Promise.all([
    read('goals', 'name'), read('risk_register', 'risk_description'), read('assets', 'name'), read('grants', 'name'),
  ]);
  return { goal, risk, asset, grant };
}

// Saves one ticked suggestion. Returns { ok: true } or { ok: false, message }.
export async function saveSuggestion(item, doc) {
  const payload = buildPayload(item.kind, item, doc);
  if (!payload) return { ok: false, message: 'Unknown item type' };

  // The same thing saved twice would only make a duplicate.
  const nameField = NAME_FIELD[item.kind];
  const { data: existing } = await supabase.from(TABLE[item.kind]).select('id').eq(nameField, payload[nameField]).limit(1);
  if (existing && existing.length > 0) return { ok: false, message: 'Already recorded' };

  const { data, error } = await supabase.from(TABLE[item.kind]).insert(payload).select();
  if (error) return { ok: false, message: error.message };
  if (!data || data.length === 0) return { ok: false, message: 'You may not have permission to add this' };

  logAudit({
    entityId: doc.entity_id || null,
    action: 'create',
    resourceType: TABLE[item.kind],
    resourceId: data[0].id,
    resourceName: String(payload[nameField] || '').slice(0, 120),
    metadata: { via: 'document_reader', document_id: doc.id },
  });
  return { ok: true };
}
