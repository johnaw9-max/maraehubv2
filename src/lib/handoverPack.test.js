import { buildHandoverPack, handoverPackToText, sameName } from './handoverPack';

const base = { maraeName: 'Test Marae', role: 'Secretary', person: 'Aroha Test', today: '2027-01-20' };
const sec = (p, h) => p.sections.find(s => s.heading === h);

test('names match when equal, or first name plus the same last initial', () => {
  expect(sameName('Aroha Test', 'aroha test')).toBe(true);
  expect(sameName('John W', 'John Williams')).toBe(true);
  expect(sameName('John', 'John Williams')).toBe(true);
  expect(sameName('John Williams', 'John Wilson')).toBe(false);
  expect(sameName('Aroha Test', 'Mere Test')).toBe(false);
  expect(sameName('', 'Mere Test')).toBe(false);
});

test('an empty marae still gets a pack and says what is missing', () => {
  const p = buildHandoverPack({ ...base });
  const text = handoverPackToText(p);
  expect(text).toContain('Test Marae – Secretary handover');
  expect(text).toContain('No role note written yet');
  expect(text).toContain('Nothing found under this name');
  expect(text).toContain('open jobs, maintenance and compliance jobs, projects, grants, risks, goals');
  expect(text).toContain('whatever the role');
  expect(text).not.toContain('None found under this name.');
});

test('what the role looks after comes first, then the role note answers, one line each', () => {
  const p = buildHandoverPack({ ...base, duties: ['Minutes and agendas', 'Hui notices'], note: { what_it_does: 'Minutes\nAgenda', who_to_ask: 'The chair' } });
  expect(sec(p, 'What this role looks after').lines).toEqual(['Minutes and agendas', 'Hui notices']);
  expect(p.sections[0].heading).toBe('What this role looks after');
  expect(sec(p, 'What does this job involve?').lines).toEqual(['Minutes', 'Agenda']);
  expect(sec(p, 'Where are the things I need?').lines).toEqual([]);
  expect(sec(p, 'Who can I ask?').lines).toEqual(['The chair']);
});

test('a role with no duties listed says so', () => {
  expect(handoverPackToText(buildHandoverPack({ ...base }))).toContain('Nothing listed yet.');
});

test('only open items with this name are included, soonest first, overdue marked', () => {
  const p = buildHandoverPack({
    ...base,
    actions: [
      { description: 'Send minutes', assigned_to: 'Aroha Test', status: 'Open', due_date: '2027-02-10' },
      { description: 'Old job', assigned_to: 'Aroha Test', status: 'Open', due_date: '2027-01-01' },
      { description: 'Done job', assigned_to: 'Aroha Test', status: 'Completed' },
      { description: 'Someone else', assigned_to: 'Mere Test', status: 'Open' },
    ],
    tasks: [
      { title: 'Book hall', assigned_to: 'Aroha', status: 'open', due_date: '2027-03-01' },
      { title: 'Finished task', assigned_to: 'Aroha Test', status: 'completed' },
    ],
  });
  const lines = sec(p, 'Open jobs with this name on them').lines;
  expect(lines).toHaveLength(3);
  expect(lines[0]).toContain('Old job');
  expect(lines[0]).toContain('overdue');
  expect(lines[1]).toContain('Send minutes');
  expect(lines[2]).toContain('Book hall');
});

test('maintenance, projects, grants, risks and goals are matched on their own owner field', () => {
  const p = buildHandoverPack({
    ...base,
    jobs: [
      { name: 'Roof check', responsible_name: 'Aroha Test', due_date: '2027-04-01' },
      { name: 'Not for us', responsible_name: 'Aroha Test', due_date: '2027-04-01', not_applicable_at: '2026-01-01' },
    ],
    projects: [{ name: 'New kitchen', lead: 'Aroha Test', status: 'active' }, { name: 'Done one', lead: 'Aroha Test', status: 'completed' }],
    grants: [{ name: 'Lotteries', funder: 'DIA', owner: 'Aroha Test', status: 'researching' }, { name: 'Won', owner: 'Aroha Test', status: 'approved' }],
    risks: [{ risk_description: 'Roof leaks', owner: 'Aroha Test', status: 'Open' }, { risk_description: 'Closed one', owner: 'Aroha Test', status: 'Closed' }],
    goals: [{ name: 'Sign the charter', responsible_name: 'Aroha Test', status: 'in_progress' }, { name: 'Done goal', responsible_name: 'Aroha Test', status: 'completed' }],
  });
  expect(sec(p, 'Maintenance and compliance jobs with this name').lines).toHaveLength(1);
  expect(sec(p, 'Projects').lines[0]).toContain('New kitchen');
  expect(sec(p, 'Grants').lines).toEqual(['Lotteries (DIA), researching']);
  expect(sec(p, 'Risks').lines).toEqual(['Roof leaks']);
  expect(sec(p, 'Goals').lines).toEqual(['Sign the charter']);
});

test('open jobs with no name on them are listed so the gap shows', () => {
  const p = buildHandoverPack({
    ...base,
    actions: [{ description: 'A', status: 'Open' }, { description: 'B', assigned_to: ' ', status: 'Open' }, { description: 'C', assigned_to: 'Mere', status: 'Open' }],
  });
  expect(sec(p, 'Open jobs with no name on them').lines).toEqual(['A, no date yet', 'B, no date yet']);
});

test('long lists are capped and point to the right place', () => {
  const actions = Array.from({ length: 13 }, (_, i) => ({ description: `Job ${i}`, assigned_to: 'Aroha Test', status: 'Open' }));
  const lines = sec(buildHandoverPack({ ...base, actions }), 'Open jobs with this name on them').lines;
  expect(lines).toHaveLength(11);
  expect(lines[10]).toBe('…and 3 more (see the Actions tab)');
});

test('no name given says so instead of listing everything', () => {
  const p = buildHandoverPack({ ...base, person: '', actions: [{ description: 'A', assigned_to: 'Mere', status: 'Open' }] });
  expect(sec(p, 'Jobs with a name on them').lines).toEqual([]);
  expect(handoverPackToText(p)).toContain('No name given.');
  expect(handoverPackToText(p)).not.toContain('A, due');
});

test('incidents and service reminders with the name on them are listed, and left out when there are none', () => {
  const base = { maraeName: 'M', role: 'Trustee 1', person: 'John Williams', today: '2026-12-25' };
  const withThem = buildHandoverPack({
    ...base,
    incidents: [{ title: 'Slip in wharekai', responsible_name: 'John W', resolved: false, follow_up_date: '2027-01-10' }, { title: 'Old', responsible_name: 'John W', resolved: true }],
    reminders: [{ type: 'Fire extinguisher service', owner: 'John Williams', due_date: '2027-02-01' }, { type: 'Other', owner: 'Someone Else', due_date: '2027-02-01' }],
  });
  const text = handoverPackToText(withThem);
  expect(text).toContain('Incidents to follow up');
  expect(text).toContain('Slip in wharekai');
  expect(text).not.toContain('Old');
  expect(text).toContain('Fire extinguisher service');
  expect(text).not.toContain('Other,');
  const without = handoverPackToText(buildHandoverPack(base));
  expect(without).not.toContain('Incidents to follow up');
  expect(without).not.toContain('Service reminders');
});

test('with no role note written, one line says so instead of five empty questions', () => {
  const text = handoverPackToText(buildHandoverPack({ maraeName: 'M', role: 'Secretary', person: 'A B', today: '2026-12-25' }));
  expect(text).toContain('No role note written yet');
  expect(text).not.toContain('What does this job involve?');
  const some = handoverPackToText(buildHandoverPack({ maraeName: 'M', role: 'Secretary', person: 'A B', today: '2026-12-25', note: { who_to_ask: 'The chair' } }));
  expect(some).toContain('Who can I ask?');
  expect(some).toContain('Not written yet.');
});

test('decisions the person is involved in are listed, and left out when there are none', () => {
  const base2 = { maraeName: 'M', role: 'Secretary', person: 'A B', today: '2026-12-25' };
  const text = handoverPackToText(buildHandoverPack({ ...base2, decisions: [{ resolution_number: 'R-1', description: 'Approve the roof quote', date_passed: '2026-11-02', status: 'Active' }] }));
  expect(text).toContain('Decisions this person is involved in');
  expect(text).toContain('R-1 · Approve the roof quote – passed 2 November 2026 (Active)');
  expect(handoverPackToText(buildHandoverPack(base2))).not.toContain('Decisions this person');
});
