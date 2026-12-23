// Counts which area (tab) a signed-in trustee opens: area name, person and day only.
// Never the content of anything. Once per area per visit (browser session) here,
// and once per area per day in the database. Never throws: a logging failure
// must never get in the way of the trustee.
const seenThisVisit = new Set();

export function resetAreaViewsForTests() { seenThisVisit.clear(); }

export async function logAreaView(area, client) {
  try {
    if (!client || !area || !/^[a-z0-9_]{1,40}$/.test(area)) return false;
    if (seenThisVisit.has(area)) return false;
    seenThisVisit.add(area);
    const { data: { user } } = await client.auth.getUser();
    if (!user) return false;
    await client.from('area_views').upsert(
      { user_id: user.id, area },
      { onConflict: 'user_id,area,viewed_on', ignoreDuplicates: true }
    );
    return true;
  } catch {
    return false;
  }
}

// Seconds spent on an area this visit (the longest stay per day is kept). Seconds only, never content.
// Sent when the trustee changes area or leaves the page. Never throws.
export async function logAreaSeconds(area, seconds, client) {
  try {
    if (!client || !area || !/^[a-z0-9_]{1,40}$/.test(area)) return false;
    const s = Math.round(Number(seconds));
    if (!Number.isFinite(s) || s < 1) return false;
    await client.rpc('log_area_seconds', { p_area: area, p_seconds: Math.min(s, 3600) });
    return true;
  } catch {
    return false;
  }
}

// Coarse device label: phone or computer. Used only to see whether phone users do worse. Never throws.
export function deviceLabel(win = typeof window !== 'undefined' ? window : null) {
  try {
    if (!win) return null;
    const narrow = (win.innerWidth || 0) > 0 && win.innerWidth < 768;
    const touchUa = /Android|iPhone|iPad|iPod|Mobile/i.test((win.navigator && win.navigator.userAgent) || '');
    return narrow || touchUa ? 'phone' : 'computer';
  } catch { return null; }
}

export async function logAreaDevice(area, device, client) {
  try {
    if (!client || !device || !/^[a-z0-9_]{1,40}$/.test(area || '')) return false;
    await client.rpc('log_area_device', { p_area: area, p_device: device });
    return true;
  } catch { return false; }
}

// Counts an error on the current area (a number only; never the message). Max 5 per page load. Never throws.
let errorsThisLoad = 0;
export function resetErrorsForTests() { errorsThisLoad = 0; }
export async function logAppError(area, client) {
  try {
    if (!client || !/^[a-z0-9_]{1,40}$/.test(area || '') || errorsThisLoad >= 5) return false;
    errorsThisLoad += 1;
    await client.rpc('log_app_error', { p_area: area });
    return true;
  } catch { return false; }
}

// Forms: counts pop-up forms opened, saved, and closed after typing without saving.
// Watches the page only for the form box appearing and going away. Never reads what was typed.
let formEventsThisLoad = 0;
export function resetFormEventsForTests() { formEventsThisLoad = 0; }
export async function logFormEvent(area, kind, client) {
  try {
    if (!client || !/^[a-z0-9_]{1,40}$/.test(area || '') || formEventsThisLoad >= 40) return false;
    if (!['opened', 'saved', 'lost'].includes(kind)) return false;
    formEventsThisLoad += 1;
    await client.rpc('log_form_event', { p_area: area, p_kind: kind });
    return true;
  } catch { return false; }
}

// Starts watching. onEvent(kind) is called with 'opened', 'saved' or 'lost'. Returns a stop function.
export function watchForms(doc, onEvent) {
  const seen = new Map(); // form box element -> { typed, saved }
  const isForm = el => !!el.querySelector('input:not([type=checkbox]):not([type=radio]), textarea, select');
  const scan = () => {
    doc.querySelectorAll('.modal').forEach(el => {
      if (!seen.has(el) && isForm(el)) { seen.set(el, { typed: false, saved: false }); onEvent('opened'); }
    });
    seen.forEach((st, el) => {
      if (!el.isConnected) {
        seen.delete(el);
        if (st.saved) onEvent('saved'); else if (st.typed) onEvent('lost');
      }
    });
  };
  const mark = (e, key) => {
    const box = e.target && e.target.closest ? e.target.closest('.modal') : null;
    if (box && seen.has(box)) seen.get(box)[key] = true;
  };
  const onInput = e => mark(e, 'typed');
  const onClick = e => { if (e.target && e.target.closest && e.target.closest('.modal .btn-primary')) mark(e, 'saved'); };
  const obs = new MutationObserver(scan);
  obs.observe(doc.body, { childList: true, subtree: true });
  doc.addEventListener('input', onInput, true);
  doc.addEventListener('click', onClick, true);
  scan();
  return () => { obs.disconnect(); doc.removeEventListener('input', onInput, true); doc.removeEventListener('click', onClick, true); };
}
