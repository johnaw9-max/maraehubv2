import { holdMode, titleParts, newCustomRole, buildRoleList as buildList, titleMatchFor, titleWithRole, titleWithoutRole, buildRoleList, nextTrusteeRole, dutiesByRole, addDuty, removeDuty, moveDuty, STARTER_DUTIES, UNASSIGNED } from './roleDuties';

test('the role list uses the Role Setup roles, then Trustee 1 and 2, then the not-given list', () => {
  const roles = buildRoleList([{ role_key: 'secretary', label: 'Secretary' }, { role_key: 'chairperson', label: 'Chairperson' }]);
  expect(roles.map(r => r.label)).toEqual(['Chairperson', 'Secretary', 'Trustee 1', 'Trustee 2', 'Other trustee duties']);
});

test('with no Role Setup roles the three standard roles are shown', () => {
  expect(buildRoleList([]).map(r => r.key)).toEqual(['chairperson', 'secretary', 'treasurer', 'trustee_1', 'trustee_2', UNASSIGNED]);
  expect(buildRoleList(null)).toHaveLength(6);
});

test('a role with nothing saved shows the suggestions, a saved role replaces them', () => {
  const roles = buildRoleList([]);
  const map = dutiesByRole(roles, [{ role_key: 'secretary', duties: ['Just minutes'] }]);
  expect(map.secretary).toEqual(['Just minutes']);
  expect(map.treasurer).toEqual(STARTER_DUTIES.treasurer);
  expect(map[UNASSIGNED]).toContain('Repairs and maintenance');
});

test('suggestions are copied, so changing one never changes the starter list', () => {
  const map = dutiesByRole(buildRoleList([]), []);
  map.secretary.push('Extra');
  expect(STARTER_DUTIES.secretary).not.toContain('Extra');
});

test('moving a duty takes it off one role and puts it on another', () => {
  const map = dutiesByRole(buildRoleList([]), []);
  const r = moveDuty(map, UNASSIGNED, 'trustee_1', 'Repairs and maintenance');
  expect(r.changed).toEqual([UNASSIGNED, 'trustee_1']);
  expect(r.map.trustee_1).toEqual(['Repairs and maintenance']);
  expect(r.map[UNASSIGNED]).not.toContain('Repairs and maintenance');
  expect(map[UNASSIGNED]).toContain('Repairs and maintenance');
});

test('moving to the same role, or a duty that is not there, changes nothing', () => {
  const map = dutiesByRole(buildRoleList([]), []);
  expect(moveDuty(map, 'secretary', 'secretary', 'Hui notices').changed).toEqual([]);
  expect(moveDuty(map, 'secretary', 'treasurer', 'Not a duty').changed).toEqual([]);
});

test('moving a duty the other role already has does not list it twice', () => {
  const map = { a: ['Bookings'], b: ['bookings'] };
  const r = moveDuty(map, 'a', 'b', 'Bookings');
  expect(r.map.a).toEqual([]);
  expect(r.map.b).toEqual(['bookings']);
});

test('adding trims, ignores blanks and repeats, and keeps the length sensible', () => {
  const map = { a: ['One'] };
  expect(addDuty(map, 'a', '  Two  ').map.a).toEqual(['One', 'Two']);
  expect(addDuty(map, 'a', '   ').changed).toEqual([]);
  expect(addDuty(map, 'a', 'one').changed).toEqual([]);
  expect(addDuty(map, 'a', 'x'.repeat(121)).changed).toEqual([]);
  expect(addDuty(map, 'missing', 'Two').changed).toEqual([]);
});

test('removing takes the duty off only that role', () => {
  const map = { a: ['One', 'Two'], b: ['Two'] };
  const r = removeDuty(map, 'a', 'Two');
  expect(r.map.a).toEqual(['One']);
  expect(r.map.b).toEqual(['Two']);
  expect(removeDuty(map, 'a', 'Nope').changed).toEqual([]);
});

test('trustees added earlier are kept, in number order, and the next one is offered', () => {
  const roles = buildRoleList([], ['trustee_4', 'trustee_3', 'secretary', 'trustee_99']);
  expect(roles.map(r => r.label)).toEqual(['Chairperson', 'Secretary', 'Treasurer', 'Trustee 1', 'Trustee 2', 'Trustee 3', 'Trustee 4', 'Other trustee duties']);
  expect(nextTrusteeRole(roles)).toEqual({ key: 'trustee_5', label: 'Trustee 5' });
  expect(nextTrusteeRole(buildRoleList([]))).toEqual({ key: 'trustee_3', label: 'Trustee 3' });
});

test('there is a limit of ten trustees', () => {
  const keys = Array.from({ length: 10 }, (_, i) => `trustee_${i + 1}`);
  expect(nextTrusteeRole(buildRoleList([], keys))).toBeNull();
});

test('a role is added to a title and taken off it without losing the other roles', () => {
  expect(titleWithRole('', 'secretary', 'Secretary')).toBe('Secretary');
  expect(titleWithRole('Treasurer', 'secretary', 'Secretary')).toBe('Treasurer / Secretary');
  expect(titleWithRole('Secretary', 'secretary', 'Secretary')).toBe('Secretary');
  expect(titleWithoutRole('Secretary', 'secretary')).toBe('');
  expect(titleWithoutRole('Treasurer / Secretary', 'secretary')).toBe('Treasurer');
  expect(titleWithoutRole('Secretary and Treasurer', 'treasurer')).toBe('Secretary');
  expect(titleWithoutRole('Kaumatua', 'secretary')).toBe('Kaumatua');
});

test('Trustee 1, 2 and 3 are matched by their own number, not by Trustee 10', () => {
  expect(titleMatchFor('trustee_1').test('Trustee 1')).toBe(true);
  expect(titleMatchFor('trustee_1').test('Trustee 10')).toBe(false);
  expect(titleMatchFor('trustee_2').test('Secretary / Trustee 2')).toBe(true);
  expect(titleMatchFor('unassigned')).toBeNull();
  expect(titleWithRole('Secretary', 'trustee_1', 'Trustee 1')).toBe('Secretary / Trustee 1');
  expect(titleWithoutRole('Secretary / Trustee 1', 'trustee_1')).toBe('Secretary');
});

test('your own roles get a key and a title match, and repeated names are refused', () => {
  const roles = buildList([], [], [{ key: 'custom_health_and_safety', label: 'Health and safety' }]);
  expect(roles.map(r => r.key)).toEqual(['chairperson', 'secretary', 'treasurer', 'trustee_1', 'trustee_2', 'custom_health_and_safety', 'unassigned']);
  expect(newCustomRole('Health and safety', roles)).toBeNull();
  expect(newCustomRole('  ', roles)).toBeNull();
  expect(newCustomRole('Kaumātua liaison (urupā)', roles)).toEqual({ key: 'custom_kaumatua_liaison_urupa', label: 'Kaumātua liaison (urupā)' });
  expect(titleMatchFor('custom_health_and_safety', 'Health and safety').test('Trustee / health and safety')).toBe(true);
  expect(titleMatchFor('custom_x', '')).toBeNull();
  expect(titleWithRole('Trustee', 'custom_health_and_safety', 'Health and safety')).toBe('Trustee / Health and safety');
  expect(titleWithoutRole('Trustee / Health and safety', 'custom_health_and_safety', 'Health and safety')).toBe('Trustee');
});

test('main and backup are told apart on a title, and "Health and safety" is not split at "and"', () => {
  expect(holdMode('Chairperson', 'chairperson', 'Chairperson')).toBe('main');
  expect(holdMode('Chairperson (backup)', 'chairperson', 'Chairperson')).toBe('backup');
  expect(holdMode('Trustee', 'chairperson', 'Chairperson')).toBeNull();
  expect(titleWithRole('Trustee', 'secretary', 'Secretary', 'backup')).toBe('Trustee / Secretary (backup)');
  expect(titleWithoutRole('Secretary / Secretary (backup)', 'secretary', 'Secretary', 'main')).toBe('Secretary (backup)');
  expect(titleWithoutRole('Health and safety / Treasurer', 'treasurer', 'Treasurer')).toBe('Health and safety');
  expect(titleParts('Secretary and Treasurer')).toEqual(['Secretary', 'Treasurer']);
});

test('a Deputy, Vice or Assistant does not hold the office, but the Chairman does', () => {
  expect(holdMode('Deputy Chairman — Wharekai Rebuild / Trustee 3', 'chairperson', 'Chairperson')).toBeNull();
  expect(holdMode('Vice Chairperson', 'chairperson', 'Chairperson')).toBeNull();
  expect(holdMode('Assistant Secretary', 'secretary', 'Secretary')).toBeNull();
  expect(holdMode('Chairman', 'chairperson', 'Chairperson')).toBe('main');
  expect(holdMode('Treasurer / Chairperson (backup)', 'chairperson', 'Chairperson')).toBe('backup');
  expect(holdMode('Deputy Chairman / Chairperson (backup)', 'chairperson', 'Chairperson')).toBe('backup');
  expect(titleWithRole('Deputy Chairman — Wharekai Rebuild / Trustee 3', 'chairperson', 'Chairperson', 'backup')).toBe('Deputy Chairman — Wharekai Rebuild / Trustee 3 / Chairperson (backup)');
  expect(titleWithoutRole('Deputy Chairman / Chairperson (backup)', 'chairperson', 'Chairperson', 'backup')).toBe('Deputy Chairman');
});
