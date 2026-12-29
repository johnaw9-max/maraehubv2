import { jobGivenSubject, jobGivenBody, jobTextMessage, emailJobGiven } from './jobEmail';

jest.mock('./supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: [{ full_name: 'Maude Maxwell', email: 'maude@example.com', title: 'Secretary' }] }) }) }) } }));
jest.mock('./notify', () => ({ sendNotification: jest.fn(() => Promise.resolve()), getEmailByName: jest.fn(() => Promise.resolve('hana@example.com')) }));
const notify = require('./notify');

const job = { title: 'ACTION: Get two quotes for the heat pump', assigned_to: 'Hana Smith', due_date: '2027-02-05' };

// Create React App resets mocks before each test, so set them up here.
beforeEach(() => {
  notify.sendNotification.mockImplementation(() => Promise.resolve());
  notify.getEmailByName.mockImplementation(() => Promise.resolve('hana@example.com'));
});
afterEach(() => { delete process.env.REACT_APP_JOB_EMAIL; });

test('subject and body are short and plain, and name the job, the date and the way to say done', () => {
  expect(jobGivenSubject(job)).toBe('A job for you: Get two quotes for the heat pump');
  const body = jobGivenBody(job, { appUrl: 'https://x.example', helper: { name: 'Maude Maxwell', email: 'maude@example.com' } });
  expect(body).toContain('Tēnā koe Hana,');
  expect(body).toContain('Job: Get two quotes for the heat pump');
  expect(body).toContain('Due: 5 February 2027');
  expect(body).toContain('Done? Open MaraeHub and tick it: https://x.example');
  expect(body).toContain("Can't do it? Tell Maude Maxwell: mailto:maude@example.com?subject=");
  expect(body).toContain('Need help? Tell Maude Maxwell: mailto:maude@example.com?subject=');
  expect(body.length).toBeLessThan(700);
});

test('with no secretary address the email still says who to tell, with no broken link', () => {
  const body = jobGivenBody({ ...job, due_date: null }, { appUrl: 'https://x.example', helper: null });
  expect(body).toContain('Due: no date yet');
  expect(body).toContain("Can't do it, or need help? Tell the secretary.");
  expect(body).not.toContain('mailto:');
});

test('the text message is one short line', () => {
  const t = jobTextMessage(job, { appUrl: 'https://x.example' });
  expect(t).toContain('Kia ora Hana, a job for you: Get two quotes for the heat pump.');
  expect(t).toContain('Due: 5 February 2027.');
  expect(t).not.toContain('\n');
});

test('nothing is sent when the app has not switched it on', async () => {
  expect(await emailJobGiven(job)).toBe(false);
  expect(notify.sendNotification).not.toHaveBeenCalled();
});

test('when switched on, it emails the person once, and never without a name or an address', async () => {
  process.env.REACT_APP_JOB_EMAIL = 'on';
  expect(await emailJobGiven({ ...job, assigned_to: '' })).toBe(false);
  notify.getEmailByName.mockResolvedValueOnce(null);
  expect(await emailJobGiven(job)).toBe(false);
  expect(notify.sendNotification).not.toHaveBeenCalled();
  expect(await emailJobGiven(job)).toBe(true);
  expect(notify.sendNotification).toHaveBeenCalledTimes(1);
  const [to, subject, body] = notify.sendNotification.mock.calls[0];
  expect(to).toBe('hana@example.com');
  expect(subject).toContain('A job for you');
  expect(body).toContain('maude@example.com');
});

test('one email per person for several jobs, and none for someone who turned it off', async () => {
  process.env.REACT_APP_JOB_EMAIL = 'on';
  const { emailJobsGiven, groupByPerson, jobsGivenBody } = require('./jobEmail');
  const jobs = [
    { assigned_to: 'Hana Smith', title: 'ACTION: Get quotes', due_date: '2027-01-20' },
    { assigned_to: ' hana  smith ', title: 'Send report', due_date: '2027-01-25' },
  ];
  expect(groupByPerson(jobs)).toHaveLength(1);
  const body = jobsGivenBody(groupByPerson(jobs)[0], { appUrl: 'x' });
  expect(body).toContain('Get quotes');
  expect(body).toContain('Send report');
  expect(body).toContain('turn off My Jobs Email');
  expect(await emailJobsGiven(jobs)).toBe(1);
  expect(notify.sendNotification).toHaveBeenCalledTimes(1);
});
