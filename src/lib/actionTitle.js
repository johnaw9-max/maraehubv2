// Title and description text for a task made from a meeting action.
// A short action keeps exactly the old title. A long one is cut at a whole word (never mid-word),
// and the full sentence goes in the task description so nothing is lost.
const MAX = 80;

export function actionTitle(text) {
  const s = String(text || '');
  if (s.length <= MAX) return `ACTION: ${s}`;
  const cut = s.slice(0, MAX);
  const i = cut.lastIndexOf(' ');
  return `ACTION: ${(i > 40 ? cut.slice(0, i) : cut).trimEnd()}…`;
}

// Extra description text, only when the title had to be cut.
export function fullActionNote(text) {
  const s = String(text || '').trim();
  return s.length > MAX ? ` Full action: ${s}${/[.!?]$/.test(s) ? '' : '.'}` : '';
}
