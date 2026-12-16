import { scheduleItemFor, pinScheduleStatus, scheduleStatusText } from './pinScheduleStatus';

const today = new Date(2026, 11, 16);
const items = [
  { name: 'Fire extinguishers — inspected and serviced', category: 'emergency_preparedness', due_date: '2027-10-02' },
  { name: 'Fire alarms — tested and detection confirmed working', category: 'emergency_preparedness', due_date: null },
  { name: 'Generator — tested, fuelled, serviced', category: 'emergency_preparedness', due_date: '2027-03-05' },
  { name: 'First aid kit — stocked and in date', category: 'emergency_preparedness', due_date: '2026-12-01' },
];

test('finds the schedule item for a pin type, and none for shut-offs', () => {
  expect(scheduleItemFor('fire_extinguisher', items).name).toMatch(/extinguishers/);
  expect(scheduleItemFor('gas_shutoff', items)).toBeNull();
  expect(scheduleItemFor('exit', items)).toBeNull();
});

test('ignores items marked not applicable', () => {
  expect(scheduleItemFor('generator', [{ ...items[2], not_applicable_at: '2026-01-01' }])).toBeNull();
});

test('colours: ok, none, overdue, due soon', () => {
  expect(pinScheduleStatus('fire_extinguisher', items, today).status).toBe('ok');
  expect(pinScheduleStatus('fire_alarm', items, today).status).toBe('none');
  expect(pinScheduleStatus('first_aid', items, today).status).toBe('overdue');
  expect(pinScheduleStatus('generator', items, today).status).toBe('ok');
  expect(pinScheduleStatus('generator', [{ ...items[2], due_date: '2026-12-30' }], today).status).toBe('due-soon');
});

test('plain wording', () => {
  expect(scheduleStatusText(pinScheduleStatus('fire_alarm', items, today))).toBe('No date yet');
  expect(scheduleStatusText(pinScheduleStatus('fire_extinguisher', items, today))).toMatch(/^Next due .*2027/);
  expect(scheduleStatusText(pinScheduleStatus('first_aid', items, today))).toMatch(/^Overdue since/);
  expect(scheduleStatusText(null)).toBe('');
});
