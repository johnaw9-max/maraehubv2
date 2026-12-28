import { RECORD_JOBS, SECRETARY_JOB_SENTENCES, draftRecordRows, recordsToSave, nounFor } from './secretaryRecords';

const item = (fields, quote = 'q') => ({ fields, notes: [], quote });

describe('secretary records', () => {
  it('lists every job in plain words for the "It can" line', () => {
    expect(SECRETARY_JOB_SENTENCES).toHaveLength(5 + Object.keys(RECORD_JOBS).length);
    expect(SECRETARY_JOB_SENTENCES[0]).toMatch(/meeting dates/);
  });

  it('each job saves to exactly one table of its own', () => {
    expect(Object.fromEntries(Object.entries(RECORD_JOBS).map(([k, v]) => [k, v.table]))).toEqual({
      blocked_dates: 'blocked_dates', contacts: 'contacts', contractors: 'contractors', grants: 'grants', tasks: 'tasks',
      assets: 'assets', interest_register: 'interest_register', goals: 'goals', risks: 'risk_register',
    });
  });

  it('blocked dates: end defaults to start, reason defaults to Blocked', () => {
    const rows = draftRecordRows('blocked_dates', [item({ from_date: '2027-12-25', to_date: '2027-12-25' }), item({ from_date: '2027-01-10', to_date: '2027-01-14', reason: 'renovations' })], []);
    expect(recordsToSave('blocked_dates', rows, [])).toEqual([
      { from_date: '2027-12-25', to_date: '2027-12-25', reason: 'Blocked' },
      { from_date: '2027-01-10', to_date: '2027-01-14', reason: 'renovations' },
    ]);
  });

  it('contacts: only what was read, empty fields become null', () => {
    const rows = draftRecordRows('contacts', [item({ full_name: 'Hana Smith', phone: '021 123 4567' })], []);
    expect(recordsToSave('contacts', rows, [])).toEqual([{ full_name: 'Hana Smith', phone: '021 123 4567', email: null, notes: null }]);
  });

  it('contractors: trade defaults to Other when not read', () => {
    const rows = draftRecordRows('contractors', [item({ name: 'Rangi Plumbing', trade: 'Plumber' }), item({ name: 'Ace Services' })], []);
    expect(recordsToSave('contractors', rows, []).map((r) => r.trade)).toEqual(['Plumber', 'Other']);
  });

  it('grants: amount is a number, status starts as researching', () => {
    const rows = draftRecordRows('grants', [item({ name: 'Lotteries', amount: '25000', deadline: '2027-03-01' })], []);
    expect(recordsToSave('grants', rows, [])).toEqual([
      { name: 'Lotteries', funder: null, amount: 25000, deadline: '2027-03-01', notes: null, category: 'Other', status: 'researching' },
    ]);
  });

  it('tasks: open, priority Medium unless read, who and by when kept', () => {
    const rows = draftRecordRows('tasks', [item({ title: 'Book the van', assigned_to: 'Hana', due_date: '2027-03-05' })], []);
    expect(recordsToSave('tasks', rows, [])).toEqual([
      { title: 'Book the van', description: '', assigned_to: 'Hana', due_date: '2027-03-05', priority: 'Medium', status: 'open' },
    ]);
  });

  it('something already there starts unticked and is not saved again', () => {
    const rows = draftRecordRows('contacts', [item({ full_name: 'Hana Smith', phone: '021 123 4567' })], [{ full_name: 'hana smith', phone: '(021) 123-4567' }]);
    expect(rows[0]).toMatchObject({ exists: true, tick: false });
    rows[0].tick = true;
    expect(recordsToSave('contacts', rows, [{ full_name: 'hana smith', phone: '(021) 123-4567' }])).toEqual([]);
  });

  it('a finished task does not block adding the same job again', () => {
    const rows = draftRecordRows('tasks', [item({ title: 'Book the van', due_date: '2027-03-05' })], [{ title: 'Book the van', due_date: '2027-03-05', status: 'completed' }]);
    expect(rows[0].exists).toBe(false);
  });

  it('a row missing its required field, or with a bad date, or unticked, is not saved; the same row twice is saved once', () => {
    const rows = draftRecordRows('tasks', [item({ title: '' }), item({ title: 'A', due_date: '5/3/2027' }), item({ title: 'B' }), item({ title: 'B' })], []);
    rows[2].tick = true;
    expect(recordsToSave('tasks', rows, []).map((r) => r.title)).toEqual(['B']);
  });

  it('assets: type defaults to Other, no entity is set', () => {
    const rows = draftRecordRows('assets', [item({ name: 'Kitchen fridge', location: 'kitchen' })], []);
    expect(recordsToSave('assets', rows, [])).toEqual([{ name: 'Kitchen fridge', category: 'Other', location: 'kitchen', notes: null }]);
  });

  it('interest register: only what was read, status left to the app default', () => {
    const rows = draftRecordRows('interest_register', [item({ trustee_name: 'Rangi Ngata', nature_of_interest: 'brother owns the roofing company' })], []);
    expect(recordsToSave('interest_register', rows, [])).toEqual([
      { trustee_name: 'Rangi Ngata', nature_of_interest: 'brother owns the roofing company', related_matter: null, date_declared: null },
    ]);
  });

  it('goals: focus area starts as General and the AI never picks it', () => {
    const rows = draftRecordRows('goals', [item({ name: 'Fix the roof', focus_area: 'Cultural' })], []);
    expect(rows[0].fields.focus_area).toBe('General');
    expect(recordsToSave('goals', rows, [])[0]).toMatchObject({ name: 'Fix the roof', focus_area: 'General', status: 'not_started', progress: 0 });
  });

  it('risks: the Secretary never rates; a row stays unsaved until a trustee chooses both levels', () => {
    const rows = draftRecordRows('risks', [item({ risk_description: 'Fire in the kitchen', likelihood: 'High', consequence: 'High' })], []);
    expect(rows[0].fields.likelihood).toBe('');
    expect(recordsToSave('risks', rows, [])).toEqual([]);
    rows[0].fields.likelihood = 'Medium';
    rows[0].fields.consequence = 'High';
    expect(recordsToSave('risks', rows, [])[0]).toMatchObject({ risk_description: 'Fire in the kitchen', likelihood: 'Medium', consequence: 'High', risk_rating: 'High', status: 'Open' });
  });

  it('plural and single words', () => {
    expect(nounFor('contacts', 1)).toBe('contact');
    expect(nounFor('contacts', 3)).toBe('contacts');
  });
});
