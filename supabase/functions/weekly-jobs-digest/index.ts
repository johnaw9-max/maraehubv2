import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isProjectSecretKey, extractKeys } from './auth.ts';
import { groupJobs, composeEmail, type Job } from './digest.ts';

// Weekly "your jobs" email, one per trustee. OFF unless the secret DIGEST_ENABLED is "on" AND the caller asks for mode "send".
// Without that it only counts (mode "preview"): no names, no job titles, no email addresses leave this function.
// Not scheduled. Nothing calls it until John says so. Respects the marae's "reminders paused" setting.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const APP_URL = Deno.env.get('FRONTEND_URL') ?? 'https://maraehub.co.nz';
const NOTIFY_URL = `${SUPABASE_URL}/functions/v1/send-notification`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const todayNZ = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

serve(async (req) => {
  if (!(await isProjectSecretKey(extractKeys(req)))) return json({ error: 'Unauthorized' }, 401);
  const body = await req.json().catch(() => ({}));
  const wantSend = body?.mode === 'send';
  // Test option: only_to = one email address. Only that trustee is looked at or emailed. Nobody else.
  const onlyTo = typeof body?.only_to === 'string' ? body.only_to.trim().toLowerCase() : '';
  const enabled = Deno.env.get('DIGEST_ENABLED') === 'on';
  if (wantSend && !enabled) return json({ error: 'The weekly jobs email is switched off.' }, 403);

  try {
    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: settings } = await db.from('marae_settings').select('reminders_paused').limit(1).maybeSingle();
    if (settings?.reminders_paused === true) return json({ mode: wantSend ? 'send' : 'preview', paused: true, sent: 0 });

    const [{ data: trustees }, { data: tasks }, { data: actions }] = await Promise.all([
      db.from('profiles').select('full_name, email, notification_prefs').eq('role', 'trustee').not('email', 'is', null),
      db.from('tasks').select('title, assigned_to, due_date, description, parent_task_id').in('status', ['open', 'in-progress']).limit(2000),
      db.from('meeting_actions').select('id, description, assigned_to, due_date').not('status', 'in', '("Completed","Cancelled")').limit(2000),
    ]);

    // A minutes action and its job on Tasks are one job: the action is left out when its job exists.
    const linked = new Set<string>();
    for (const t of tasks ?? []) { const m = /\[source_id:([^\]]+)\]/.exec(t.description || ''); if (m) linked.add(m[1]); }
    const jobs: Job[] = [
      ...(tasks ?? []).filter((t) => !t.parent_task_id).map((t) => ({ title: t.title, due: t.due_date, who: t.assigned_to })),
      ...(actions ?? []).filter((a) => !linked.has(a.id)).map((a) => ({ title: a.description, due: a.due_date, who: a.assigned_to })),
    ];

    const groups = groupJobs(jobs, (trustees ?? []).filter((p) => (p.notification_prefs ?? {}).jobs_email !== false).filter((p) => !onlyTo || String(p.email || '').toLowerCase() === onlyTo).map((p) => ({ name: p.full_name, email: p.email })), todayNZ());
    const summary = {
      trustees_with_jobs: groups.length,
      overdue: groups.reduce((n, g) => n + g.overdue.length, 0),
      due_soon: groups.reduce((n, g) => n + g.soon.length, 0),
    };
    if (!wantSend) return json({ mode: 'preview', ...summary });

    let sent = 0;
    for (const g of groups) {
      const mail = composeEmail(g, APP_URL);
      const res = await fetch(NOTIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SERVICE_KEY },
        body: JSON.stringify({ to: [g.person.email], subject: mail.subject, body: mail.body }),
      });
      if (res.ok) sent++;
    }
    console.log(`weekly-jobs-digest: sent ${sent} of ${groups.length}`);
    return json({ mode: 'send', ...summary, sent });
  } catch (_e) {
    console.error('weekly-jobs-digest: unexpected error');
    return json({ error: 'Something went wrong.' }, 500);
  }
});
