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
