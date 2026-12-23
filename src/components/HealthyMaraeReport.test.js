jest.mock('../lib/supabase', () => ({ supabase: {} }));
import { buildAreas } from './HealthyMaraeReport';

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('overdue item makes its area red, others stay green', () => {
  const a = buildAreas([
    { id: 1, name: 'Evacuation practice', category: 'civil_defence', due_date: day(-5) },
    { id: 2, name: 'Insurance renewal', category: 'insurance', due_date: day(200) },
  ]);
  expect(a.find(x => x.key === 'Emergency and resilience').light).toBe('red');
  expect(a.find(x => x.key === 'Financial and organisational management').light).toBe('green');
});

test('due within 30 days is orange; not checked is grey; not applicable is hidden', () => {
  const a = buildAreas([
    { id: 1, name: 'A', category: 'building', due_date: day(10) },
    { id: 2, name: 'B', category: 'health_safety' },
    { id: 3, name: 'C', category: 'water', due_date: day(-9), not_applicable_at: '2026-01-01' },
  ]);
  expect(a.find(x => x.key === 'Buildings, assets and facilities').light).toBe('orange');
  expect(a.find(x => x.key === 'People, health and safety').light).toBe('grey');
  expect(a.find(x => x.key === 'People, health and safety').unchecked).toBe(1);
  expect(a.find(x => x.key === 'People, health and safety').open).toHaveLength(0);
  expect(a.find(x => x.key === 'Drinking water')).toBeUndefined();
});

test('items are placed in the Framework areas', () => {
  const { areaFor } = require('./HealthyMaraeReport');
  expect(areaFor({ category: 'civil_defence', name: 'x' })).toBe('Emergency and resilience');
  expect(areaFor({ category: 'health_safety', name: 'x' })).toBe('People, health and safety');
  expect(areaFor({ category: 'other', name: 'Have we filed our charities annual return and performance report?' })).toBe('Financial and organisational management');
  expect(areaFor({ category: 'other', name: 'Have we notified Charities Services of any changes?' })).toBe('Governance and accountability');
  expect(areaFor({ category: 'other', name: 'DEMO - Marae Van (Toyota Hiace)' })).toBe('Buildings, assets and facilities');
  expect(areaFor({ category: 'other', name: 'Are our trustee records backed up?' })).toBe('Information, privacy and continuity');
  expect(areaFor({ category: 'other', name: 'something new' })).toBe('Other');
});

describe('not checked list', () => {
  it('lists the not-checked item names, sorted', () => {
    const a = buildAreas([
      { id: 1, name: 'Zebra check', category: 'trustee' },
      { id: 2, name: 'Alpha check', category: 'trustee' },
    ]);
    expect(a[0].uncheckedNames).toEqual(['Alpha check', 'Zebra check']);
  });
});

describe('owner', () => {
  it('carries the owner name onto overdue rows', () => {
    const a = buildAreas([{ id: 1, name: 'Fire warden', category: 'health_safety', due_date: '2020-01-01', last_checked_date: '2019-01-01', responsible_name: 'Aroha' }]);
    expect(a[0].open[0].owner).toBe('Aroha');
  });
});

describe('owner picker', () => {
  it('only items without an owner need one', () => {
    const a = buildAreas([
      { id: 1, name: 'A', category: 'health_safety', due_date: '2020-01-01', last_checked_date: '2019-01-01', responsible_name: 'Aroha' },
      { id: 2, name: 'B', category: 'health_safety', due_date: '2020-01-01', last_checked_date: '2019-01-01' },
    ]);
    expect(a[0].open.filter(r => !r.owner).map(r => r.id)).toEqual([2]);
  });
});
