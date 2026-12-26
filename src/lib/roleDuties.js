// Roles and their duties for the Role notes section (REACT_APP_ROLE_NOTES).
// The role list is read from the app's Role Setup roles (role_configs) plus two plain trustee roles.
// Duties start from these suggestions. A trustee changes them, or moves a duty to another role.
// Plain marae-practice wording only. Nothing here is a legal duty.

export const UNASSIGNED = 'unassigned';

// A trustee's title tells which role they hold. Read it, never copy it.
// A Deputy, Vice or Assistant is not the office holder, so "Deputy Chairman" does not count as the Chairperson.
const NOT_DEPUTY = '^(?!.*\\b(deputy|vice|assistant)\\b).*';
export const TITLE_MATCH = {
  chairperson: new RegExp(`${NOT_DEPUTY}chair`, 'i'),
  secretary: new RegExp(`${NOT_DEPUTY}secretar`, 'i'),
  treasurer: new RegExp(`${NOT_DEPUTY}treasur`, 'i'),
};

// The title that means a trustee holds this role: the office words above, or "Trustee 1", "Trustee 2" and so on.
export function titleMatchFor(roleKey, label) {
  if (TITLE_MATCH[roleKey]) return TITLE_MATCH[roleKey];
  if (/^custom_/.test(roleKey || '') && label) return new RegExp(String(label).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const m = /^trustee_(\d+)$/.exec(roleKey || '');
  return m ? new RegExp(`\\btrustee\\s*${m[1]}\\b`, 'i') : null;
}

// Roles shown when Role Setup holds none of its own.
export const DEFAULT_ROLES = [
  { key: 'chairperson', label: 'Chairperson' },
  { key: 'secretary', label: 'Secretary' },
  { key: 'treasurer', label: 'Treasurer' },
];

export const MAX_TRUSTEES = 10;
const trusteeRole = n => ({ key: `trustee_${n}`, label: `Trustee ${n}` });

// Trustee 1 and 2 are always there. More are added one at a time and kept once added.
export const EXTRA_ROLES = [trusteeRole(1), trusteeRole(2)];

export const UNASSIGNED_ROLE = { key: UNASSIGNED, label: 'Other trustee duties' };

export const STARTER_DUTIES = {
  chairperson: ['Run the hui', 'Sign off the minutes', 'Speak for the marae'],
  secretary: ['Minutes and agendas', 'Hui notices', 'Records and documents', 'The trustee list', 'Letters and emails'],
  treasurer: ['Keep the accounts', 'Pay the bills', 'Report to each hui', 'Get the accounts to the accountant', 'Funder reports'],
  trustee_1: [],
  trustee_2: [],
  [UNASSIGNED]: ['Repairs and maintenance', 'Marae bookings', 'Projects and funding', 'Health and safety', 'Marae gear: kitchen, linen, mattresses, pillows'],
};

export const MAX_DUTIES = 40;
export const MAX_DUTY_LENGTH = 120;

// setupRoles: rows from role_configs ({ role_key, label }). savedKeys: role keys already saved in role_notes.
// The order is always the same: the Role Setup roles, the trustees, then "Other trustee duties".
export function buildRoleList(setupRoles, savedKeys = [], customRoles = []) {
  const fromSetup = (setupRoles || [])
    .filter(r => r && r.role_key && r.label)
    .map(r => ({ key: r.role_key, label: r.label }));
  const order = key => { const i = DEFAULT_ROLES.findIndex(r => r.key === key); return i === -1 ? DEFAULT_ROLES.length : i; };
  const sorted = [...fromSetup].sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
  const base = sorted.length ? sorted : DEFAULT_ROLES;
  const taken = new Set(base.map(r => r.key));
  const saved = (savedKeys || [])
    .map(k => /^trustee_(\d+)$/.exec(k || ''))
    .filter(Boolean)
    .map(m => Number(m[1]))
    .filter(n => n >= 3 && n <= MAX_TRUSTEES);
  const trustees = [...new Set([1, 2, ...saved])].sort((a, b) => a - b).map(trusteeRole);
  const custom = (customRoles || []).filter(r => r && /^custom_[a-z0-9_]{1,33}$/.test(r.key) && String(r.label || '').trim()).map(r => ({ key: r.key, label: String(r.label).trim() }));
  return [...base, ...trustees.filter(r => !taken.has(r.key)), ...custom, UNASSIGNED_ROLE];
}

// The next trustee role to add, or null when there are already ten.
export function nextTrusteeRole(roles) {
  const nums = roles.map(r => /^trustee_(\d+)$/.exec(r.key)).filter(Boolean).map(m => Number(m[1]));
  const n = (nums.length ? Math.max(...nums) : 0) + 1;
  return n > MAX_TRUSTEES ? null : trusteeRole(n);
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

// Giving a trustee a role means adding the role to their title. A title can hold more than one role, e.g. "Secretary / Treasurer".
const OFFICE_OR_SLOT = /^(chair\w*|secretar\w*|treasur\w*|trustee\s*\d+)$/i;
const isBackup = part => /\bback-?up\b/i.test(part);

// The parts of a title: "Secretary / Trustee 1 (backup)" -> ["Secretary", "Trustee 1 (backup)"].
// "A and B" is split only when both sides are plain roles, so "Health and safety" stays whole.
export function titleParts(title) {
  const out = [];
  String(title || '').split(/\s*[/,&]\s*/).map(x => x.trim()).filter(Boolean).forEach(part => {
    const pieces = part.split(/\s+and\s+/i).map(x => x.trim()).filter(Boolean);
    if (pieces.length > 1 && pieces.every(x => OFFICE_OR_SLOT.test(x))) out.push(...pieces); else out.push(part);
  });
  return out;
}

// 'main' when the title holds the role, 'backup' when it holds it as backup, else null.
export function holdMode(title, roleKey, roleLabel) {
  const test = titleMatchFor(roleKey, roleLabel);
  if (!test) return null;
  let mode = null;
  for (const part of titleParts(title)) {
    if (test.test(part)) { if (!isBackup(part)) return 'main'; mode = 'backup'; }
  }
  return mode;
}

// Take the role off a title. mode 'main' or 'backup' takes off only that one; no mode takes off both.
export function titleWithoutRole(title, roleKey, roleLabel, mode) {
  const test = titleMatchFor(roleKey, roleLabel);
  const parts = titleParts(title);
  if (!test) return parts.join(' / ');
  return parts.filter(x => !(test.test(x) && (!mode || (mode === 'backup') === isBackup(x)))).join(' / ');
}

// Put the role on a title, as the main holder or as backup. The rest of the title stays.
export function titleWithRole(title, roleKey, roleLabel, mode = 'main') {
  const t = String(title || '').trim();
  const test = titleMatchFor(roleKey, roleLabel);
  if (!test) return t;
  if (holdMode(t, roleKey, roleLabel) === mode) return t;
  const rest = titleWithoutRole(t, roleKey, roleLabel);
  const add = mode === 'backup' ? `${roleLabel} (backup)` : roleLabel;
  return rest ? `${rest} / ${add}` : add;
}

// A new role of the user's own. Returns { key, label } or null when the name is empty, too long, or already a role.
export function newCustomRole(name, roles) {
  const label = String(name || '').trim().replace(/\s+/g, ' ');
  if (!label || label.length > 60) return null;
  if ((roles || []).some(r => r.label.toLowerCase() === label.toLowerCase())) return null;
  const slug = label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 33) || 'role';
  const taken = new Set((roles || []).map(r => r.key));
  let key = `custom_${slug}`;
  for (let n = 2; taken.has(key); n += 1) key = `custom_${slug.slice(0, 30)}_${n}`;
  return { key, label };
}
