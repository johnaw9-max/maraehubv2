// Board Report copy: a clean print page (save as PDF) and plain text to paste.
// Pure functions, no network. Built only from the rows already on screen.

const STATUS_LABEL = { not_started: 'Not started', in_progress: 'In progress', at_risk: 'At risk', completed: 'Completed' };
const LIGHT_LABEL = { green: 'On track', orange: 'At risk', red: 'Behind', grey: 'Not started' };

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return 'No date yet';
  return new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00`).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

// rows: [{ name, description, focus_area, status, light, progress, target_date, responsible_name }]
export function buildBoardReportText(rows, maraeName, today) {
  const lines = [`${maraeName || 'Marae'} Board Report`, `Printed ${today}`, ''];
  (rows || []).forEach((r, i) => {
    lines.push(`${i + 1}. ${r.name}`);
    lines.push(`   Status: ${LIGHT_LABEL[r.light] || STATUS_LABEL[r.status] || r.status} (${STATUS_LABEL[r.status] || r.status}) | Progress: ${r.progress}% | Target: ${fmtDate(r.target_date)} | Responsible: ${r.responsible_name || 'Not set'}`);
    if (r.focus_area) lines.push(`   Focus: ${r.focus_area}`);
    lines.push('');
  });
  if (!rows || rows.length === 0) lines.push('No goals yet.');
  return lines.join('\n').trim() + '\n';
}

export function buildBoardReportHtml(rows, maraeName, today) {
  const body = (rows || []).map(r => `<tr>
<td><strong>${esc(r.name)}</strong>${r.description ? `<div class="d">${esc(r.description)}</div>` : ''}</td>
<td>${esc(r.focus_area || '')}</td>
<td>${esc(LIGHT_LABEL[r.light] || '')}<div class="d">${esc(STATUS_LABEL[r.status] || r.status)}</div></td>
<td>${esc(r.progress)}%</td>
<td>${esc(fmtDate(r.target_date))}</td>
<td>${esc(r.responsible_name || 'Not set')}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(maraeName || 'Marae')} Board Report</title>
<style>body{font-family:Arial,Helvetica,sans-serif;color:#222;margin:24px}h1{font-size:20px;margin:0}p{margin:4px 0 16px;color:#555;font-size:12px}
table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#eee}
.d{color:#555;font-size:11px;margin-top:2px}tr{page-break-inside:avoid}@media print{body{margin:10mm}}</style></head><body>
<h1>${esc(maraeName || 'Marae')} Board Report</h1><p>Printed ${esc(today)}. Draft goals for trustees to confirm.</p>
<table><thead><tr><th>Goal</th><th>Focus</th><th>Status</th><th>Progress</th><th>Target</th><th>Responsible</th></tr></thead><tbody>${body || '<tr><td colspan="6">No goals yet.</td></tr>'}</tbody></table>
</body></html>`;
}
