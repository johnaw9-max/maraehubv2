// The email (and text message) a trustee gets when a job is given to them.
// Short and plain. Sent only where the app is switched on with REACT_APP_JOB_EMAIL=on (test app first).
// Bodies are pure functions so they can be tested; emailJobGiven() looks up the address and sends.
import { supabase } from './supabase';
import { sendNotification, getEmailByName } from './notify';
import { holdMode } from './roleDuties';

export const jobEmailOn = () => process.env.REACT_APP_JOB_EMAIL === 'on';

function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return 'no date yet';
  return new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00`).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}
const firstName = (full) => String(full || '').trim().split(/\s+/)[0] || 'koe';
const cleanTitle = (t) => String(t || '').replace(/^[A-Z]+: /, '').trim();

export function jobGivenSubject(job) {
  return `A job for you: ${cleanTitle(job.title)}`.slice(0, 120);
}

// helper: { name, email } of the person to tell if the job can't be done (the Secretary), or null.
export function jobGivenBody(job, { appUrl, helper } = {}) {
  const lines = [
    `Tēnā koe ${firstName(job.assigned_to)},`,
    '',
    'You have a job.',
    '',
    `Job: ${cleanTitle(job.title)}`,
    `Due: ${fmtDate(job.due_date)}`,
    '',
    `Done? Open MaraeHub and tick it: ${appUrl || 'maraehub.co.nz'}`,
  ];
  if (helper && helper.email) {
    const subj = encodeURIComponent(`About my job: ${cleanTitle(job.title)}`);
    lines.push(
      '',
      `Can't do it? Tell ${helper.name || 'the secretary'}: mailto:${helper.email}?subject=${subj}`,
      `Need help? Tell ${helper.name || 'the secretary'}: mailto:${helper.email}?subject=${subj}`,
    );
  } else {
    lines.push('', "Can't do it, or need help? Tell the secretary.");
  }
  lines.push('', 'Ngā mihi,', 'MaraeHub');
  return lines.join('\n');
}

// The same job as a short text or WhatsApp message the secretary can copy.
export function jobTextMessage(job, { appUrl } = {}) {
  return `Kia ora ${firstName(job.assigned_to)}, a job for you: ${cleanTitle(job.title)}. Due: ${fmtDate(job.due_date)}. `
    + `Tick it done in MaraeHub: ${appUrl || 'maraehub.co.nz'}. Can't do it, or need help? Tell me.`;
}

// Who to tell when a job can't be done: the Secretary (read from trustee titles, never a backup).
async function findHelper() {
  try {
    const { data } = await supabase.from('profiles').select('full_name, email, title').eq('role', 'trustee');
    const sec = (data || []).find((p) => p.email && holdMode(p.title, 'secretary', 'Secretary') === 'main');
    return sec ? { name: sec.full_name, email: sec.email } : null;
  } catch (_e) { return null; }
}

// Fire and forget. Nothing is thrown, and nothing is sent when the flag is off, the person has no name or no address.
export async function emailJobGiven(job) {
  try {
    if (!jobEmailOn() || !job || !String(job.assigned_to || '').trim()) return false;
    const to = await getEmailByName(job.assigned_to);
    if (!to) return false;
    const helper = await findHelper();
    const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
    await sendNotification(to, jobGivenSubject(job), jobGivenBody(job, { appUrl, helper }));
    return true;
  } catch (_e) { return false; }
}
