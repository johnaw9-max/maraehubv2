import { getItemComplianceStatus, isNotApplicable } from './complianceStatus';

// One light per area of the marae. Built only from the compliance items the
// marae has already entered. It never says "the marae meets the law" --
// green only means nothing we track in that area is overdue, due soon or
// unchecked.
//
//   red    = something is overdue
//   orange = something is due in the next 30 days
//   grey   = nothing overdue or due soon, but some items are not checked yet
//   green  = every item has a date or a check, and none is overdue or due soon
//
// Areas with no items at all are left out, so the page only shows what the
// marae actually tracks.

export const AREA_ORDER = [
  'emergency_preparedness',
  'health_safety',
  'building',
  'water',
  'insurance',
  'trustee',
  'civil_defence',
  'other',
];

export const AREA_LABEL = {
  emergency_preparedness: 'Emergency plan',
  health_safety: 'Health and safety',
  building: 'Buildings',
  water: 'Water',
  insurance: 'Insurance',
  trustee: 'Trustees and people',
  civil_defence: 'Civil defence',
  other: 'Other',
};

const LIGHT_ORDER = { red: 0, orange: 1, grey: 2, green: 3 };

export function getAreaLights(items) {
  const byArea = {};
  (items || []).forEach(item => {
    if (isNotApplicable(item)) return;
    const area = AREA_ORDER.includes(item.category) ? item.category : 'other';
    (byArea[area] = byArea[area] || []).push(item);
  });

  const lights = AREA_ORDER.filter(area => byArea[area]).map(area => {
    const overdue = [], dueSoon = [], notChecked = [];
    byArea[area].forEach(item => {
      const status = getItemComplianceStatus(item);
      if (status === 'overdue') overdue.push(item);
      else if (status === 'due_soon') dueSoon.push(item);
      else if (status === 'not_set') notChecked.push(item);
    });
    let light = 'green';
    if (overdue.length) light = 'red';
    else if (dueSoon.length) light = 'orange';
    else if (notChecked.length) light = 'grey';
    return { area, label: AREA_LABEL[area], light, overdue, dueSoon, notChecked, total: byArea[area].length };
  });

  // Red first, then orange, grey, green. Same light keeps the fixed area order.
  return lights
    .map((l, i) => ({ l, i }))
    .sort((a, b) => LIGHT_ORDER[a.l.light] - LIGHT_ORDER[b.l.light] || a.i - b.i)
    .map(x => x.l);
}

export function countLights(lights) {
  const counts = { red: 0, orange: 0, grey: 0, green: 0 };
  lights.forEach(l => { counts[l.light] += 1; });
  return counts;
}
