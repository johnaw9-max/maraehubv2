import { parseCount, waterDays, capacityStatus, capacityRows, CAPACITY_FIELDS } from './hostingCapacity';

describe('parseCount', () => {
  test('empty means not recorded', () => {
    expect(parseCount('')).toBeNull();
    expect(parseCount('   ')).toBeNull();
    expect(parseCount(undefined)).toBeNull();
  });
  test('whole numbers are kept, including zero', () => {
    expect(parseCount('40')).toBe(40);
    expect(parseCount(' 0 ')).toBe(0);
    expect(parseCount('100000')).toBe(100000);
  });
  test('negative, decimal, text and huge values are refused', () => {
    ['-1', '2.5', '12 people', 'abc', '100001', '1e3'].forEach(v => {
      expect(Number.isNaN(parseCount(v))).toBe(true);
    });
  });
});

describe('waterDays', () => {
  test('rounds down so it never promises more than there is', () => {
    expect(waterDays(1000, 30, 3)).toBe(11.1); // 11.11...
    expect(waterDays(900, 30, 3)).toBe(10);
  });
  test('needs all three numbers above zero', () => {
    expect(waterDays(0, 30, 3)).toBeNull();
    expect(waterDays(1000, 0, 3)).toBeNull();
    expect(waterDays(1000, 30, '')).toBeNull();
    expect(waterDays(null, 30, 3)).toBeNull();
    expect(waterDays(1000, -5, 3)).toBeNull();
  });
});

describe('capacityStatus', () => {
  const today = '2026-12-03';
  test('nothing recorded is not stale, just empty', () => {
    expect(capacityStatus({}, today)).toMatchObject({ recorded: 0, stale: false });
    expect(capacityStatus(null, today).recorded).toBe(0);
  });
  test('recorded and confirmed this year is fresh', () => {
    const s = capacityStatus({ capacity_sleep_people: 60, capacity_confirmed_on: '2026-06-01' }, today);
    expect(s).toMatchObject({ recorded: 1, stale: false });
  });
  test('confirmed over a year ago is stale', () => {
    const s = capacityStatus({ capacity_sleep_people: 60, capacity_confirmed_on: '2025-11-01' }, today);
    expect(s.stale).toBe(true);
  });
  test('numbers with no confirmed date are stale', () => {
    expect(capacityStatus({ capacity_toilets: 4 }, today).stale).toBe(true);
  });
  test('exactly one year is still fresh', () => {
    expect(capacityStatus({ capacity_toilets: 4, capacity_confirmed_on: '2025-12-03' }, today).stale).toBe(false);
  });
});

describe('capacityRows', () => {
  test('lists every field, null when not recorded', () => {
    const rows = capacityRows({ capacity_sleep_people: 60, capacity_water_litres: 5000 });
    expect(rows).toHaveLength(CAPACITY_FIELDS.length);
    expect(rows[0]).toEqual({ label: 'People we can sleep', value: '60 people' });
    expect(rows.find(r => r.label === 'Toilets in working order').value).toBeNull();
    expect(rows.find(r => r.label === 'Drinking water stored').value).toMatch(/litres$/);
  });
});
