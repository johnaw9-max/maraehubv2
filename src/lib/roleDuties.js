// Roles and their duties for the Role notes section (REACT_APP_ROLE_NOTES).
// The role list is read from the app's Role Setup roles (role_configs) plus two plain trustee roles.
// Duties start from these suggestions. A trustee changes them, or moves a duty to another role.
// Plain marae-practice wording only. Nothing here is a legal duty.

export const UNASSIGNED = 'unassigned';

// Roles shown when Role Setup holds none of its own.
export const DEFAULT_ROLES = [
  { key: 'chairperson', label: 'Chairperson' },
  { key: 'secretary', label: 'Secretary' },
  { key: 'treasurer', label: 'Treasurer' },
];

export const EXTRA_ROLES = [
  { key: 'trustee_1', label: 'Trustee 1' },
  { key: 'trustee_2', label: 'Trustee 2' },
];

export const UNASSIGNED_ROLE = { key: UNASSIGNED, label: 'Not given to a role yet' };

export const STARTER_DUTIES = {
  chairperson: ['Run the hui', 'Sign off the minutes', 'Speak for the marae'],
  secretary: ['Minutes and agendas', 'Hui notices', 'Records and documents', 'The trustee list', 'Letters and emails'],
  treasurer: ['Keep the accounts', 'Pay the bills', 'Report to each hui', 'Get the accounts to the accountant', 'Funder reports'],
  trustee_1: [],
  trustee_2: [],
  [UNASSIGNED]: ['Repairs and maintenance', 'Marae bookings', 'Projects and funding', 'Health and safety', 'Kitchen and kai'],
};

export const MAX_DUTIES = 40;
export const MAX_DUTY_LENGTH = 120;

// setupRoles: rows from role_configs ({ role_key, label }). The order is always the same:
// the Role Setup roles, then Trustee 1 and 2, then "Not given to a role yet".
export function buildRoleList(setupRoles) {
  const fromSetup = (setupRoles || [])
    .filter(r => r && r.role_key && r.label)
    .map(r => ({ key: r.role_key, label: r.label }));
  const order = key => { const i = DEFAULT_ROLES.findIndex(r => r.key === key); return i === -1 ? DEFAULT_ROLES.length : i; };
  const sorted = [...fromSetup].sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
  const base = sorted.length ? sorted : DEFAULT_ROLES;
  const taken = new Set(base.map(r => r.key));
  return [...base, ...EXTRA_ROLES.filter(r => !taken.has(r.key)), UNASSIGNED_ROLE];
}

// savedRows: rows from role_notes ({ role_key, duties }). A saved role replaces its suggestions.
export function dutiesByRole(roles, savedRows) {
  const saved = {};
  (savedRows || []).forEach(r => { if (r && r.role_key && Array.isArray(r.duties)) saved[r.role_key] = r.duties.map(String); });
  const out = {};
  roles.forEach(r => { out[r.key] = saved[r.key] ? [...saved[r.key]] : [...(STARTER_DUTIES[r.key] || [])]; });
  return out;
}

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const has = (list, text) => list.some(d => same(d, text));

// Each change returns { map, changed } where changed lists the role keys that now need saving.
// A change that does nothing returns changed: [].
export function addDuty(map, key, text) {
  const t = String(text || '').trim();
  if (!t || t.length > MAX_DUTY_LENGTH || !map[key] || has(map[key], t) || map[key].length >= MAX_DUTIES) return { map, changed: [] };
  return { map: { ...map, [key]: [...map[key], t] }, changed: [key] };
}

export function removeDuty(map, key, text) {
  if (!map[key] || !has(map[key], text)) return { map, changed: [] };
  return { map: { ...map, [key]: map[key].filter(d => !same(d, text)) }, changed: [key] };
}

export function moveDuty(map, from, to, text) {
  if (from === to || !map[from] || !map[to] || !has(map[from], text)) return { map, changed: [] };
  const exact = map[from].find(d => same(d, text));
  const toList = has(map[to], exact) ? map[to] : [...map[to], exact];
  if (toList.length > MAX_DUTIES) return { map, changed: [] };
  return { map: { ...map, [from]: map[from].filter(d => !same(d, text)), [to]: toList }, changed: [from, to] };
}
