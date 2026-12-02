import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Deployed on Opeke — called FROM the founder's real, working Opeke session.
// Same security shape as get-tineka-session / get-trustee-login-activity:
// verify caller JWT against FOUNDER_EMAILS, then use TERERE_SERVICE_ROLE_KEY
// (a Deno secret, server-side only) to query Terere's tables as service-role,
// bypassing RLS. Never exposes the Terere service-role key to the browser.

const FOUNDER_EMAILS = ['johnaw9@gmail.com', 'waj@maraehub.co.nz'];
const TERERE_URL = 'https://fwtxbirekiyhbxqdctkq.supabase.co';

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
    const anonKey        = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const terereSecret   = Deno.env.get('TERERE_SERVICE_ROLE_KEY') ?? '';
    const authHeader     = req.headers.get('Authorization') ?? '';

    // Verify the caller via their real Opeke JWT.
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await callerClient.auth.getUser();
    if (authError || !user) return json({ error: 'Unauthorized' }, 401);
    if (!FOUNDER_EMAILS.includes(user.email ?? '')) return json({ error: 'Founder access required' }, 403);

    // Query Terere's tables as service-role, bypassing RLS.
    const terereAdmin = createClient(TERERE_URL, terereSecret);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const thirtyDaysAgoStr = thirtyDaysAgo.toISOString();
    const todayStr = new Date().toISOString().split('T')[0];

    const [
      meetingsRes, resolutionsRes, docsRes,
      tasksCompletedRes, compDoneRes, compTotalRes,
      loginsRes, bookingsRes, assetsRes, trusteesRes,
    ] = await Promise.all([
      terereAdmin.from('meetings').select('id', { count: 'exact', head: true }),
      terereAdmin.from('resolutions').select('id', { count: 'exact', head: true }),
      terereAdmin.from('documents').select('id', { count: 'exact', head: true }),
      terereAdmin.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
      terereAdmin.from('compliance_completions').select('id', { count: 'exact', head: true }),
      terereAdmin.from('compliance_items').select('id', { count: 'exact', head: true }),
      terereAdmin.from('login_attempts').select('id', { count: 'exact', head: true })
        .eq('success', true).gte('attempted_at', thirtyDaysAgoStr),
      terereAdmin.from('bookings').select('id', { count: 'exact', head: true })
        .gte('start_date', todayStr),
      terereAdmin.from('assets').select('id', { count: 'exact', head: true }),
      terereAdmin.from('profiles').select('id, full_name, email, last_sign_in_at').order('last_sign_in_at', { ascending: false }),
    ]);

    return json({
      meetings:       meetingsRes.count ?? 0,
      resolutions:    resolutionsRes.count ?? 0,
      documents:      docsRes.count ?? 0,
      tasksCompleted: tasksCompletedRes.count ?? 0,
      complianceDone: compDoneRes.count ?? 0,
      compliance:     compTotalRes.count ?? 0,
      logins30d:      loginsRes.count ?? 0,
      bookings:       bookingsRes.count ?? 0,
      assets:         assetsRes.count ?? 0,
      trustees:       trusteesRes.data ?? [],
    });

  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
