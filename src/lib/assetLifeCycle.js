// Life cycle of an asset from the fields it already has: how old it is, how much of its
// expected life is used, and when it should be replaced. Pure; the date is passed in.
const DAY = 86400000;

function parse(d) { return d ? new Date(d + 'T12:00:00') : null; }
function addYears(d, n) { const x = new Date(d); x.setFullYear(x.getFullYear() + n); return x; }
function iso(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function lifeCycle(a, today = new Date()) {
  const bought = parse(a && a.purchase_date);
  const life = a && a.lifespan_years ? Number(a.lifespan_years) : null;
  let replaceOn = parse(a && a.replacement_date);
  if (!replaceOn && bought && life) replaceOn = addYears(bought, life);
  const ageYears = bought ? Math.max(0, (today - bought) / DAY / 365.25) : null;
  let usedPct = null;
  if (bought && replaceOn && replaceOn > bought) usedPct = Math.min(150, Math.max(0, Math.round(((today - bought) / (replaceOn - bought)) * 100)));
  const remainingYears = replaceOn ? (replaceOn - today) / DAY / 365.25 : null;
  let stage = null;
  if (usedPct != null) stage = usedPct >= 100 ? 'past' : usedPct >= 75 ? 'late' : usedPct >= 25 ? 'mid' : 'new';
  return {
    ageYears: ageYears != null ? Math.round(ageYears * 10) / 10 : null,
    usedPct,
    remainingYears: remainingYears != null ? Math.round(remainingYears * 10) / 10 : null,
    replaceOn: replaceOn ? iso(replaceOn) : null,
    stage,
  };
}

export const STAGE_LABEL = { new: 'Early life', mid: 'Mid life', late: 'Late life, plan the replacement', past: 'Past its expected life' };
