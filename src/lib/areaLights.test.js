import { getAreaLights, countLights } from './areaLights';

const day = offset => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

const item = (category, over = {}) => ({ id: Math.random(), category, due_date: day(120), last_checked_date: null, ...over });

describe('getAreaLights', () => {
  test('an overdue item makes its area red', () => {
    const lights = getAreaLights([item('health_safety', { due_date: day(-5) })]);
    expect(lights).toHaveLength(1);
    expect(lights[0].light).toBe('red');
    expect(lights[0].overdue).toHaveLength(1);
  });

  test('an item due in 10 days makes its area orange', () => {
    expect(getAreaLights([item('insurance', { due_date: day(10) })])[0].light).toBe('orange');
  });

  test('red beats orange in the same area', () => {
    const lights = getAreaLights([
      item('building', { due_date: day(10) }),
      item('building', { due_date: day(-1) }),
    ]);
    expect(lights[0].light).toBe('red');
  });

  test('an item far in the future is green', () => {
    expect(getAreaLights([item('water', { due_date: day(120) })])[0].light).toBe('green');
  });

  test('an unchecked item is grey, never green', () => {
    const lights = getAreaLights([item('trustee', { due_date: null, last_checked_date: null })]);
    expect(lights[0].light).toBe('grey');
    expect(lights[0].notChecked).toHaveLength(1);
  });

  test('a checked item with no due date is green', () => {
    expect(getAreaLights([item('trustee', { due_date: null, last_checked_date: day(-3) })])[0].light).toBe('green');
  });

  test('green and unchecked together make the area grey', () => {
    const lights = getAreaLights([
      item('water', { due_date: day(120) }),
      item('water', { due_date: null }),
    ]);
    expect(lights[0].light).toBe('grey');
  });

  test('items marked not applicable are ignored', () => {
    const lights = getAreaLights([item('insurance', { due_date: day(-20), not_applicable_at: '2026-12-01T00:00:00Z' })]);
    expect(lights).toHaveLength(0);
  });

  test('areas with no items are left out', () => {
    const lights = getAreaLights([item('water')]);
    expect(lights.map(l => l.area)).toEqual(['water']);
  });

  test('an unknown category goes into Other', () => {
    expect(getAreaLights([item('weird_thing', { due_date: day(-2) })])[0].area).toBe('other');
  });

  test('red areas come first, then orange, grey, green', () => {
    const lights = getAreaLights([
      item('water', { due_date: day(120) }),
      item('insurance', { due_date: null }),
      item('building', { due_date: day(10) }),
      item('health_safety', { due_date: day(-5) }),
    ]);
    expect(lights.map(l => l.light)).toEqual(['red', 'orange', 'grey', 'green']);
  });

  test('empty or missing input gives no areas', () => {
    expect(getAreaLights([])).toEqual([]);
    expect(getAreaLights(undefined)).toEqual([]);
  });
});

describe('countLights', () => {
  test('counts each light', () => {
    const lights = getAreaLights([
      item('health_safety', { due_date: day(-5) }),
      item('building', { due_date: day(10) }),
      item('water', { due_date: day(120) }),
      item('insurance', { due_date: day(120) }),
    ]);
    expect(countLights(lights)).toEqual({ red: 1, orange: 1, grey: 0, green: 2 });
  });
});
