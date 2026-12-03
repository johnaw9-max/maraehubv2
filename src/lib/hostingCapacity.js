// Hosting capacity: the few numbers a trustee gives Civil Defence when asked
// "can the marae host?". Pure helpers only, so they are easy to test.
//
// No figure here is a legal requirement or a safety standard. The numbers are
// whatever the trustees enter. Framework 4.2 treats an emergency plan as good
// practice, not a duty, so nothing in this file claims otherwise.

export const CAPACITY_FIELDS = [
  { key: 'capacity_sleep_people', label: 'People we can sleep', unit: 'people', help: 'Bedding spaces that could really be set up in the wharenui and other buildings.' },
  { key: 'capacity_seated_meal_people', label: 'People we can seat for a meal', unit: 'people', help: 'Seated at the same time in the wharekai.' },
  { key: 'capacity_toilets', label: 'Toilets in working order', unit: 'toilets', help: '' },
  { key: 'capacity_water_litres', label: 'Drinking water stored', unit: 'litres', help: 'Only water kept for drinking, in tanks or containers.' },
  { key: 'capacity_generator_hours', label: 'Backup power on the fuel we hold', unit: 'hours', help: 'How long the generator can run on the fuel you have now.' },
];

export const CAPACITY_COLUMNS = [
  ...CAPACITY_FIELDS.map(f => f.key),
  'capacity_notes',
  'capacity_confirmed_on',
];

export const MAX_COUNT = 100000;
const STALE_AFTER_DAYS = 365;

// '' -> null (not recorded). A whole number from 0 to MAX_COUNT -> that number.
// Anything else (negative, decimal, text, too big) -> NaN, so the caller can
// refuse to save instead of storing a guess.
export function parseCount(value) {
  const s = String(value ?? '').trim();
  if (s === '') return null;
  if (!/^\d+$/.test(s)) return NaN;
  const n = Number(s);
  return n <= MAX_COUNT ? n : NaN;
}

// Days the stored water lasts for a given number of people at a given daily
// amount each. Rounded DOWN to one decimal so it never promises more than
// there is. The daily amount is the trustees' own planning figure: the
// Civil Defence readiness page gives none, so none is suggested here.
export function waterDays(litres, people, litresPerPersonPerDay) {
  const l = Number(litres);
  const p = Number(people);
  const d = Number(litresPerPersonPerDay);
  if (![l, p, d].every(n => Number.isFinite(n) && n > 0)) return null;
  return Math.floor((l / (p * d)) * 10) / 10;
}

function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

// What has been recorded, and whether it needs another look.
export function capacityStatus(row, todayIso) {
  const r = row || {};
  const recorded = CAPACITY_FIELDS.filter(f => r[f.key] != null).length;
  const confirmedOn = r.capacity_confirmed_on || null;
  const age = confirmedOn ? daysBetween(confirmedOn, todayIso) : null;
  const stale = recorded > 0 && (confirmedOn == null || (age != null && age > STALE_AFTER_DAYS));
  return { recorded, total: CAPACITY_FIELDS.length, confirmedOn, ageDays: age, stale };
}

// [{ label, value }] for printing. value is null when not recorded.
export function capacityRows(row) {
  const r = row || {};
  return CAPACITY_FIELDS.map(f => ({
    label: f.label,
    value: r[f.key] != null ? `${Number(r[f.key]).toLocaleString('en-NZ')} ${f.unit}` : null,
  }));
}
