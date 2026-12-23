import { pct, isHolidayPeriod, countAge, summarise, STALE_AFTER_DAYS } from './isItHelping';

const now = new Date(2026, 11, 24, 9, 0);
const base = { now: { items_total: 86, with_owner: 6, with_date: 30, overdue: 13, max_owned: 3 },
  baseline: { week_start: '2026-12-21', items_total: 86, with_owner: 6, with_date: 30, overdue: 13 },
  previous: null, last_counted: new Date(2026, 11, 23, 9, 0).toISOString() };

describe('isItHelping', () => {
  it('pct handles zero and rounds', () => { expect(pct(6, 86)).toBe(7); expect(pct(0, 0)).toBeNull(); });
  it('holiday period covers 20 Dec to 10 Jan only', () => {
    expect(isHolidayPeriod(new Date(2026, 11, 19))).toBe(false);
    expect(isHolidayPeriod(new Date(2026, 11, 20))).toBe(true);
    expect(isHolidayPeriod(new Date(2027, 0, 10))).toBe(true);
    expect(isHolidayPeriod(new Date(2027, 0, 11))).toBe(false);
  });
  it('count age and staleness', () => {
    expect(countAge(null, now)).toBeNull();
    expect(summarise({ ...base, last_counted: null }, now).stale).toBe(true);
    const old = new Date(now.getTime() - (STALE_AFTER_DAYS + 1) * 86400000).toISOString();
    expect(summarise({ ...base, last_counted: old }, now).worst).toBe('Weekly count is late');
    expect(summarise(base, now).stale).toBe(false);
  });
  it('worst figure is overdue, then low owner coverage, then up to date', () => {
    expect(summarise(base, now).worst).toBe('13 overdue');
    expect(summarise({ ...base, now: { ...base.now, overdue: 0 } }, now).worst).toBe('7% have an owner');
    expect(summarise({ ...base, now: { ...base.now, overdue: 0, with_owner: 80 } }, now).worst).toBe('Counts are up to date');
  });
  it('overdue change needs an earlier week', () => {
    expect(summarise(base, now).overdueChange).toBeNull();
    expect(summarise({ ...base, previous: { week_start: '2026-12-14', overdue: 10 } }, now).overdueChange).toBe(3);
  });
  it('returns null with no data', () => { expect(summarise(null, now)).toBeNull(); expect(summarise({}, now)).toBeNull(); });
});
