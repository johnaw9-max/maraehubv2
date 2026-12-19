jest.mock('../lib/supabase', () => ({ supabase: {} }));
import { buildAreas } from './HealthyMaraeReport';

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('overdue item makes its area red, others stay green', () => {
  const a = buildAreas([
    { id: 1, name: 'Evacuation practice', category: 'fire', due_date: day(-5) },
    { id: 2, name: 'Insurance renewal', category: 'insurance', due_date: day(200) },
  ]);
  expect(a.find(x => x.key === 'fire').light).toBe('red');
  expect(a.find(x => x.key === 'insurance').light).toBe('green');
});

test('due within 30 days is orange; not checked is grey; not applicable is hidden', () => {
  const a = buildAreas([
    { id: 1, name: 'A', category: 'a', due_date: day(10) },
    { id: 2, name: 'B', category: 'b' },
    { id: 3, name: 'C', category: 'c', due_date: day(-9), not_applicable_at: '2026-01-01' },
  ]);
  expect(a.find(x => x.key === 'a').light).toBe('orange');
  expect(a.find(x => x.key === 'b').light).toBe('grey');
  expect(a.find(x => x.key === 'b').unchecked).toBe(1);
  expect(a.find(x => x.key === 'b').open).toHaveLength(0);
  expect(a.find(x => x.key === 'c')).toBeUndefined();
});
