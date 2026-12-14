// COPY of the function deployed on the Manurewa Supabase project (project ref binuxugcbimahgdydsah), 14 Dec 2026.
// Same as get-terere-kpis. It is NOT deployed from this repo: it is kept here so the live code is on record.
// Needs the FOUNDER_SECRET secret set on the Manurewa project (set by John, never in chat).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Deployed on Manurewa itself — uses SUPABASE_SERVICE_ROLE_KEY (auto-injected).
// No cross-project JWT needed. Protected by FOUNDER_SECRET header.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-founder-secret',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  try {
    const founderSecret = Deno.env.get('FOUNDER_SECRET') ?? '';
    const callerSecret  = req.headers.get('x-founder-secret') ?? '';

    if (!founderSecret) return json({ error: 'FOUNDER_SECRET not configured on this function' }, 500);
    if (callerSecret !== founderSecret) return json({ error: 'Unauthorized' }, 401);

    const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const adminClient    = createClient(supabaseUrl, serviceRoleKey);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const thirtyDaysAgoStr = thirtyDaysAgo.toISOString();
    const todayStr = new Date().toISOString().split('T')[0];

    const [
      meetingsRes, resolutionsRes, docsRes,
      tasksCompletedRes, compDoneRes, compTotalRes,
      loginsRes, bookingsRes, assetsRes, trusteesRes,
    ] = await Promise.all([
      adminClient.from('meetings').select('id', { count: 'exact', head: true }),
      adminClient.from('resolutions').select('id', { count: 'exact', head: true }),
      adminClient.from('documents').select('id', { count: 'exact', head: true }),
      adminClient.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
      adminClient.from('compliance_completions').select('id', { count: 'exact', head: true }),
      adminClient.from('compliance_items').select('id', { count: 'exact', head: true }),
      adminClient.from('login_attempts').select('id', { count: 'exact', head: true })
        .eq('success', true).gte('attempted_at', thirtyDaysAgoStr),
      adminClient.from('bookings').select('id', { count: 'exact', head: true })
        .gte('start_date', todayStr),
      adminClient.from('assets').select('id', { count: 'exact', head: true }),
      adminClient.rpc('get_trustee_login_activity'),
    ]);

    const queryErrors: Record<string, string> = {};
    if (meetingsRes.error)       queryErrors.meetings      = meetingsRes.error.message;
    if (resolutionsRes.error)    queryErrors.resolutions   = resolutionsRes.error.message;
    if (docsRes.error)           queryErrors.documents     = docsRes.error.message;
    if (tasksCompletedRes.error) queryErrors.tasks         = tasksCompletedRes.error.message;
    if (compDoneRes.error)       queryErrors.compDone      = compDoneRes.error.message;
    if (compTotalRes.error)      queryErrors.compTotal     = compTotalRes.error.message;
    if (loginsRes.error)         queryErrors.logins        = loginsRes.error.message;
    if (bookingsRes.error)       queryErrors.bookings      = bookingsRes.error.message;
    if (assetsRes.error)         queryErrors.assets        = assetsRes.error.message;
    if (trusteesRes.error)       queryErrors.trustees      = trusteesRes.error.message;

    if (Object.keys(queryErrors).length > 0) {
      return json({ error: 'One or more Manurewa queries failed', queryErrors }, 500);
    }

    // Area usage (founder/support accounts excluded inside the function). Failure here never hides the other counts.
    const areaRes = await adminClient.rpc('get_area_usage', { p_days: 30 });
    const areaUsage = areaRes.error ? [] : (areaRes.data ?? []);

    return json({
      areaUsage,
      meetings:        meetingsRes.count ?? 0,
      resolutions:     resolutionsRes.count ?? 0,
      documents:       docsRes.count ?? 0,
      tasksCompleted:  tasksCompletedRes.count ?? 0,
      complianceDone:  compDoneRes.count ?? 0,
      compliance:      compTotalRes.count ?? 0,
      logins30d:       loginsRes.count ?? 0,
      bookings:        bookingsRes.count ?? 0,
      assets:          assetsRes.count ?? 0,
      trustees:        trusteesRes.data ?? [],
    });

  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
