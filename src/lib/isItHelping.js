// Founder page: the "Is it helping?" card. Counts only, no names. Pure helpers so the wording is tested.
const DAY = 24 * 60 * 60 * 1000;
export const STALE_AFTER_DAYS = 9; // the count runs weekly; more than 9 days old means it was missed

export function pct(part, whole) {
  const w = Number(whole) || 0;
  return w > 0 ? Math.round(((Number(part) || 0) / w) * 100) : null;
}

// Christmas and New Year weeks are quiet: 20 Dec to 10 Jan.
export function isHolidayPeriod(date = new Date()) {
  const m = date.getMonth(), d = date.getDate();
  return (m === 11 && d >= 20) || (m === 0 && d <= 10);
}

export function countAge(lastCounted, now = new Date()) {
  if (!lastCounted) return null;
  const t = new Date(lastCounted).getTime();
  return Number.isFinite(t) ? Math.floor((now.getTime() - t) / DAY) : null;
}

export function summarise(data, now = new Date()) {
  if (!data || !data.now) return null;
  const n = data.now;
  const age = countAge(data.last_counted, now);
  const stale = age === null || age > STALE_AFTER_DAYS;
  const ownerPct = pct(n.with_owner, n.items_total);
  const datePct = pct(n.with_date, n.items_total);
  const prev = data.previous && typeof data.previous.overdue === 'number' ? data.previous : null;
  const overdueChange = prev ? n.overdue - prev.overdue : null;
  const base = data.baseline || null;
  let worst;
  if (stale) worst = 'Weekly count is late';
  else if (n.overdue > 0) worst = `${n.overdue} overdue`;
  else if (ownerPct !== null && ownerPct < 50) worst = `${ownerPct}% have an owner`;
  else worst = 'Counts are up to date';
  return { n, age, stale, ownerPct, datePct, overdueChange, base, worst, holiday: isHolidayPeriod(now) };
}
