import { holdMode } from './roleDuties';

// Matches a name or initials written in minutes ("CM", "C Maxwell", "Maude") to a real person in the app.
// Plain code, no AI. It only says yes when exactly ONE person fits; two possible people, or none, is "no match"
// and the trustee picks. Short names a marae uses can be listed in a person's notes, on a line such as:
//   Also known as: CM, C Maxwell
const clean = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

export function aliasesOf(person) {
  const out = [];
  for (const line of String(person?.notes || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:also known as|aka)\s*:\s*(.+)$/i);
    if (m) for (const a of m[1].split(/[,;]/)) { const c = clean(a); if (c) out.push(c); }
  }
  return out;
}

export function matchPerson(text, people) {
  const t = clean(text);
  if (!t) return null;
  const list = (people || []).filter((p) => clean(p.full_name));
  const parts = (p) => clean(p.full_name).split(' ');
  const one = (found) => {
    const names = [...new Set(found.map((p) => p.full_name))];
    return names.length === 1 ? names[0] : names.length > 1 ? 'ambiguous' : null;
  };
  const rules = [
    (p) => clean(p.full_name) === t,
    (p) => aliasesOf(p).includes(t),
    (p) => { const w = parts(p); return t.split(' ').length === 2 && t === `${w[0][0]} ${w[w.length - 1]}`; },
    (p) => { const w = parts(p); return /^[a-z]{2}$/.test(t) && t === `${w[0][0]}${w[w.length - 1][0]}`; },
    (p) => parts(p)[0] === t,
    (p) => { const w = parts(p); return w.length > 1 && w[w.length - 1] === t; },
  ];
  for (const rule of rules) {
    const r = one(list.filter(rule));
    if (r === 'ambiguous') return null;
    if (r) return r;
  }
  return null;
}

// "Treasurer", "the Chair", "Secretary to ...": the person who holds that role (their title, read from Roles; main holder only).
// Says yes only when the text names exactly one role and exactly one person holds it. Backups are never picked.
const OFFICE_WORD = { chairperson: /^(chair|chairman|chairwoman|chairperson)$/, secretary: /^secretary$/, treasurer: /^treasurer$/ };
function rolesNamed(text, roles) {
  const t = clean(text).replace(/^(the|our)\s+/, '');
  if (!t) return [];
  return (roles || []).filter((r) => r && r.key && r.label && r.key !== 'unassigned'
    && (clean(r.label) === t || (OFFICE_WORD[r.key] && OFFICE_WORD[r.key].test(t))));
}
export function matchRole(text, people, roles) {
  const named = rolesNamed(text, roles);
  if (named.length !== 1) return null;
  const role = named[0];
  const holders = [...new Set((people || []).filter((p) => p.full_name && holdMode(p.title, role.key, role.label) === 'main').map((p) => p.full_name))];
  return holders.length === 1 ? { name: holders[0], role: role.label } : null;
}
// A job sentence that starts with a role: "Treasurer to pay the invoice" -> the Treasurer's text is "Treasurer".
export function roleAtStart(sentence, roles) {
  const m = String(sentence || '').trim().match(/^(?:the\s+|our\s+)?([A-Za-z][A-Za-z ]{1,24}?)\s+(?:to|will|should|must)\b/i);
  return m ? m[1] : '';
}

// Fills "Who" on draft rows where the written name or initials fit exactly one person. Others get a short note.
export function resolveWho(rows, people, roles) {
  return (rows || []).map((r) => {
    const written = String(r.fields?.assigned_to || '').trim();
    const sentence = r.fields?.title || r.fields?.description || '';
    if (!written) {
      const hit = matchRole(roleAtStart(sentence, roles), people, roles);
      return hit ? { ...r, fields: { ...r.fields, assigned_to: hit.name }, notes: [...(r.notes || []), `Who: ${hit.role} (${hit.name}).`] } : r;
    }
    const name = matchPerson(written, people);
    if (name) return { ...r, fields: { ...r.fields, assigned_to: name } };
    const hit = matchRole(written, people, roles);
    if (hit) return { ...r, fields: { ...r.fields, assigned_to: hit.name }, notes: [...(r.notes || []), `Who: ${hit.role} (${hit.name}).`] };
    return { ...r, notes: [...(r.notes || []), `Who: “${written}” is not clear. Please pick.`] };
  });
}
