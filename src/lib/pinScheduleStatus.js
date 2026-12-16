// Service status of a Building Plan pin, read from the marae's Maintenance Schedule.
// Dates are never typed on the pin: the pin only shows what the schedule already holds.
// Only equipment that is serviced on a cycle gets a status. Pure, so it is easy to test.
import { assetServiceStatus } from './planAssetStatus';

const MATCH = {
  fire_extinguisher: /extinguisher/i,
  fire_alarm: /fire alarm/i,
  first_aid: /first aid kit/i,
  generator: /generator/i,
  defibrillator: /defibrillator|\bAED\b/i,
};

export function scheduleItemFor(pinType, items) {
  const re = MATCH[pinType];
  if (!re) return null;
  const hits = (items || []).filter(i => i && i.name && !i.not_applicable_at && re.test(i.name));
  if (hits.length === 0) return null;
  return hits.find(i => i.category === 'emergency_preparedness') || hits[0];
}

export function pinScheduleStatus(pinType, items, today = new Date()) {
  const item = scheduleItemFor(pinType, items);
  if (!item) return null;
  if (!item.due_date) return { status: 'none', name: item.name };
  const s = assetServiceStatus('x', [{ asset_id: 'x', due_date: item.due_date }], today);
  return { status: s.status, due: item.due_date, name: item.name };
}

export function scheduleStatusText(s) {
  if (!s) return '';
  if (s.status === 'none') return 'No date yet';
  const d = new Date(s.due + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
  if (s.status === 'overdue') return `Overdue since ${d}`;
  return `Next due ${d}`;
}
