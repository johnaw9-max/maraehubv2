// One-page jobs report for the hui: a clean print page (save as PDF).
// Pure functions, no network. Built only from the jobs already loaded on the Tasks screen.
// Every job appears once, in the first group that fits:
//   1. Overdue   2. Needs an owner or date   3. Open, by person   4. Done in the last 30 days
import { esc } from './boardReportExport';

const DONE = ['completed', 'cancelled'];

function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return 'No date';
  return new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00`).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  const p = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// rows: [{ title, who, due, status, completedAt }]; todayIso: 'YYYY-MM-DD'
export function groupJobsForReport(rows, todayIso) {
  const out = { overdue: [], needs: [], byPerson: [], done: [] };
  const since = addDays(todayIso, -30);
  const people = new Map();
  (rows || []).forEach(r => {
    const who = (r.who || '').trim();
    const job = { title: r.title, who, due: r.due || null };
    if (r.status === 'cancelled') return;
    if (r.status === 'completed') {
      const doneOn = String(r.completedAt || '').slice(0, 10);
      if (doneOn && doneOn >= since) out.done.push({ ...job, doneOn });
      return;
    }
    if (DONE.includes(r.status)) return;
    if (job.due && job.due < todayIso) { out.overdue.push(job); return; }
    if (!who || !job.due) { out.needs.push(job); return; }
    if (!people.has(who)) people.set(who, []);
    people.get(who).push(job);
  });
  out.overdue.sort((a, b) => a.due.localeCompare(b.due));
  out.needs.sort((a, b) => a.title.localeCompare(b.title));
  out.done.sort((a, b) => b.doneOn.localeCompare(a.doneOn));
  out.byPerson = [...people.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, jobs]) => ({ name, jobs: jobs.sort((a, b) => a.due.localeCompare(b.due)) }));
  return out;
}

function table(head, rowsHtml) {
  if (!rowsHtml) return '<p class="none">None.</p>';
  return `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

export function buildJobsReportHtml(rows, maraeName, today, todayIso) {
  const g = groupJobsForReport(rows, todayIso);
  const who = j => esc(j.who || 'No owner');
  const overdue = g.overdue.map(j => `<tr><td>${esc(j.title)}</td><td>${who(j)}</td><td>${esc(fmtDate(j.due))}</td></tr>`).join('');
  const needs = g.needs.map(j => `<tr><td>${esc(j.title)}</td><td>${who(j)}</td><td>${esc(fmtDate(j.due))}</td></tr>`).join('');
  const person = g.byPerson.map(p => `<tr class="p"><td colspan="2"><strong>${esc(p.name)}</strong> (${p.jobs.length})</td></tr>`
    + p.jobs.map(j => `<tr><td>${esc(j.title)}</td><td>${esc(fmtDate(j.due))}</td></tr>`).join('')).join('');
  const done = g.done.map(j => `<tr><td>${esc(j.title)}</td><td>${who(j)}</td><td>${esc(fmtDate(j.doneOn))}</td></tr>`).join('');
  const name = esc(maraeName || 'Marae');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${name} jobs</title>
<style>body{font-family:Arial,Helvetica,sans-serif;color:#222;margin:20px}h1{font-size:18px;margin:0}h2{font-size:13px;margin:14px 0 4px}p{margin:3px 0 8px;color:#555;font-size:11px}
table{border-collapse:collapse;width:100%;font-size:11px}th,td{border:1px solid #bbb;padding:3px 6px;text-align:left;vertical-align:top}th{background:#eee}
tr.p td{background:#f5f5f5}.none{color:#777}tr{page-break-inside:avoid}@page{margin:15mm}@media print{body{margin:0}}</style></head><body>
<h1>${name} jobs</h1><p>Printed ${esc(today)}. Walk this page first at the hui, top to bottom.</p>
<h2>Overdue (${g.overdue.length})</h2>${table(['Job', 'Who', 'Was due'], overdue)}
<h2>Needs an owner or date (${g.needs.length})</h2>${table(['Job', 'Who', 'Due'], needs)}
<h2>Open, by person</h2>${table(['Job', 'Due'], person)}
<h2>Done in the last 30 days (${g.done.length})</h2>${table(['Job', 'Who', 'Done'], done)}
</body></html>`;
}
