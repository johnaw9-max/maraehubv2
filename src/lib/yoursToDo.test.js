import { pickYoursToDo } from './yoursToDo';

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const today = day(0);
const tasks = [
  { title: 'Mine overdue', assigned_to: 'Aroha Smith', due_date: day(-5), status: 'open' },
  { title: 'Mine later', assigned_to: ' aroha smith ', due_date: day(60), status: 'open' },
  { title: 'Mine no date', assigned_to: 'Aroha Smith', due_date: null, status: 'open' },
  { title: 'Mine done', assigned_to: 'Aroha Smith', due_date: day(-9), status: 'completed' },
  { title: 'Someone else', assigned_to: 'Tama Jones', due_date: day(-8), status: 'open' },
  { title: 'Step of a workflow', assigned_to: 'Aroha Smith', due_date: day(-8), status: 'open', workflow_instance_id: 'w1' },
  { title: 'No owner', assigned_to: '', due_date: day(-8), status: 'open' },
];
const compliance = [
  { name: 'Fire evacuation scheme', responsible_name: 'Aroha Smith', due_date: day(-2) },
  { name: 'Insurance', responsible_name: 'Aroha Smith', due_date: day(10) },
  { name: 'Far away', responsible_name: 'Aroha Smith', due_date: day(400) },
  { name: 'Not applicable', responsible_name: 'Aroha Smith', due_date: day(-2), not_applicable_at: '2026-12-01' },
  { name: 'Not mine', responsible_name: 'Tama Jones', due_date: day(-2) },
];

describe('pickYoursToDo', () => {
  it('only shows this person\'s open items, overdue first, then soonest due, then no date', () => {
    const r = pickYoursToDo({ tasks, complianceItems: compliance, myName: 'Aroha Smith', today, limit: 10 });
    expect(r.items.map(i => i.name)).toEqual([
      'Mine overdue', 'Fire evacuation scheme', 'Insurance', 'Mine later', 'Mine no date',
    ]);
    expect(r.total).toBe(5);
  });
  it('keeps at most the limit but reports the full count', () => {
    const r = pickYoursToDo({ tasks, complianceItems: compliance, myName: 'Aroha Smith', today, limit: 3 });
    expect(r.items).toHaveLength(3);
    expect(r.total).toBe(5);
  });
  it('shows nothing without a name', () => {
    expect(pickYoursToDo({ tasks, complianceItems: compliance, myName: '', today })).toEqual({ items: [], total: 0 });
  });
  it('is empty when nothing is theirs', () => {
    expect(pickYoursToDo({ tasks, complianceItems: compliance, myName: 'Nobody Here', today }).total).toBe(0);
  });
});
