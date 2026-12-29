// The weekly "your jobs" email. Pure code: no network, no database. Given open jobs and trustees,
// it works out who gets what, and writes the email. A trustee with nothing due or overdue gets no email.

export type Job = { title: string; due: string | null; who: string | null };
export type Person = { name: string; email: string };
export type Group = { person: Person; overdue: (Job & { days: number })[]; soon: Job[] };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayNum = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
export const addDays = (iso: string, n: number) => new Date((dayNum(iso) + n) * 86400000).toISOString().slice(0, 10);
export const niceDate = (iso: string) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
export const cleanTitle = (t: string) => String(t || '').replace(/^ACTION:\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const key = (s: string | null) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

// Same rule as the existing overdue reminders: the name on the job must be a trustee's full name.
export function groupJobs(jobs: Job[], people: Person[], today: string): Group[] {
  const soonEnd = addDays(today, 7);
  const byName = new Map<string, Group>();
  for (const p of people) if (p.email && key(p.name)) byName.set(key(p.name), { person: p, overdue: [], soon: [] });
  for (const j of jobs) {
    const g = byName.get(key(j.who));
    if (!g || !j.due || !/^\d{4}-\d{2}-\d{2}$/.test(j.due) || !cleanTitle(j.title)) continue;
    if (j.due < today) g.overdue.push({ ...j, days: dayNum(today) - dayNum(j.due) });
    else if (j.due <= soonEnd) g.soon.push(j);
  }
  const out: Group[] = [];
  for (const g of byName.values()) {
    g.overdue.sort((a, b) => (a.due! < b.due! ? -1 : 1));
    g.soon.sort((a, b) => (a.due! < b.due! ? -1 : 1));
    if (g.overdue.length || g.soon.length) out.push(g);
  }
  return out;
}

const MAX_LINES = 15;
export function composeEmail(g: Group, appUrl: string) {
  const first = g.person.name.trim().split(/\s+/)[0];
  const lines: string[] = [];
  let used = 0;
  const section = (head: string, items: { title: string; due: string | null; days?: number }[]) => {
    if (!items.length) return;
    lines.push(`${head} (${items.length})`);
    for (const j of items) {
      if (used >= MAX_LINES) break;
      used++;
      lines.push(`- ${cleanTitle(j.title)} — ${j.days !== undefined ? `was due ${niceDate(j.due!)} (${j.days} ${j.days === 1 ? 'day' : 'days'} ago)` : `due ${niceDate(j.due!)}`}`);
    }
    lines.push('');
  };
  section('Overdue', g.overdue);
  section('Due in the next 7 days', g.soon);
  const total = g.overdue.length + g.soon.length;
  if (total > used) lines.push(`…and ${total - used} more in MaraeHub.`, '');
  const body = `Tēnā koe ${first},\n\nHere are your jobs for this week.\n\n${lines.join('\n')}` +
    `Open MaraeHub to update them or tick them off: ${appUrl}\n` +
    `If a job is not yours, tell a trustee so it can be moved.\n` +
    `To stop this email: MaraeHub, Settings, Notifications, turn off My Jobs Email.\n\n` +
    `Nō reira, tēnā koe.\n\n—\nMaraeHub Notifications\nmaraehub.co.nz`;
  return { subject: g.overdue.length ? `Your jobs this week (${g.overdue.length} overdue)` : 'Your jobs this week', body };
}
