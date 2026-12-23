import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Returns engagement KPI counts for the Founder Dashboard.
// Uses service_role so it can read tables locked by RLS (login_attempts,
// meetings, resolutions, etc.) — the same pattern as get-trustee-login-activity.
// Authorization: founder email allowlist checked against the caller's JWT,
// matching FounderDashboard.js's own FOUNDER_EMAILS list.

const FOUNDER_EMAILS = ['johnaw9@gmail.com', 'waj@maraehub.co.nz'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  try {
    const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey        = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const authHeader     = req.headers.get('Authorization') ?? '';

    // Verify caller via their own JWT.
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await callerClient.auth.getUser();
    if (authError || !user) return json({ error: 'Unauthorized' }, 401);

    if (!FOUNDER_EMAILS.includes(user.email ?? '')) {
      return json({ error: 'Founder access required' }, 403);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const thirtyDaysAgoStr = thirtyDaysAgo.toISOString();
    const todayStr = new Date().toISOString().split('T')[0];

    const [
      meetingsRes, resolutionsRes, docsRes,
      tasksCompletedRes, compDoneRes, compTotalRes,
      loginsRes, bookingsRes, assetsRes,
    ] = await Promise.all([
      adminClient.from('meetings').select('id', { count: 'exact', head: true }),
      adminClient.from('resolutions').select('id', { count: 'exact', head: true }),
      adminClient.from('documents').select('id', { count: 'exact', head: true }),
      adminClient.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
      adminClient.from('compliance_completions').select('id', { count: 'exact', head: true }),
      adminClient.from('compliance_items').select('id', { count: 'exact', head: true }),
      adminClient.from('login_attempts').select('id', { count: 'exact', head: true })
        .eq('success', true)
        .gte('attempted_at', thirtyDaysAgoStr),
      adminClient.from('bookings').select('id', { count: 'exact', head: true })
        .gte('start_date', todayStr),
      adminClient.from('assets').select('id', { count: 'exact', head: true }),
    ]);

    // Area usage (founder/support accounts excluded inside the function). Failure here never hides the other counts.
    const areaRes = await adminClient.rpc('get_area_usage', { p_days: 30 });
    const areaUsageBase = areaRes.error ? [] : (areaRes.data ?? []);
    // Time on screen (seconds, approximate) added to each area row. If this fails the rows stay as they were.
    let areaUsage = areaUsageBase;
    try {
      const depthRes = await adminClient.rpc('get_area_depth', { p_days: 30 });
      if (!depthRes.error && Array.isArray(depthRes.data)) {
        const byArea = new Map(depthRes.data.map((d: { area: string }) => [d.area, d]));
        areaUsage = areaUsageBase.map((r: { area: string }) => {
          const d = byArea.get(r.area) as { avg_seconds?: number | null; quick_leaves?: number } | undefined;
          return { ...r, avg_seconds: d?.avg_seconds ?? null, quick_leaves: d?.quick_leaves ?? null };
        });
      }
    } catch (_e) { /* keep the plain rows */ }

    // Phone or computer, and errors by area (counts only). Failure here never hides the other counts.
    let deviceErrors: unknown = null;
    try {
      const deRes = await adminClient.rpc('get_device_and_errors', { p_days: 30 });
      deviceErrors = deRes.error ? null : (deRes.data ?? null);
    } catch (_e) { deviceErrors = null; }

    // "Is it helping?" counts (owners, dates, overdue). Counts only. Failure here never hides the other counts.
    let isItHelping: unknown = null;
    try {
      const helpRes = await adminClient.rpc('get_is_it_helping');
      isItHelping = helpRes.error ? null : (helpRes.data ?? null);
    } catch (_e) { isItHelping = null; }

    // What trustees did (counts from audit_log), AI uses and reminder emails sent.
    // Founder/support accounts are excluded. Failure here never hides the other counts.
    const actRes = await adminClient.rpc('get_trustee_activity', { p_days: 30 });
    const activity = actRes.error ? [] : (actRes.data ?? []);

    // AI uses by trustees only. Matched on the sign-in email inside the database function,
    // because the founder's profile email is an internal address.
    const aiRes = await adminClient.rpc('get_trustee_ai_uses', { p_days: 30 });
    const aiUses = aiRes.error ? null : Number(aiRes.data ?? 0);
    const remindersRes = await adminClient.from('notification_log').select('id', { count: 'exact', head: true })
      .eq('notification_type', 'booking_reminder').gte('sent_at', thirtyDaysAgoStr);

    return json({
      activity,
      aiUses,
      remindersSent:  remindersRes.count ?? 0,
      areaUsage,
      isItHelping,
      deviceErrors,
      meetings:       meetingsRes.count ?? 0,
      resolutions:    resolutionsRes.count ?? 0,
      documents:      docsRes.count ?? 0,
      tasksCompleted: tasksCompletedRes.count ?? 0,
      complianceDone: compDoneRes.count ?? 0,
      compliance:     compTotalRes.count ?? 0,
      logins30d:      loginsRes.count ?? 0,
      bookings:       bookingsRes.count ?? 0,
      assets:         assetsRes.count ?? 0,
    });

  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
