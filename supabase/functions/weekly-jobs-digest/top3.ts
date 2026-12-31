// "Top 3" picker. Pure code: no network, no database. Nothing calls it yet.
// Given a trustee's open jobs, it picks the (up to) 3 that need a decision this week, in plain order:
//   1. overdue, not too old   (oldest first)
//   2. due in the next 7 days (soonest first)
//   3. very old overdue       (at most ONE, and it is asked as "still needed?" not "urgent")
// Only the trustee's own jobs are looked at. Jobs with no owner never go to a trustee.

import { addDays, cleanTitle } from './digest.ts';
import type { Job } from './digest.ts';

export type Pick = { title: string; due: string; days: number; kind: 'overdue' | 'soon' | 'stale' };

const STALE_AFTER_DAYS = 60;
const dayNum = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
const ok = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
const key = (s: string | null) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function pickTop3(jobs: Job[], personName: string, today: string, max = 3): Pick[] {
  const soonEnd = addDays(today, 7);
  const mine = jobs.filter((j) => key(j.who) === key(personName) && ok(j.due) && cleanTitle(j.title));
  const overdue: Pick[] = [];
  const soon: Pick[] = [];
  const stale: Pick[] = [];
  for (const j of mine) {
    const due = j.due as string;
    const title = cleanTitle(j.title);
    if (due < today) {
      const days = dayNum(today) - dayNum(due);
      (days > STALE_AFTER_DAYS ? stale : overdue).push({ title, due, days, kind: days > STALE_AFTER_DAYS ? 'stale' : 'overdue' });
    } else if (due <= soonEnd) {
      soon.push({ title, due, days: 0, kind: 'soon' });
    }
  }
  overdue.sort((a, b) => (a.due < b.due ? -1 : 1));
  soon.sort((a, b) => (a.due < b.due ? -1 : 1));
  stale.sort((a, b) => (a.due < b.due ? 1 : -1)); // the least old one first
  const out = [...overdue, ...soon].slice(0, max);
  if (out.length < max && stale.length) out.push(stale[0]);
  return out;
}

// Plain short words. One decision per line. The "reply" words are what the trustee answers with.
export function composeAsk(name: string, picks: Pick[], more: number) {
  const first = name.trim().split(/\s+/)[0];
  const nice = (iso: string) => `${+iso.slice(8, 10)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+iso.slice(5, 7) - 1]}`;
  const lines = picks.map((p, i) => {
    const when = p.kind === 'soon' ? `due ${nice(p.due)}` : p.kind === 'stale' ? `was due ${nice(p.due)}. Still needed?` : `was due ${nice(p.due)} (${p.days} ${p.days === 1 ? 'day' : 'days'} ago)`;
    return `${i + 1}. ${p.title} — ${when}`;
  });
  const body = `Kia ora ${first},\n\nThese need you this week:\n\n${lines.join('\n')}\n\n` +
    (more > 0 ? `${more} more are waiting. They can wait.\n\n` : '') +
    `For each one, choose: Done, Next week, or Not mine.\n`;
  return { subject: `${picks.length} ${picks.length === 1 ? 'thing needs' : 'things need'} you this week`, body };
}
