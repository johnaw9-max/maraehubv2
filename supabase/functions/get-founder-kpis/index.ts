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
    const areaUsage = areaRes.error ? [] : (areaRes.data ?? []);

    // What trustees did (counts from audit_log), AI uses and reminder emails sent.
    // Founder/support accounts are excluded. Failure here never hides the other counts.
    const actRes = await adminClient.rpc('get_trustee_activity', { p_days: 30 });
    const activity = actRes.error ? [] : (actRes.data ?? []);

    const founderIdsRes = await adminClient.from('profiles').select('id').in('email', FOUNDER_EMAILS);
    const founderIds = (founderIdsRes.data ?? []).map((r: { id: string }) => r.id);
    let aiQuery = adminClient.from('ai_usage_log').select('id', { count: 'exact', head: true })
      .eq('status', 'ok').gte('created_at', thirtyDaysAgoStr);
    if (founderIds.length) aiQuery = aiQuery.not('user_id', 'in', `(${founderIds.join(',')})`);
    const aiRes = await aiQuery;
    const remindersRes = await adminClient.from('notification_log').select('id', { count: 'exact', head: true })
      .eq('notification_type', 'booking_reminder').gte('sent_at', thirtyDaysAgoStr);

    return json({
      activity,
      aiUses:         aiRes.count ?? 0,
      remindersSent:  remindersRes.count ?? 0,
      areaUsage,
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
