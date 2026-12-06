// Groups goals under their target year, oldest year first. Goals with no
// target date go last under "No date yet". Pure function, no network.
export function groupGoalsByYear(goals) {
  const byYear = new Map();
  const noDate = [];
  for (const g of goals || []) {
    const m = /^(\d{4})-\d{2}-\d{2}/.exec(String(g.target_date || ''));
    if (!m) { noDate.push(g); continue; }
    if (!byYear.has(m[1])) byYear.set(m[1], []);
    byYear.get(m[1]).push(g);
  }
  const groups = [...byYear.keys()].sort().map(year => ({ label: year, goals: byYear.get(year) }));
  if (noDate.length) groups.push({ label: 'No date yet', goals: noDate });
  return groups;
}
