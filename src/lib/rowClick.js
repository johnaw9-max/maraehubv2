// One rule for the whole app: click an item to open it. A click on a button, link, picker or box
// INSIDE the item does its own job and never also opens the item.
const INTERACTIVE = 'button, a, select, input, textarea, label, summary, [role="button"]';

export function openOnClick(open) {
  return (e) => {
    const hit = e.target && e.target.closest ? e.target.closest(INTERACTIVE) : null;
    if (hit && e.currentTarget.contains(hit)) return;
    open();
  };
}

export const clickable = { cursor: 'pointer' };
