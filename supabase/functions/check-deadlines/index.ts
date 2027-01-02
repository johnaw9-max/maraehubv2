/**
 * check-deadlines — scheduled daily at 08:00 UTC via pg_cron.
 *
 * 1. Sends email notifications for:
 *      • Grant deadlines exactly 7 days away
 *      • Service reminders due exactly 7 days away
 *
 * 2. Auto-starts workflows for service reminders that:
 *      • Are due within 14 days OR already overdue (up to 30 days back)
 *      • Have auto_workflow_enabled = true
 *      • Do not already have an active workflow_instance linked via entity_type/entity_id
 *    Creates: workflow_instance → parent task → subtasks from template steps.
 *
 * Environment variables required:
 *   SUPABASE_URL              set automatically by Supabase
 *   CHECK_DEADLINES_SECRET_KEY  new sb_secret_ format key, scoped to this function only
 *                                (replaces legacy SUPABASE_SERVICE_ROLE_KEY -- see
 *                                20260911010000_migrate_check_deadlines_cron_auth.sql).
 *                                Also doubles as the shared secret pg_cron sends on the
 *                                `apikey` header, since verify_jwt is false for this
 *                                function (the new key format isn't a JWT, so the gateway
 *                                can't verify it) -- this function checks that header
 *                                itself instead.
 *   SUPABASE_ANON_KEY         set automatically by Supabase
 *   LOGIN_CHECK_EMAIL         synthetic login-health check account (86d3u7790, Stage 5 item 1)
 *   LOGIN_CHECK_PASSWORD      synthetic login-health check account password
 *   CRONITOR_PING_URL         self-liveness ping, optional (86d3u7790, self-liveness monitor)
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { EXPECTED_SCHEMA } from './expectedSchema.ts';
import { EXPECTED_MIGRATIONS } from './expectedMigrations.ts';
import { EXPECTED_DEPLOYMENT, MASTER_FUNCTIONS } from './expectedDeployment.ts';

const SUPABASE_URL     = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEY        = Deno.env.get('CHECK_DEADLINES_SECRET_KEY')!;
const ANON_KEY          = Deno.env.get('SUPABASE_ANON_KEY');
const ADMIN_ALERT_EMAIL = Deno.env.get('ADMIN_ALERT_EMAIL');
const LOGIN_CHECK_EMAIL    = Deno.env.get('LOGIN_CHECK_EMAIL');
const LOGIN_CHECK_PASSWORD = Deno.env.get('LOGIN_CHECK_PASSWORD');
const CRONITOR_PING_URL    = Deno.env.get('CRONITOR_PING_URL');
const NOTIFY_URL       = `${SUPABASE_URL}/functions/v1/send-notification`;
const adminEmails      = ADMIN_ALERT_EMAIL ? [ADMIN_ALERT_EMAIL] : [];

// This project's own entry in the generated deployment registry (14yhc7kw74b
// apply-to-all refinement), looked up by the ref embedded in SUPABASE_URL --
// no new credentials or config needed, same "read live" reasoning as
// EXPECTED_SCHEMA/EXPECTED_MIGRATIONS. Falls back to no exclusions (the
// strictest, most-alerting behavior) if this project's ref somehow isn't in
// the registry, rather than silently exempting everything.
const CURRENT_PROJECT_REF = (SUPABASE_URL.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) ?? [])[1] ?? '';
const CURRENT_DEPLOYMENT = EXPECTED_DEPLOYMENT[CURRENT_PROJECT_REF] ?? {
  name: CURRENT_PROJECT_REF || 'unknown',
  expected_functions: MASTER_FUNCTIONS,
  excluded_functions: [],
  excluded_jobs: [],
};
const EXCLUDED_FUNCTION_NAMES = new Set(CURRENT_DEPLOYMENT.excluded_functions.map(e => e.name));
const EXCLUDED_JOB_NAMES = new Set(CURRENT_DEPLOYMENT.excluded_jobs.map(e => e.name));

// ── Date helpers ─────────────────────────────────────────────────────────────

function todayStr(): string {
  return new Date().toISOString().split('T')[0];
}

function offsetDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function fmtDate(d: string): string {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

function footer(): string {
  return '\n\nNō reira, tēnā koutou, tēnā koutou, tēnā koutou katoa.\n\n—\nMaraeHub Notifications\nmaraehub.co.nz';
}

// ── Email helper ─────────────────────────────────────────────────────────────

async function notify(to: string[], subject: string, body: string) {
  if (to.length === 0) return;
  // Phase 1 (P1-01): send-notification now refuses callers without one of
  // this project's secret keys. verify_jwt is false for it (sb_secret_ keys
  // are not JWTs), so the key goes on the apikey header and is checked in code.
  await fetch(NOTIFY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SECRET_KEY,
    },
    body: JSON.stringify({ to, subject, body }),
  });
}

// Maintenance-shield checks (null_value_drift, orphaned_records,
// single_row_invariant, cron_health, orphaned_auth_users) are
// developer-facing, not trustee-facing — they alert ADMIN_ALERT_EMAIL
// only. If that secret is
// unset, notify()'s empty-array no-op would otherwise swallow the alert
// with no trace anywhere but system_check_log — log a warning instead so
// a missing secret is visible in function_logs.
async function notifyAdmin(subject: string, body: string) {
  if (adminEmails.length === 0) {
    console.warn(`ADMIN_ALERT_EMAIL not set — skipped admin alert: "${subject}"`);
    return;
  }
  await notify(adminEmails, subject, body);
}

// Quiet-alert rule for the security and schema checks (alert triage 12 Nov
// 2026, ClickUp 14yhc7kyw77). The checks still RUN daily; the email goes out
// only when (1) a finding is new since the previous run, or (2) the same
// findings have stood for 7 days (a weekly reminder). Same weekly pattern the
// dead-field and migration-tracking checks already use, built on the existing
// check_alert_state and system_check_log tables so no migration is needed.
// A new finding is never held back: it alerts the same day.
function findingKey(f: Record<string, unknown>): string {
  const grantees = Array.isArray(f.grantees) ? [...(f.grantees as string[])].sort() : null;
  return JSON.stringify([f.type ?? null, f.table ?? null, f.column ?? null, f.policy ?? null,
    f.function ?? null, grantees, f.cmd ?? null, f.role ?? null, f.error ?? null]);
}

async function shouldAlert(
  // deno-lint-ignore no-explicit-any
  db: any, checkName: string, findings: Record<string, unknown>[],
): Promise<boolean> {
  if (findings.length === 0) return false;
  const [prevRes, stateRes] = await Promise.all([
    db.from('system_check_log').select('details').eq('check_name', checkName)
      .order('run_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('check_alert_state').select('last_alerted_at').eq('check_name', checkName).maybeSingle(),
  ]);
  const prevKeys = new Set(((prevRes.data?.details ?? []) as Record<string, unknown>[]).map(findingKey));
  const hasNew = findings.some(f => !prevKeys.has(findingKey(f)));
  const last = stateRes.data?.last_alerted_at;
  const daysSince = last ? (Date.now() - new Date(last).getTime()) / (1000 * 60 * 60 * 24) : Infinity;
  const send = hasNew || daysSince >= 7;
  if (send) await db.from('check_alert_state').upsert({ check_name: checkName, last_alerted_at: new Date().toISOString() });
  return send;
}

// Both marae send alerts to the same admin inbox, so an unlabelled email looks
// like a duplicate. Put the marae name on the subject.
// deno-lint-ignore no-explicit-any
async function maraeLabel(db: any): Promise<string> {
  const { data } = await db.from('marae_settings').select('marae_name').limit(1).maybeSingle();
  return data?.marae_name ? ` (${data.marae_name})` : '';
}

// ── Workflow template matching ────────────────────────────────────────────────
// Mirrors src/lib/workflowEngine.js — keyword map → fuzzy word match → asset
// category fallback → first available template.

const KEYWORD_TEMPLATE_MAP = [
  { keywords: ['lawnmower', 'mower'],      template: 'Building Maintenance and Repair' },
  { keywords: ['heat pump', 'heatpump'],   template: 'Heat Pump Service' },
  { keywords: ['fire'],                     template: 'Fire Safety Compliance Check' },
  { keywords: ['insurance'],                template: 'Marae Insurance Renewal' },
  { keywords: ['wof', 'vehicle'],           template: 'Building Maintenance and Repair' },
  { keywords: ['facility hire'],            template: 'Facility Hire Agreement' },
];

const CATEGORY_TEMPLATE_MAP: Record<string, string> = {
  Building:   'Building Maintenance and Repair',
  Equipment:  'Building Maintenance and Repair',
  Vehicle:    'Building Maintenance and Repair',
  Technology: 'Building Maintenance and Repair',
  Grounds:    'Building Maintenance and Repair',
};

interface Template { id: string; name: string }

function matchTemplate(
  serviceType: string,
  assetCategory: string,
  templates: Template[],
): Template | null {
  if (!templates.length) return null;
  const type = serviceType.toLowerCase();

  // 1. Explicit keyword map (highest priority)
  for (const { keywords, template } of KEYWORD_TEMPLATE_MAP) {
    if (keywords.some(k => type.includes(k))) {
      const hit = templates.find(t => t.name === template);
      if (hit) return hit;
    }
  }

  // 2. Fuzzy word overlap (5+ char non-stopword shared with template name)
  const STOPWORDS = new Set(['service', 'check', 'marae', 'repair', 'renewal', 'compliance', 'safety']);
  const words = type.split(/[\s\-&,/]+/).filter(w => w.length >= 5 && !STOPWORDS.has(w));
  if (words.length) {
    for (const tpl of templates) {
      const tplLow = tpl.name.toLowerCase();
      if (words.some(w => tplLow.includes(w))) return tpl;
    }
  }

  // 3. Asset category fallback
  const fallback = CATEGORY_TEMPLATE_MAP[assetCategory];
  if (fallback) {
    const hit = templates.find(t => t.name === fallback);
    if (hit) return hit;
  }

  // 4. Last resort — use first available template
  return templates[0];
}

// ── Main handler ─────────────────────────────────────────────────────────────

serve(async (req) => {
  // verify_jwt is false for this function (the new sb_secret_ key isn't a
  // JWT, so the gateway can't verify it as one -- see config.toml), so this
  // function is the only thing standing between its URL and the public
  // internet. pg_cron sends the secret key on the `apikey` header (it can't
  // use Authorization: Bearer for the same JWT-format reason).
  if (req.headers.get('apikey') !== SECRET_KEY) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const db      = createClient(SUPABASE_URL, SECRET_KEY);
  const today   = todayStr();
  const dueDate = offsetDate(7);  // exact 7-day target for email notifications

  // ── Trustee emails ──────────────────────────────────────────────────────────
  const { data: trustees } = await db
    .from('profiles')
    .select('email')
    .eq('role', 'trustee')
    .not('email', 'is', null);

  const trusteeEmails = (trustees ?? []).map((t: { email: string }) => t.email).filter(Boolean);

  // Admin-controlled pause (same flag notify-trustees reads). When it is on,
  // NO trustee-facing reminder is sent from this function: grants, service
  // reminders, overdue actions and overdue compliance. Admin-only alerts
  // (security, backup, drift checks) are not trustee emails and still send.
  const { data: settingsRow } = await db.from('marae_settings').select('reminders_paused').limit(1).single();
  const remindersPaused = settingsRow?.reminders_paused === true;

  // ── Grant deadline emails ───────────────────────────────────────────────────
  const { data: grants } = await db
    .from('grants')
    .select('name, deadline, funder, amount, status')
    .eq('deadline', dueDate)
    .not('status', 'in', '("approved","declined")');

  for (const g of remindersPaused ? [] : (grants ?? [])) {
    const body =
      `Tēnā koutou,\n\n` +
      `This is a reminder that the following grant deadline is in 7 days.\n\n` +
      `Grant: ${g.name}\n` +
      `Funder: ${g.funder ?? 'Not specified'}\n` +
      `Amount: ${g.amount ? '$' + Number(g.amount).toLocaleString('en-NZ') : 'Not specified'}\n` +
      `Deadline: ${fmtDate(g.deadline)}\n` +
      `Status: ${g.status}\n\n` +
      `Please log in to MaraeHub to review this grant application and ensure everything is on track.` +
      footer();

    await notify(trusteeEmails, `Grant deadline in 7 days — ${g.name}`, body);
  }

  // ── Service reminder emails (7-day exact) ───────────────────────────────────
  const { data: reminders } = await db
    .from('service_reminders')
    .select('type, due_date, notes, assets(name)')
    .eq('due_date', dueDate);

  for (const r of remindersPaused ? [] : (reminders ?? [])) {
    const assetName = (r.assets as { name: string } | null)?.name ?? 'Unknown asset';
    const body =
      `Tēnā koutou,\n\n` +
      `This is a reminder that the following service is due in 7 days.\n\n` +
      `Service: ${r.type}\n` +
      `Asset: ${assetName}\n` +
      `Due: ${fmtDate(r.due_date)}\n` +
      (r.notes ? `Notes: ${r.notes}\n` : '') +
      `\nPlease log in to MaraeHub to update this service reminder once completed.` +
      footer();

    await notify(trusteeEmails, `Service reminder due in 7 days — ${r.type} (${assetName})`, body);
  }

  // ── Overdue meeting action reminders (7+ days overdue, catch-up range) ─────
  // Single-stage, direct-to-assignee — not the escalating 30/14/7 pattern
  // (that doesn't exist elsewhere in this codebase; this mirrors the
  // single-notification style the grants/reminders emails above already use).
  //
  // Catch-up range (due_date <= cutoff), not an exact match: an exact match
  // on due_date === today-7 would silently never catch anything already more
  // than 7 days overdue at the time this feature ships. Dedup is via
  // last_reminded_at (null, or older than the same 7-day window) rather than
  // a fresh column per run, so this can't resend daily forever for an item
  // that's still overdue and unresolved — at most once per 7-day window.
  const actionReminderLog: string[] = [];
  const actionSkippedLog:  string[] = [];

  if (!remindersPaused) {
    const overdueCutoff  = offsetDate(-7);
    const reminderCutoff = new Date();
    reminderCutoff.setDate(reminderCutoff.getDate() - 7);
    const reminderCutoffISO = reminderCutoff.toISOString();

    const { data: overdueActions } = await db
      .from('meeting_actions')
      .select('id, description, assigned_to, due_date, last_reminded_at, meetings(title, meeting_type)')
      .lte('due_date', overdueCutoff)
      .not('status', 'eq', 'Completed')
      .or(`last_reminded_at.is.null,last_reminded_at.lt.${reminderCutoffISO}`);

    for (const action of overdueActions ?? []) {
      const meeting = action.meetings as { title: string; meeting_type: string } | null;

      if (!action.assigned_to) {
        actionSkippedLog.push(`SKIP (no assignee) — "${action.description}"`);
        await notify(
          trusteeEmails,
          `Action reminder could not be sent — check assignee`,
          `Tēnā koutou,\n\n` +
          `MaraeHub could not send an overdue-action reminder for the item below, ` +
          `because it has no assignee on file.\n\n` +
          `Action: ${action.description}\n` +
          `Assigned to: (none)\n` +
          `Due: ${fmtDate(action.due_date)}\n\n` +
          `Please assign this action to someone, or mark it complete if it's no longer relevant.` +
          footer(),
        );
        await db.from('meeting_actions').update({ last_reminded_at: new Date().toISOString() }).eq('id', action.id);
        continue;
      }

      const name = action.assigned_to.trim();
      const [profileRes, contactRes] = await Promise.all([
        db.from('profiles').select('id, email, role').eq('full_name', name).maybeSingle(),
        db.from('contacts').select('email').eq('full_name', name).maybeSingle(),
      ]);
      const email = profileRes.data?.email || contactRes.data?.email || null;
      const isTrustee = profileRes.data?.role === 'trustee';

      if (!email) {
        actionSkippedLog.push(`SKIP (no email found for "${name}") — "${action.description}"`);
        await notify(
          trusteeEmails,
          `Action reminder could not be sent — check assignee`,
          `Tēnā koutou,\n\n` +
          `MaraeHub could not send an overdue-action reminder for the item below, ` +
          `because no email address could be found for the assignee on file.\n\n` +
          `Action: ${action.description}\n` +
          `Assigned to: "${name}"\n` +
          `Due: ${fmtDate(action.due_date)}\n\n` +
          `Please check that this name matches a trustee or contact's full name exactly, ` +
          `or reassign the action to someone with an email on file.` +
          footer(),
        );
        await db.from('meeting_actions').update({ last_reminded_at: new Date().toISOString() }).eq('id', action.id);
        continue;
      }

      const daysOverdue = Math.round(
        (new Date(today + 'T12:00:00').getTime() - new Date(action.due_date + 'T12:00:00').getTime()) / 86400000
      );

      // Mark-done link (ClickUp 86d3tjb94): only issued when the assignee
      // resolved to a real trustee (profiles row, role='trustee'), not a
      // contacts row. Token issuance failing degrades gracefully — the
      // reminder still sends with the original log-in instruction, same as
      // it always has.
      let actionInstruction = `Please log in to MaraeHub to update this action or mark it complete.`;
      if (isTrustee && profileRes.data?.id) {
        const { data: tokenId, error: tokenErr } = await db.rpc('issue_action_reminder_token', {
          p_meeting_action_id: action.id,
          p_trustee_id:        profileRes.data.id,
          p_resolved_name:     name,
          p_resolved_email:    email,
        });
        if (tokenErr) {
          actionSkippedLog.push(`WARN (token issue failed) — "${action.description}": ${tokenErr.message}`);
        } else if (tokenId) {
          const markDoneUrl = `${SUPABASE_URL}/functions/v1/mark-action-done?token=${tokenId}`;
          actionInstruction =
            `Tap here to mark this done: ${markDoneUrl}\n\n` +
            `Or, if you'd rather, log in to MaraeHub to update it yourself.`;
        }
      }

      const body =
        `Tēnā koe ${name},\n\n` +
        `This is a reminder that an action assigned to you from a meeting is now ${daysOverdue} day${daysOverdue !== 1 ? 's' : ''} overdue.\n\n` +
        `Meeting: ${meeting?.title ?? 'Unknown meeting'}\n` +
        `Action: ${action.description}\n` +
        `Due: ${fmtDate(action.due_date)}\n\n` +
        actionInstruction +
        footer();

      await notify([email], `Overdue action reminder — ${action.description}`, body);
      actionReminderLog.push(`SENT — "${action.description}" to ${name} (${email})`);
      await db.from('meeting_actions').update({ last_reminded_at: new Date().toISOString() }).eq('id', action.id);
    }
  }

  // ── Overdue compliance item reminders (immediate, weekly resend) ───────────
  // Task 4 (ClickUp 86d42yxhx). Unlike the meeting-actions block above (7-day
  // catch-up range), this fires the day an item first becomes overdue --
  // compliance obligations (insurance, building, health & safety) carry more
  // real-world risk than a generic meeting action, so immediate alerting was
  // the deliberate choice. Dedup via last_reminded_at, same weekly-window
  // mechanism as meeting actions -- at most once per 7-day window while an
  // item stays unresolved.
  const complianceReminderCutoff = new Date();
  complianceReminderCutoff.setDate(complianceReminderCutoff.getDate() - 7);
  const complianceReminderCutoffISO = complianceReminderCutoff.toISOString();

  const { data: overdueCompliance } = await db
    .from('compliance_items')
    .select('id, name, category, due_date, responsible_name, last_reminded_at')
    .lt('due_date', today)
    .or(`last_reminded_at.is.null,last_reminded_at.lt.${complianceReminderCutoffISO}`);

  const complianceReminderLog: string[] = [];
  const complianceSkippedLog:  string[] = [];

  for (const item of remindersPaused ? [] : (overdueCompliance ?? [])) {
    const categoryLabel = (item.category as string ?? 'other').replace(/_/g, ' ');

    if (!item.responsible_name) {
      complianceSkippedLog.push(`SKIP (no assignee) — "${item.name}"`);
      await notify(
        trusteeEmails,
        `Compliance reminder could not be sent — check assignee`,
        `Tēnā koutou,\n\n` +
        `MaraeHub could not send an overdue-compliance reminder for the item below, ` +
        `because it has no responsible person on file.\n\n` +
        `Item: ${item.name}\n` +
        `Category: ${categoryLabel}\n` +
        `Assigned to: (none)\n` +
        `Due: ${fmtDate(item.due_date)}\n\n` +
        `Please assign this item to someone, or arrange renewal directly.` +
        footer(),
      );
      await db.from('compliance_items').update({ last_reminded_at: new Date().toISOString() }).eq('id', item.id);
      continue;
    }

    const name = item.responsible_name.trim();
    const [profileRes, contactRes] = await Promise.all([
      db.from('profiles').select('id, email, role').eq('full_name', name).maybeSingle(),
      db.from('contacts').select('email').eq('full_name', name).maybeSingle(),
    ]);
    const email = profileRes.data?.email || contactRes.data?.email || null;

    if (!email) {
      complianceSkippedLog.push(`SKIP (no email found for "${name}") — "${item.name}"`);
      await notify(
        trusteeEmails,
        `Compliance reminder could not be sent — check assignee`,
        `Tēnā koutou,\n\n` +
        `MaraeHub could not send an overdue-compliance reminder for the item below, ` +
        `because no email address could be found for the responsible person on file.\n\n` +
        `Item: ${item.name}\n` +
        `Category: ${categoryLabel}\n` +
        `Assigned to: "${name}"\n` +
        `Due: ${fmtDate(item.due_date)}\n\n` +
        `Please check that this name matches a trustee or contact's full name exactly, ` +
        `or reassign the item to someone with an email on file.` +
        footer(),
      );
      await db.from('compliance_items').update({ last_reminded_at: new Date().toISOString() }).eq('id', item.id);
      continue;
    }

    const daysOverdue = Math.round(
      (new Date(today + 'T12:00:00').getTime() - new Date(item.due_date + 'T12:00:00').getTime()) / 86400000
    );

    const body =
      `Tēnā koe ${name},\n\n` +
      `This is a reminder that a compliance item assigned to you is now ${daysOverdue} day${daysOverdue !== 1 ? 's' : ''} overdue.\n\n` +
      `Item: ${item.name}\n` +
      `Category: ${categoryLabel}\n` +
      `Due: ${fmtDate(item.due_date)}\n\n` +
      `Please log in to MaraeHub to arrange renewal or update this item.` +
      footer();

    await notify([email], `Overdue compliance reminder — ${item.name}`, body);
    complianceReminderLog.push(`SENT — "${item.name}" to ${name} (${email})`);
    await db.from('compliance_items').update({ last_reminded_at: new Date().toISOString() }).eq('id', item.id);
  }

  // ── Auto-trigger workflows ──────────────────────────────────────────────────
  // Window: overdue up to 30 days back through 14 days ahead.
  // The "already has active workflow" check prevents duplicate creation on
  // subsequent daily runs.

  const workflowLog: string[] = [];
  const skippedLog:  string[] = [];

  // Load all active templates with their steps in one query
  const { data: templateRows } = await db
    .from('workflow_templates')
    .select('id, name, category, workflow_steps(id, title, description, step_order)')
    .eq('is_active', true);

  const templates: Template[] = (templateRows ?? []).map(t => ({ id: t.id, name: t.name }));

  // Service reminders in the auto-trigger window with opt-in enabled
  const { data: autoReminders, error: autoErr } = await db
    .from('service_reminders')
    .select('id, type, due_date, notes, assets(id, name, category)')
    .eq('auto_workflow_enabled', true)
    .not('due_date', 'is', null)
    .gte('due_date', offsetDate(-30))   // no older than 30 days overdue
    .lte('due_date', offsetDate(14));   // up to 14 days ahead

  if (autoErr) {
    skippedLog.push(`ERROR — could not query service_reminders: ${autoErr.message}`);
  }

  for (const reminder of autoReminders ?? []) {
    const asset       = reminder.assets as { id: string; name: string; category: string } | null;
    const assetName   = asset?.name     ?? 'Unknown Asset';
    const assetCat    = asset?.category ?? 'Other';

    // Skip if an active workflow_instance is already linked to this reminder
    const { data: existing } = await db
      .from('workflow_instances')
      .select('id')
      .eq('entity_type', 'service_reminder')
      .eq('entity_id', reminder.id)
      .eq('status', 'active')
      .maybeSingle();

    if (existing) {
      skippedLog.push(
        `SKIP (active workflow exists ${existing.id}) — "${reminder.type}" on ${assetName}`,
      );
      continue;
    }

    // Match best-fit workflow template
    const matched = matchTemplate(reminder.type, assetCat, templates);
    if (!matched) {
      skippedLog.push(`SKIP (no template matched) — "${reminder.type}" on ${assetName}`);
      continue;
    }

    const templateRow  = (templateRows ?? []).find(t => t.id === matched.id);
    const steps        = (templateRow?.workflow_steps ?? [])
      .slice()
      .sort((a: { step_order: number }, b: { step_order: number }) => a.step_order - b.step_order);

    const instanceName = `${matched.name} — ${assetName} (auto)`;

    // 1. Create workflow instance
    const { data: instance, error: instErr } = await db
      .from('workflow_instances')
      .insert({
        template_id:  matched.id,
        name:         instanceName,
        due_date:     reminder.due_date,
        status:       'active',
        progress_pct: 0,
        entity_type:  'service_reminder',
        entity_id:    reminder.id,
        entity_name:  `${reminder.type} — ${assetName}`,
        trigger_type: 'auto',
        trigger_date: today,
      })
      .select()
      .single();

    if (instErr || !instance) {
      skippedLog.push(
        `ERROR (workflow_instance insert failed) — "${reminder.type}": ${instErr?.message}`,
      );
      continue;
    }

    // 2. Create parent task
    const { data: parentTask, error: parentErr } = await db
      .from('tasks')
      .insert({
        title:                instanceName,
        status:               'open',
        due_date:             reminder.due_date,
        workflow_instance_id: instance.id,
      })
      .select()
      .single();

    if (parentErr || !parentTask) {
      skippedLog.push(
        `ERROR (parent task insert failed) — instance ${instance.id}: ${parentErr?.message}`,
      );
      continue;
    }

    // 3. Create subtasks from template steps
    if (steps.length > 0) {
      const subtasks = steps.map((s: { title: string; description: string | null; step_order: number }) => ({
        title:                s.title,
        description:          s.description ?? null,
        status:               'open',
        due_date:             reminder.due_date,
        workflow_instance_id: instance.id,
        workflow_step_order:  s.step_order,
        parent_task_id:       parentTask.id,
      }));

      const { error: subErr } = await db.from('tasks').insert(subtasks);
      if (subErr) {
        skippedLog.push(`WARN (subtasks failed) — instance ${instance.id}: ${subErr.message}`);
      }
    }

    workflowLog.push(
      `CREATED — "${instanceName}" | template: ${matched.name} | ${steps.length} steps` +
      ` | reminder: "${reminder.type}" on ${assetName} | due: ${reminder.due_date}`,
    );
  }

  // ── Null-value drift check (ClickUp 86d3u7790, Stage 1) ─────────────────
  // The 6 field/table pairs from the null-field crash audit (commits
  // f89e76d, a345f77), narrowed to the 7 fields the app's own code actually
  // validates as required — a null there can only mean something bypassed
  // that validation (direct SQL, a migration, a regression), not routine
  // use. The other 8 audited fields (all of meetings', plus
  // resolutions.resolution_number, meeting_actions.assigned_to,
  // interest_register.related_matter) are legitimately optional — the app
  // itself still writes null for them on every blank-field save, so
  // checking those would fire on routine, non-buggy usage and break
  // "silent unless genuine risk found." meetings has no qualifying field
  // under this reading and is correctly absent from this check.
  const [
    resolutionsNull,
    meetingActionsNull,
    interestRegisterNull,
    serviceRemindersNull,
    noticesNull,
  ] = await Promise.all([
    db.from('resolutions').select('id, description').is('description', null),
    db.from('meeting_actions').select('id, description').is('description', null),
    db.from('interest_register').select('id, trustee_name, nature_of_interest').or('trustee_name.is.null,nature_of_interest.is.null'),
    db.from('service_reminders').select('id, type').is('type', null),
    db.from('notices').select('id, title, body').or('title.is.null,body.is.null'),
  ]);

  const driftFindings: { table: string; field: string; id: string }[] = [];

  for (const row of resolutionsNull.data ?? []) {
    driftFindings.push({ table: 'resolutions', field: 'description', id: row.id });
  }
  for (const row of meetingActionsNull.data ?? []) {
    driftFindings.push({ table: 'meeting_actions', field: 'description', id: row.id });
  }
  for (const row of interestRegisterNull.data ?? []) {
    if (row.trustee_name === null) driftFindings.push({ table: 'interest_register', field: 'trustee_name', id: row.id });
    if (row.nature_of_interest === null) driftFindings.push({ table: 'interest_register', field: 'nature_of_interest', id: row.id });
  }
  for (const row of serviceRemindersNull.data ?? []) {
    driftFindings.push({ table: 'service_reminders', field: 'type', id: row.id });
  }
  for (const row of noticesNull.data ?? []) {
    if (row.title === null) driftFindings.push({ table: 'notices', field: 'title', id: row.id });
    if (row.body === null) driftFindings.push({ table: 'notices', field: 'body', id: row.id });
  }

  if (driftFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily data check found ${driftFindings.length} record${driftFindings.length !== 1 ? 's' : ''} with a required field unexpectedly empty. This shouldn't be possible through normal use of the app — worth a look.\n\n` +
      driftFindings.map(f => `- ${f.table}.${f.field} — row ${f.id}`).join('\n') +
      `\n\nPlease check these records directly in the database.` +
      footer();

    await notifyAdmin(`Data drift check — ${driftFindings.length} issue${driftFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'null_value_drift',
    findings_count: driftFindings.length,
    details: driftFindings,
  });

  // ── Orphaned records check (ClickUp 86d3u7790, Stage 2a) ────────────────
  // FK-shaped uuid columns with no enforced foreign key constraint (confirmed
  // via a real information_schema.table_constraints audit, not assumed) —
  // narrowed to the 4 genuine candidates: uuid-typed, non-polymorphic (no
  // companion *_type column), and not already covered by a real FK. Excludes
  // every text-typed "*_by"/"assigned_to" column (freeform names, not row
  // IDs) and every polymorphic *_id/*_type pair (goal_links.link_id,
  // finance_income.source_id, workflow_instances.entity_id,
  // notification_log.entity_id) — a single-table check would be wrong for
  // those since the target table varies by row.
  //
  // PostgREST can't embed across these columns to do the join server-side
  // (no declared FK for it to detect — same root cause as the
  // service_reminders/assets gap found on Opeke, ClickUp 86d3wreta), so this
  // fetches each side and diffs in JS instead.
  const [
    profileIds,
    bookingFeedbackRows,
    feedbackRows,
    riskRegisterRows,
    workflowInstancesRows,
  ] = await Promise.all([
    db.from('profiles').select('id'),
    db.from('booking_feedback').select('id, user_id').not('user_id', 'is', null),
    db.from('feedback').select('id, user_id').not('user_id', 'is', null),
    db.from('risk_register').select('id, trustee_id').not('trustee_id', 'is', null),
    db.from('workflow_instances').select('id, created_by').not('created_by', 'is', null),
  ]);

  const validProfileIds = new Set((profileIds.data ?? []).map(p => p.id));

  // Each of the 5 queries above is checked for .error explicitly. A failed
  // query (e.g. a column that doesn't exist on this project — exactly what
  // happened on Opeke, ClickUp 86d3wreta-adjacent finding logged separately)
  // pushes a distinct schema_error-style finding instead of silently
  // contributing nothing via `?? []`, which would otherwise make a broken
  // check indistinguishable from a genuinely clean one. If profiles itself
  // fails, validProfileIds would be an empty Set — diffing against that
  // would flag every non-null row in every candidate table as a false-
  // positive orphan, so all 4 diff loops are skipped entirely in that case,
  // not just left to run against an empty set.
  const orphanFindings: { table: string; field: string; id?: string; error?: string }[] = [];

  if (profileIds.error) {
    orphanFindings.push({ table: 'profiles', field: 'id', error: 'query failed' });
  }

  if (bookingFeedbackRows.error) {
    orphanFindings.push({ table: 'booking_feedback', field: 'user_id', error: 'query failed' });
  } else if (!profileIds.error) {
    for (const row of bookingFeedbackRows.data ?? []) {
      if (!validProfileIds.has(row.user_id)) orphanFindings.push({ table: 'booking_feedback', field: 'user_id', id: row.id });
    }
  }

  if (feedbackRows.error) {
    orphanFindings.push({ table: 'feedback', field: 'user_id', error: 'query failed' });
  } else if (!profileIds.error) {
    for (const row of feedbackRows.data ?? []) {
      if (!validProfileIds.has(row.user_id)) orphanFindings.push({ table: 'feedback', field: 'user_id', id: row.id });
    }
  }

  if (riskRegisterRows.error) {
    orphanFindings.push({ table: 'risk_register', field: 'trustee_id', error: 'query failed' });
  } else if (!profileIds.error) {
    for (const row of riskRegisterRows.data ?? []) {
      if (!validProfileIds.has(row.trustee_id)) orphanFindings.push({ table: 'risk_register', field: 'trustee_id', id: row.id });
    }
  }

  if (workflowInstancesRows.error) {
    orphanFindings.push({ table: 'workflow_instances', field: 'created_by', error: 'query failed' });
  } else if (!profileIds.error) {
    for (const row of workflowInstancesRows.data ?? []) {
      if (!validProfileIds.has(row.created_by)) orphanFindings.push({ table: 'workflow_instances', field: 'created_by', id: row.id });
    }
  }

  if (orphanFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily orphaned-records check found ${orphanFindings.length} issue${orphanFindings.length !== 1 ? 's' : ''} — either a dangling reference or a check that failed to run. This shouldn't happen through normal use of the app — worth a look.\n\n` +
      orphanFindings.map(f => f.error
        ? `- ${f.table}.${f.field} — check could not run (${f.error})`
        : `- ${f.table}.${f.field} — row ${f.id}`
      ).join('\n') +
      `\n\nPlease check these records directly in the database.` +
      footer();

    await notifyAdmin(`Orphaned record check — ${orphanFindings.length} issue${orphanFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'orphaned_records',
    findings_count: orphanFindings.length,
    details: orphanFindings,
  });

  // ── Single-row-table invariant check (ClickUp 86d3u7790, Stage 2b) ──────
  // Real incident this protects against: marae_settings silently had 2
  // rows, and the app picked one at random (whichever Postgres returned
  // first to an unordered .limit(1).single()/.maybeSingle()), showing the
  // wrong marae's details.
  //
  // Audited every .single()/.maybeSingle() call across src/ (16 total) for
  // the specific pattern that let that happen: no filter at all before the
  // call, so nothing narrows the result to one row on its own — the table
  // itself has to actually hold exactly one row. 14 of 16 are ordinary
  // filtered per-row lookups (.eq('id', x) etc.) and aren't candidates.
  // Exactly 2 are genuine unscoped singleton reads: marae_settings and
  // finance_balance_sheet (FinanceManager.js, drives bsId for later
  // update/insert calls). Neither has an entity_id/tenant-scoping column
  // (confirmed via information_schema.columns), so both are real global-
  // per-project singletons, not "one per something."
  //
  // Flags count > 1 only, not count !== 1. finance_balance_sheet
  // legitimately has 0 rows until a trustee first saves the balance sheet
  // form (FinanceManager.js: `if (bs) {...}` else empty form, insert on
  // first save) — flagging 0 would be a false alarm on a normal, non-buggy
  // empty state, breaking "silent unless genuine risk found." Only a
  // duplicate row (the actual incident this check exists to catch) is a
  // genuine finding.
  const [
    maraeSettingsCount,
    financeBalanceSheetCount,
  ] = await Promise.all([
    db.from('marae_settings').select('id', { count: 'exact', head: true }),
    db.from('finance_balance_sheet').select('id', { count: 'exact', head: true }),
  ]);

  const singleRowFindings: { table: string; row_count?: number; error?: string }[] = [];

  if (maraeSettingsCount.error) {
    singleRowFindings.push({ table: 'marae_settings', error: 'query failed' });
  } else if ((maraeSettingsCount.count ?? 0) > 1) {
    singleRowFindings.push({ table: 'marae_settings', row_count: maraeSettingsCount.count ?? undefined });
  }

  if (financeBalanceSheetCount.error) {
    singleRowFindings.push({ table: 'finance_balance_sheet', error: 'query failed' });
  } else if ((financeBalanceSheetCount.count ?? 0) > 1) {
    singleRowFindings.push({ table: 'finance_balance_sheet', row_count: financeBalanceSheetCount.count ?? undefined });
  }

  if (singleRowFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily data check found ${singleRowFindings.length} table${singleRowFindings.length !== 1 ? 's' : ''} that should hold exactly one row but ${singleRowFindings.length !== 1 ? "don't" : "doesn't"}. This shouldn't be possible through normal use of the app — worth a look.\n\n` +
      singleRowFindings.map(f => f.error
        ? `- ${f.table} — check could not run (${f.error})`
        : `- ${f.table} — ${f.row_count} rows found, expected exactly 1`
      ).join('\n') +
      `\n\nPlease check this table directly in the database.` +
      footer();

    await notifyAdmin(`Single-row table check — ${singleRowFindings.length} issue${singleRowFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'single_row_invariant',
    findings_count: singleRowFindings.length,
    details: singleRowFindings,
  });

  // ── Cron health check (ClickUp 86d3u7790, Stage 2c — Layers 1 + 2) ───────
  // Confirms the monthly lock-monthly-kpi-snapshot cron job is actually
  // firing AND actually doing its work, not just registered — registration
  // alone (cron.job.active) says nothing about whether runs are succeeding,
  // and (per Layer 1's own limitation below) a "succeeded" dispatch says
  // nothing about whether the function itself completed.
  //
  // Layer 1 — did cron dispatch it? check_cron_job_last_success() (migration
  // 20260803000000) reads cron.job_run_details via a SECURITY DEFINER
  // wrapper, since PostgREST has no direct access to the cron schema
  // (confirmed empirically — see that migration's header). net.http_post is
  // fire-and-forget, so "succeeded" here only proves the HTTP call was
  // dispatched without error, not that the edge function itself completed.
  //
  // Layer 2 — did the function's own work actually land? Cross-references a
  // real row in module_kpi_snapshots, the job's own output table — the same
  // principle Stage 1 already established with system_check_log. Keyed on
  // locked_at (the real insert timestamp), never snapshot_month —
  // snapshot_month is deliberately the first day of the *previous* calendar
  // month (firstDayOfPreviousMonth(), lock-monthly-kpi-snapshot/index.ts),
  // confirmed live on both projects (2026-08-01 run → snapshot_month
  // 2026-07-01) — using it here would misread every legitimate row as
  // ~30+ days stale.
  //
  // Both layers write into one cronFindings array / one system_check_log
  // row (check_name: 'cron_health'), tagged by `layer` — matches the task's
  // original design ("flag a finding if either layer fails").
  //
  // Still unresolved, deliberately out of scope here: this check cannot
  // validate check-deadlines' own liveness (if check-deadlines itself stops
  // firing, so does the code that would notice) — neither option the task
  // raised for that has been decided. Tracked in 86d3u7790, not closed by
  // this commit.
  //
  // 35-day threshold (both layers), not 31: the job runs on the 1st of each
  // month at 00:05 UTC. The longest legitimate gap between two successful
  // runs is one full calendar month, plus this check itself only runs once
  // a day at 08:00 UTC — 35 days gives slack for month-length variance and
  // the daily cadence of this check without masking a genuinely missed run.
  // maraehub-lock-kpi-snapshot exclusion (14yhc7kw74b): if this project's
  // own registry entry excludes the job, skip the RPC/snapshot queries
  // below entirely (the job genuinely doesn't exist here, so "checking" it
  // would just be querying for data that was never going to exist) and log
  // one exempt entry with the reason instead.
  const LOCK_KPI_SNAPSHOT_EXCLUDED = EXCLUDED_JOB_NAMES.has('maraehub-lock-kpi-snapshot');
  const lockKpiSnapshotExemptReason = CURRENT_DEPLOYMENT.excluded_jobs.find(e => e.name === 'maraehub-lock-kpi-snapshot')?.reason ?? '';

  const cronFindings: { job: string; layer: 1 | 2; last_success: string | null; days_since: number | null; error?: string }[] = [];
  const cronExempt: { job: string; exempt: true; reason: string }[] = [];

  if (LOCK_KPI_SNAPSHOT_EXCLUDED) {
    cronExempt.push({ job: 'lock-monthly-kpi-snapshot', exempt: true, reason: lockKpiSnapshotExemptReason });
  } else {
    const { data: lastCronSuccess, error: cronErr } = await db.rpc(
      'check_cron_job_last_success',
      { job_name_pattern: '%lock-monthly-kpi-snapshot%' },
    );

    if (cronErr) {
      cronFindings.push({ job: 'lock-monthly-kpi-snapshot', layer: 1, last_success: null, days_since: null, error: cronErr.message });
    } else {
      const daysSince = lastCronSuccess
        ? Math.floor((Date.now() - new Date(lastCronSuccess).getTime()) / 86400000)
        : null;

      // null means the job has never once succeeded — as much a finding as a
      // stale one, and daysSince has no numeric value to threshold against.
      if (daysSince === null || daysSince > 35) {
        cronFindings.push({
          job:          'lock-monthly-kpi-snapshot',
          layer:        1,
          last_success: lastCronSuccess,
          days_since:   daysSince,
        });
      }
    }

    const { data: lastSnapshot, error: snapshotErr } = await db
      .from('module_kpi_snapshots')
      .select('locked_at')
      .order('locked_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (snapshotErr) {
      cronFindings.push({ job: 'lock-monthly-kpi-snapshot', layer: 2, last_success: null, days_since: null, error: snapshotErr.message });
    } else {
      const daysSinceSnapshot = lastSnapshot?.locked_at
        ? Math.floor((Date.now() - new Date(lastSnapshot.locked_at).getTime()) / 86400000)
        : null;

      if (daysSinceSnapshot === null || daysSinceSnapshot > 35) {
        cronFindings.push({
          job:          'lock-monthly-kpi-snapshot',
          layer:        2,
          last_success: lastSnapshot?.locked_at ?? null,
          days_since:   daysSinceSnapshot,
        });
      }
    }
  }

  if (cronFindings.length > 0) {
    const layerLabel = (l: 1 | 2) => l === 1 ? 'cron dispatch' : 'function completion';
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily cron health check found ${cronFindings.length} issue${cronFindings.length !== 1 ? 's' : ''} with a scheduled job. This shouldn't happen through normal operation — worth a look.\n\n` +
      cronFindings.map(f => f.error
        ? `- ${f.job} (layer ${f.layer}: ${layerLabel(f.layer)}) — check could not run (${f.error})`
        : `- ${f.job} (layer ${f.layer}: ${layerLabel(f.layer)}) — last success: ${f.last_success ?? 'never'}${f.days_since !== null ? ` (${f.days_since} days ago)` : ''}`
      ).join('\n') +
      `\n\nPlease check this job directly in the database (cron.job_run_details, module_kpi_snapshots).` +
      footer();

    await notifyAdmin(`Cron health check — ${cronFindings.length} issue${cronFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'cron_health',
    findings_count: cronFindings.length,
    details: [...cronFindings, ...cronExempt],
  });

  // ── Orphaned auth accounts check (ClickUp 86d3u7790) ──────────────────────
  // Catches the bug class behind Tineka's original login dead-end: an
  // auth.users row with no matching profiles row surfaces in-app as a
  // permanent "Could not load your profile" failure. auth schema isn't
  // reachable via PostgREST, so this goes through a SECURITY DEFINER RPC
  // (public.find_orphaned_auth_users(), migration 20260805010000) - same
  // wall and same fix pattern as Stage 2c's cron.job access.
  //
  // Checks all of auth.users, not filtered to trustees: when the profile
  // row is missing, role is unknowable (it lives on profiles, not
  // auth.users), and every case hits the same dead-end regardless of what
  // role they'd have had.
  const { data: orphanedAuthRows, error: orphanedAuthErr } = await db.rpc('find_orphaned_auth_users');

  const orphanedAuthFindings: { id?: string; email?: string; created_at?: string; error?: string }[] = [];

  if (orphanedAuthErr) {
    orphanedAuthFindings.push({ error: 'query failed' });
  } else {
    for (const row of orphanedAuthRows ?? []) {
      orphanedAuthFindings.push({ id: row.id, email: row.email, created_at: row.created_at });
    }
  }

  if (orphanedAuthFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily check found ${orphanedAuthFindings.length} auth account${orphanedAuthFindings.length !== 1 ? 's' : ''} with no matching profile — anyone in this state hits a permanent "Could not load your profile" dead-end on login.\n\n` +
      orphanedAuthFindings.map(f => f.error
        ? `- check could not run (${f.error})`
        : `- ${f.email} — account created ${f.created_at}, id ${f.id}`
      ).join('\n') +
      `\n\nRecommended fix: insert a profiles row for each (same shape as the 2026-06-17 backfill), or investigate why one didn't exist already.` +
      footer();

    await notifyAdmin(`Orphaned auth account check — ${orphanedAuthFindings.length} issue${orphanedAuthFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'orphaned_auth_users',
    findings_count: orphanedAuthFindings.length,
    details: orphanedAuthFindings,
  });

  // ── Schema drift check (ClickUp 86d3u7790, Stage 2d) ──────────────────────
  // schema.sql vs. live database - a table/column existing in one but not
  // the other. information_schema isn't reachable via PostgREST (confirmed:
  // HTTP 406 on Accept-Profile: information_schema), same wall as cron/auth,
  // so this goes through a SECURITY DEFINER RPC
  // (public.get_public_schema_columns(), migration 20260811000000),
  // mirroring the pg_class/pg_attribute query already used to build
  // schema.sql itself.
  //
  // EXPECTED_SCHEMA is generated from schema.sql by
  // scripts/generate-expected-schema.js, committed as expectedSchema.ts -
  // not read live, since check-deadlines has no filesystem access to the
  // repo at runtime. Nothing enforces the generator gets re-run when
  // schema.sql changes - a named, not-solved limitation (see ClickUp task).
  //
  // Scoped to table/column names only, not types/constraints/defaults -
  // matches exactly what was asked. Runs identically on both projects: a
  // real difference between them (e.g. Tineka lagging behind Opeke on an
  // untracked migration) is a genuine finding, not a false positive.
  const { data: liveColumnsRows, error: schemaDriftErr } = await db.rpc('get_public_schema_columns');

  const schemaDriftFindings: { type: string; table: string; column?: string; error?: string }[] = [];

  if (schemaDriftErr) {
    schemaDriftFindings.push({ type: 'query_failed', table: '(all)', error: schemaDriftErr.message });
  } else {
    const liveSchema: Record<string, Set<string>> = {};
    for (const row of liveColumnsRows ?? []) {
      if (!liveSchema[row.table_name]) liveSchema[row.table_name] = new Set();
      liveSchema[row.table_name].add(row.column_name);
    }

    const expectedTables = Object.keys(EXPECTED_SCHEMA);
    const liveTables = Object.keys(liveSchema);

    for (const table of expectedTables) {
      if (!liveSchema[table]) schemaDriftFindings.push({ type: 'missing_table_in_db', table });
    }
    for (const table of liveTables) {
      if (!EXPECTED_SCHEMA[table]) schemaDriftFindings.push({ type: 'missing_table_in_schema_sql', table });
    }

    for (const table of expectedTables) {
      if (!liveSchema[table]) continue; // already flagged above as missing_table_in_db
      for (const column of EXPECTED_SCHEMA[table]) {
        if (!liveSchema[table].has(column)) {
          schemaDriftFindings.push({ type: 'missing_column_in_db', table, column });
        }
      }
      for (const column of liveSchema[table]) {
        if (!EXPECTED_SCHEMA[table].includes(column)) {
          schemaDriftFindings.push({ type: 'missing_column_in_schema_sql', table, column });
        }
      }
    }
  }

  // Allowlist for genuine, deliberate, individually-verified cross-project
  // asymmetries -- same discipline as security_access_control's ALLOWED_*
  // lists (maintained here, not derived from schema.sql comments, since
  // check-deadlines has no filesystem access to read those at runtime).
  // This is the FIRST exception to this check's original design (see the
  // comment above: "a real difference between them... is a genuine
  // finding, not a false positive") -- add sparingly, and only for a
  // difference that's been confirmed real and deliberate, not assumed.
  const SCHEMA_DRIFT_ALLOWLIST: { type: string; table: string; column?: string; reason: string }[] = [
    { type: 'missing_column_in_schema_sql', table: 'profiles', column: 'last_sign_in_at',
      reason: 'Real column on Tineka only -- confirmed absent on Opeke via direct information_schema query, 15 Sept 2026. schema.sql documents Opeke, so its absence there is correct, not drift. Same asymmetry class as get-tineka-session/community-auto-login being Opeke-only for their own documented reasons.' },
  ];

  const filteredSchemaDriftFindings = schemaDriftFindings.filter(f =>
    !SCHEMA_DRIFT_ALLOWLIST.some(a => a.type === f.type && a.table === f.table && a.column === f.column)
  );

  if (await shouldAlert(db, 'schema_drift', filteredSchemaDriftFindings)) {
    const label = await maraeLabel(db);
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily schema check found ${filteredSchemaDriftFindings.length} difference${filteredSchemaDriftFindings.length !== 1 ? 's' : ''} between schema.sql and the live database. This shouldn't happen through normal use of the app — worth a look.\n\n` +
      filteredSchemaDriftFindings.map(f => f.error
        ? `- check could not run (${f.error})`
        : f.column
          ? `- ${f.type} — ${f.table}.${f.column}`
          : `- ${f.type} — ${f.table}`
      ).join('\n') +
      `\n\nPlease update schema.sql or the live database directly, then regenerate expectedSchema.ts (scripts/generate-expected-schema.js) if schema.sql changed.` +
      footer();

    await notifyAdmin(`Schema drift check — ${filteredSchemaDriftFindings.length} difference${filteredSchemaDriftFindings.length !== 1 ? 's' : ''} found${label}`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'schema_drift',
    findings_count: filteredSchemaDriftFindings.length,
    details: filteredSchemaDriftFindings,
  });

  // ── Security/access-control check (ClickUp 86d3u7790, Stage 3) ───────────
  // Check A: any RLS policy in public granting the anon role that isn't on
  // the reviewed allowlist below. Check B: any SECURITY DEFINER function
  // whose actual grants don't match the reviewed allowlist below.
  //
  // Allowlists are maintained here, not derived from migration-file
  // comments - check-deadlines has no filesystem/git access to read those
  // at runtime, and this session's own real bugs proved comments can't be
  // trusted even when they exist (find_orphaned_auth_users' comment claimed
  // a lockdown that wasn't real for a full week). Each entry below was
  // individually verified live before being added, not assumed correct.
  const ALLOWED_ANON_POLICIES: { table: string; policy: string; reason: string }[] = [
    // First real entry as of 11 September 2026 - a genuine, deliberate
    // need, not a default to silence a finding (per the note this replaces).
    { table: 'login_attempts', policy: 'login_attempts: anon and authenticated can insert',
      reason: 'Insert-only, no select/update/delete for anon (14yhc7kpfz3 Step 2) - a login attempt happens before any session exists, so the client is necessarily on the anon key at that point. Table has no select policy for anon at all, confirmed via the migration\'s own verify script - RLS silently returns empty rather than real rows for any anon SELECT.' },
  ];

  const ALLOWED_SECURITY_DEFINER_GRANTS: { function: string; grantees: string[]; reason: string }[] = [
    { function: 'current_is_it_helping', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_area_depth', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_area_usage', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_device_and_errors', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_follow_return', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_is_it_helping', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_trustee_activity', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_trustee_ai_uses', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'get_trustee_last_seen', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'take_weekly_counts', grantees: ['postgres', 'service_role'],
      reason: 'Founder View / usage-tracking function (Dec 2026). Counts only, locked to service_role - grants checked on Terere 2 Jan 2027.' },
    { function: 'log_app_error', grantees: ['authenticated', 'postgres', 'service_role'],
      reason: 'Usage-tracking write function (Dec 2026). Signed-in trustees record screen use or errors from the app; anon has no access - grants checked on Terere 2 Jan 2027.' },
    { function: 'log_area_device', grantees: ['authenticated', 'postgres', 'service_role'],
      reason: 'Usage-tracking write function (Dec 2026). Signed-in trustees record screen use or errors from the app; anon has no access - grants checked on Terere 2 Jan 2027.' },
    { function: 'log_area_seconds', grantees: ['authenticated', 'postgres', 'service_role'],
      reason: 'Usage-tracking write function (Dec 2026). Signed-in trustees record screen use or errors from the app; anon has no access - grants checked on Terere 2 Jan 2027.' },
    { function: 'log_form_event', grantees: ['authenticated', 'postgres', 'service_role'],
      reason: 'Usage-tracking write function (Dec 2026). Signed-in trustees record screen use or errors from the app; anon has no access - grants checked on Terere 2 Jan 2027.' },
    { function: 'find_orphaned_auth_users', grantees: ['postgres', 'service_role'],
      reason: 'Returns real trustee email addresses - locked 5 Aug 2026' },
    { function: 'get_public_schema_columns', grantees: ['postgres', 'service_role'],
      reason: 'Schema introspection - locked 11 Aug 2026' },
    { function: 'issue_action_reminder_token', grantees: ['postgres', 'service_role'],
      reason: 'Mediated by mark-action-done edge function, never called directly by clients' },
    { function: 'redeem_action_reminder_token', grantees: ['postgres', 'service_role'],
      reason: 'Mediated by mark-action-done edge function, never called directly by clients' },
    { function: 'get_trustee_login_activity', grantees: ['postgres', 'service_role'],
      reason: 'Returns real trustee PII - locked 12 Aug 2026, closed a confirmed live exploit on Opeke' },
    { function: 'check_cron_job_last_success', grantees: ['postgres', 'service_role'],
      reason: 'Locked 12 Aug 2026 - leaked cron run timing to anon, no legitimate reason found for it to stay open' },
    { function: 'get_unavailable_dates', grantees: ['postgres', 'service_role', 'authenticated'],
      reason: 'Returns date ranges only (approved bookings + blocked dates), no names or details. Lets community members see which dates are taken, since they can only read their own bookings. anon/public revoked. Added 8 Nov 2026.' },
    { function: 'get_marae_display', grantees: ['postgres', 'service_role', 'authenticated'],
      reason: 'Returns marae name and location only. marae_settings is trustee-read-only, but community members need the name for the header and feedback forms. anon/public revoked. Added 8 Nov 2026.' },
    { function: 'get_meeting_entity_id', grantees: ['postgres', 'service_role', 'authenticated'],
      reason: 'Confirmed via pg_policies: referenced directly inside resolutions/meeting_actions RLS policies. authenticated needs EXECUTE for real trustee queries against those tables to work under RLS at all. anon/public revoked 12 Aug 2026 - no anon-role policy anywhere references either table.' },
    { function: 'handle_new_auth_user', grantees: ['postgres', 'service_role'],
      reason: 'Trigger function - Postgres refuses non-trigger invocation regardless of grants, and a trigger does not need EXECUTE for the roles that fire it. Live on Opeke, Terere and Test it is already locked to owner + service_role, the tightest setting. Expected grants updated to match 12 Nov 2026 (alert triage); previously listed the old broad grant, which made this check flag the safer setting as a mismatch.' },
    { function: 'update_last_sign_in', grantees: ['postgres', 'service_role'],
      reason: 'Same as handle_new_auth_user - trigger function, locked to owner + service_role where it exists (Test only today; absent on Opeke and Terere, see ClickUp 86d426k1j). Expected grants updated 12 Nov 2026.' },
    { function: 'get_anon_granted_policies', grantees: ['postgres', 'service_role'],
      reason: 'This check\'s own Check-A RPC - locked to service_role from creation, 12 Aug 2026' },
    { function: 'get_security_definer_function_grants', grantees: ['postgres', 'service_role'],
      reason: 'This check\'s own Check-B RPC - locked to service_role from creation, 12 Aug 2026' },
    { function: 'get_storage_buckets', grantees: ['postgres', 'service_role'],
      reason: 'Stage 4 process/config safety check\'s own RPC - locked to service_role from creation, 14 Aug 2026. Caught flagging itself in this same allowlist during Stage 4\'s own manual verification, same self-referential gap Check-A/Check-B hit during Stage 3\'s build.' },
    { function: 'check_column_generated', grantees: ['postgres', 'service_role'],
      reason: 'Dead-field check\'s own RPC (86d438jjv check #2) - shipped 20 Aug 2026 with an incorrectly-reasoned default PUBLIC grant (its own migration comment wrongly claimed check_cron_job_last_success was left PUBLIC as precedent - it was not, see that entry above). Locked to service_role same night, caught by this exact check flagging itself as security_definer_not_allowlisted.' },
    { function: 'close_linked_task', grantees: ['postgres', 'service_role'],
      reason: 'Automation Engine audit (86d45fub4 F.1/F.2) - SQL equivalent of taskSync.js closeLinkedTask() for the redeem_action_reminder_token path, locked to service_role from creation, 27 Aug 2026.' },
    { function: 'get_finance_health_score', grantees: ['postgres', 'service_role', 'authenticated'],
      reason: '86d3uy01x - Board View Finance restriction. authenticated needed so standard trustees can call it directly for an admin-independent Health Score input; the function\'s own internal role=trustee check is the real auth boundary here, not a wrapping Edge Function, since this is the first SECURITY DEFINER RPC meant to be called directly by any authenticated browser client rather than only from service_role Edge Functions.' },
    { function: 'find_never_logged_in_trustees', grantees: ['postgres', 'service_role'],
      reason: '86d3u7790 Stage 5 item 2 - returns real trustee full_name/email, comparable sensitivity to find_orphaned_auth_users. Locked to service_role from creation, 29 Aug 2026.' },
    { function: 'get_schema_migrations_versions', grantees: ['postgres', 'service_role'],
      reason: 'migration_tracking_drift check\'s own RPC - version strings only, no PII, but locked to service_role from creation anyway, same discipline as every RPC this project has added.' },
    { function: 'get_storage_security_posture', grantees: ['postgres', 'service_role'],
      reason: 'This check\'s own Check-C RPC (storage.objects policies + bucket public flags, 14yhc7kv4t3 follow-up) - locked to service_role from creation, 11 Oct 2026. Same self-referential gap every prior Check-RPC in this allowlist hit during its own build.' },
    { function: 'is_trustee', grantees: ['postgres', 'service_role', 'authenticated'],
      reason: 'Referenced directly inside the profiles RLS policies (20261029000000) - authenticated needs EXECUTE for trustee-roster reads/writes to work under RLS at all. anon/public revoked 30 Oct 2026 (20261030000000) - it had kept Postgres\'s default PUBLIC grant since creation and was never explicitly locked down until this fix, same gap get_meeting_entity_id had before 12 Aug 2026.' },
  ];

  function sameGrantSet(a: string[], b: string[]): boolean {
    const as = new Set(a);
    const bs = new Set(b);
    return as.size === bs.size && [...as].every(x => bs.has(x));
  }

  // Check C: storage.objects policies for role public or anon, any
  // command (INSERT/UPDATE/DELETE/ALL/SELECT) -- a public/anon grant at
  // the storage layer bypasses every table-level RLS protection this
  // project otherwise relies on (14yhc7kv4t3: documents bucket's public
  // SELECT policy let anon enumerate every object via the list endpoint,
  // closed 11 Oct 2026). Keyed off role+cmd, not policy name -- names
  // varied across all three projects for the exact same policy during
  // that same fix (documents' old public INSERT policy was "Allow
  // inserts" on the test project, "Allow uploads" on Opeke), so a
  // name-based allowlist would be fragile in exactly the way this check
  // exists to catch. Starts empty: every bucket on every project is
  // confirmed authenticated-only as of this check's build, so there is
  // not yet one genuine case to allowlist.
  const ALLOWED_PUBLIC_STORAGE_POLICIES: { cmd: string; role: string; reason: string }[] = [];

  const [anonPoliciesRes, secDefGrantsRes, storagePostureRes] = await Promise.all([
    db.rpc('get_anon_granted_policies'),
    db.rpc('get_security_definer_function_grants'),
    db.rpc('get_storage_security_posture'),
  ]);

  const securityFindings: { type: string; table?: string; policy?: string; function?: string; grantees?: string[]; cmd?: string; role?: string; error?: string }[] = [];

  if (anonPoliciesRes.error) {
    securityFindings.push({ type: 'anon_policy_check_failed', error: anonPoliciesRes.error.message });
  } else {
    for (const row of anonPoliciesRes.data ?? []) {
      const allowed = ALLOWED_ANON_POLICIES.some(a => a.table === row.table_name && a.policy === row.policy_name);
      if (!allowed) {
        securityFindings.push({ type: 'anon_policy_not_allowlisted', table: row.table_name, policy: row.policy_name });
      }
    }
  }

  if (secDefGrantsRes.error) {
    securityFindings.push({ type: 'security_definer_grant_check_failed', error: secDefGrantsRes.error.message });
  } else {
    for (const row of secDefGrantsRes.data ?? []) {
      const entry = ALLOWED_SECURITY_DEFINER_GRANTS.find(a => a.function === row.function_name);
      if (!entry) {
        securityFindings.push({ type: 'security_definer_not_allowlisted', function: row.function_name, grantees: row.grantees });
      } else if (!sameGrantSet(entry.grantees, row.grantees)) {
        securityFindings.push({ type: 'security_definer_grant_mismatch', function: row.function_name, grantees: row.grantees });
      }
    }
  }

  if (storagePostureRes.error) {
    securityFindings.push({ type: 'storage_policy_check_failed', error: storagePostureRes.error.message });
  } else {
    for (const row of storagePostureRes.data ?? []) {
      if (row.kind !== 'policy') continue;
      for (const role of row.roles ?? []) {
        if (role !== 'public' && role !== 'anon') continue;
        const allowed = ALLOWED_PUBLIC_STORAGE_POLICIES.some(a => a.cmd === row.cmd && a.role === role);
        if (!allowed) {
          securityFindings.push({ type: 'storage_policy_not_allowlisted', policy: row.name, cmd: row.cmd, role });
        }
      }
    }
  }

  if (await shouldAlert(db, 'security_access_control', securityFindings)) {
    const label = await maraeLabel(db);
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily security check found ${securityFindings.length} issue${securityFindings.length !== 1 ? 's' : ''} with access control. This shouldn't happen through normal use of the app — worth a look.\n\n` +
      securityFindings.map(f => f.error
        ? `- ${f.type} — check could not run (${f.error})`
        : f.function
          ? `- ${f.type} — ${f.function} (grantees: ${f.grantees?.join(', ')})`
          : f.cmd
            ? `- ${f.type} — storage.objects "${f.policy}" (${f.cmd}, role: ${f.role})`
            : `- ${f.type} — ${f.table}.${f.policy}`
      ).join('\n') +
      `\n\nPlease review this directly in the database.` +
      footer();

    await notifyAdmin(`Security/access-control check — ${securityFindings.length} issue${securityFindings.length !== 1 ? 's' : ''} found${label}`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'security_access_control',
    findings_count: securityFindings.length,
    details: securityFindings,
  });

  // ── STAGE 4: PROCESS/CONFIG SAFETY ──────────────────────────────────────
  // Real gaps found while designing this stage, not theoretical: Tineka was
  // missing the meeting-attachments storage bucket entirely (CommitteeMinutes.js
  // depends on it), and missing the COMMUNITY_LOGIN_TOKEN secret entirely
  // (community-auto-login depends on it). Both confirmed live before building.

  const EXPECTED_BUCKETS = [
    'documents', 'meeting-attachments', 'compliance-docs', 'finance-receipts', 'contractor-docs',
    'emergency-response-evidence',
  ];

  // COMMUNITY_LOGIN_TOKEN is only required if community-auto-login is
  // actually expected to be deployed here (14yhc7kw74b) -- a project that
  // excludes the function has no use for the token and shouldn't be alerted
  // over it. Opeke and the test project don't exclude community-auto-login,
  // so this is unchanged for them.
  const COMMUNITY_AUTO_LOGIN_EXCLUDED = EXCLUDED_FUNCTION_NAMES.has('community-auto-login');

  const REQUIRED_SECRETS: { name: string; format?: RegExp }[] = [
    { name: 'ADMIN_ALERT_EMAIL', format: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
    { name: 'RESEND_API_KEY' },
    { name: 'FROM_EMAIL',        format: /^([^<>]+<)?[^\s@]+@[^\s@]+\.[^\s@]+>?$/ },
    { name: 'FRONTEND_URL',      format: /^https?:\/\// },
    ...(COMMUNITY_AUTO_LOGIN_EXCLUDED ? [] : [{ name: 'COMMUNITY_LOGIN_TOKEN' }]),
  ];

  const processConfigFindings: { type: string; bucket?: string; secret?: string; error?: string }[] = [];

  const bucketsRes = await db.rpc('get_storage_buckets');
  if (bucketsRes.error) {
    processConfigFindings.push({ type: 'storage_bucket_check_failed', error: bucketsRes.error.message });
  } else {
    const liveBucketIds = new Set((bucketsRes.data ?? []).map((b: { id: string }) => b.id));
    for (const bucket of EXPECTED_BUCKETS) {
      if (!liveBucketIds.has(bucket)) {
        processConfigFindings.push({ type: 'missing_storage_bucket', bucket });
      }
    }
  }

  for (const secret of REQUIRED_SECRETS) {
    const value = Deno.env.get(secret.name);
    if (!value) {
      processConfigFindings.push({ type: 'missing_required_secret', secret: secret.name });
    } else if (secret.format && !secret.format.test(value)) {
      processConfigFindings.push({ type: 'malformed_required_secret', secret: secret.name });
    }
  }

  if (processConfigFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily process/config safety check found ${processConfigFindings.length} issue${processConfigFindings.length !== 1 ? 's' : ''}. This shouldn't happen through normal use of the app — worth a look.\n\n` +
      processConfigFindings.map(f => f.error
        ? `- ${f.type} — check could not run (${f.error})`
        : f.bucket
          ? `- ${f.type} — bucket: ${f.bucket}`
          : `- ${f.type} — secret: ${f.secret}`
      ).join('\n') +
      `\n\nPlease review this directly.` +
      footer();

    await notifyAdmin(`Process/config safety check — ${processConfigFindings.length} issue${processConfigFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'process_config_safety',
    findings_count: processConfigFindings.length,
    details: processConfigFindings,
  });

  // ── Dead-field detection check (ClickUp 86d438jjv, check #2) ────────────────
  // Flags a column with real, non-trivial row data where every single row's
  // value for a specific field is still null — could mean no write path
  // exists, OR the column is a Postgres GENERATED ALWAYS column whose real
  // source fields are simply empty. Queries is_generated via the
  // check_column_generated() RPC to tell the two apart and phrase the alert
  // correctly. See 86d42yxhx Task 1 for the real incident this came from:
  // assets.replacement_date looked dead but is actually DB-generated from
  // purchase_date + lifespan_years — the original wrong "no write path"
  // diagnosis briefly broke a live save before being caught and reverted.
  //
  // assets.purchase_date and assets.lifespan_years are deliberately NOT
  // candidates — they're the real source fields, expected to be empty on
  // unfilled real assets; flagging them would just be known, non-actionable
  // noise until real data-entry happens.
  const DEAD_FIELD_CANDIDATES: { table: string; column: string }[] = [
    { table: 'assets', column: 'replacement_date' },
  ];

  const deadFieldFindings: {
    table: string; column: string; total_rows?: number; error?: string;
    is_generated?: boolean; generation_expression?: string;
  }[] = [];

  for (const candidate of DEAD_FIELD_CANDIDATES) {
    const [totalRes, nonNullRes, genRes] = await Promise.all([
      db.from(candidate.table).select('id', { count: 'exact', head: true }),
      db.from(candidate.table).select('id', { count: 'exact', head: true }).not(candidate.column, 'is', null),
      db.rpc('check_column_generated', { p_table: candidate.table, p_column: candidate.column }),
    ]);

    if (totalRes.error || nonNullRes.error) {
      deadFieldFindings.push({ table: candidate.table, column: candidate.column, error: 'query failed' });
      continue;
    }

    const totalCount = totalRes.count ?? 0;
    const nonNullCount = nonNullRes.count ?? 0;
    const genRow = !genRes.error ? genRes.data?.[0] : null;
    const isGenerated = genRow?.is_generated === true;

    if (totalCount > 0 && nonNullCount === 0) {
      deadFieldFindings.push({
        table: candidate.table, column: candidate.column, total_rows: totalCount,
        is_generated: isGenerated,
        ...(isGenerated ? { generation_expression: genRow.generation_expression } : {}),
      });
    }
  }

  if (deadFieldFindings.length > 0) {
    const ALERT_INTERVAL_DAYS = 7;
    const { data: alertState } = await db
      .from('check_alert_state')
      .select('last_alerted_at')
      .eq('check_name', 'dead_field_detection')
      .maybeSingle();
    const daysSinceLastAlert = alertState?.last_alerted_at
      ? (Date.now() - new Date(alertState.last_alerted_at).getTime()) / (1000 * 60 * 60 * 24)
      : Infinity;

    if (daysSinceLastAlert >= ALERT_INTERVAL_DAYS) {
      const body =
        `Tēnā koutou,\n\n` +
        `MaraeHub's dead-field check found ${deadFieldFindings.length} column${deadFieldFindings.length !== 1 ? 's' : ''} with real data present but no value has ever been set. This check runs daily, but this alert only repeats at most once a week while the gap remains. Each finding below notes whether it's a genuine missing write path or a database-generated column waiting on empty source data.\n\n` +
        deadFieldFindings.map(f => {
          if (f.error) return `- ${f.table}.${f.column} — check could not run (${f.error})`;
          const base = `- ${f.table}.${f.column} — ${f.total_rows} row${f.total_rows !== 1 ? 's' : ''}, none with a value set.`;
          return f.is_generated
            ? `${base} This is a database-generated column (${f.generation_expression}) — its source fields are empty, not a missing write path. Real action: data entry on the source fields, not a code fix.`
            : `${base} No write path found — worth investigating.`;
        }).join('\n') +
        `\n` + footer();

      await notifyAdmin(`Dead-field check — ${deadFieldFindings.length} issue${deadFieldFindings.length !== 1 ? 's' : ''} found`, body);
      await db.from('check_alert_state').upsert({ check_name: 'dead_field_detection', last_alerted_at: new Date().toISOString() });
    }
  }

  await db.from('system_check_log').insert({
    check_name: 'dead_field_detection',
    findings_count: deadFieldFindings.length,
    details: deadFieldFindings,
  });

  // ── Login health check (ClickUp 86d3u7790, Stage 5 item 1) ──────────────
  // A real, synthetic daily login against a dedicated system account,
  // catching authentication breakage before a real trustee hits it.
  // Grounded in real history: "Database error granting user" (86d3tj42j),
  // orphaned auth accounts, and password mismatches have each happened
  // separately across this project's real history -- none of them are
  // visible to a static SQL audit the way orphaned_auth_users is, since
  // they only surface by actually going through GoTrue's own auth flow.
  //
  // Deliberately uses a second, UNPRIVILEGED client built from the
  // session this check itself just signed in with -- not the `db`
  // service-role client used everywhere else in this file. Reading the
  // profile back through the service-role client would bypass RLS
  // entirely and silently miss a real RLS misconfiguration, which is
  // exactly the class of risk this check exists to catch (same reasoning
  // as the real trustee-login-activity RLS exposure this session's other
  // work already found and fixed on Opeke).
  //
  // The account itself is role='community' with is_system_account=true
  // (migration 20260829010000) -- deliberately NOT role='trustee'. A
  // trustee-role test account would be pulled into every real
  // trustee-facing list this file and the app already query by
  // role='trustee' (notify(), notify-trustees, entity-isolation admin
  // checks, every trustee dropdown across the app) -- silently CC'ing a
  // fake account on real reminders, or absorbing one meant for a real
  // person. community role is invisible to all of those by construction.
  //
  // Signs out unconditionally (success or failure) so 365 sessions/year
  // don't accumulate in auth.sessions -- hygiene only, a signOut failure
  // itself is not treated as a finding.
  const loginHealthFindings: { step: string; error: string }[] = [];

  if (!LOGIN_CHECK_EMAIL || !LOGIN_CHECK_PASSWORD || !ANON_KEY) {
    loginHealthFindings.push({
      step: 'config',
      error: 'LOGIN_CHECK_EMAIL, LOGIN_CHECK_PASSWORD, or SUPABASE_ANON_KEY not set',
    });
  } else {
    const loginClient = createClient(SUPABASE_URL, ANON_KEY);
    const { data: signInData, error: signInError } = await loginClient.auth.signInWithPassword({
      email: LOGIN_CHECK_EMAIL,
      password: LOGIN_CHECK_PASSWORD,
    });

    if (signInError || !signInData?.session) {
      loginHealthFindings.push({ step: 'sign_in', error: signInError?.message ?? 'no session returned' });
    } else {
      // Real trustee-facing failure mode (86d3tj42j class): fetch the
      // account's own profile row using ITS session, not the service
      // client -- same query shape as App.js's fetchProfile().
      const { data: profileRow, error: profileError } = await loginClient
        .from('profiles')
        .select('id, role, is_system_account')
        .eq('id', signInData.user.id)
        .single();

      if (profileError || !profileRow) {
        loginHealthFindings.push({ step: 'profile_fetch', error: profileError?.message ?? 'no profile row found' });
      } else if (profileRow.role !== 'community' || !profileRow.is_system_account) {
        loginHealthFindings.push({
          step: 'profile_sanity',
          error: `unexpected profile state — role: ${profileRow.role}, is_system_account: ${profileRow.is_system_account}`,
        });
      }

      const { error: signOutError } = await loginClient.auth.signOut();
      if (signOutError) {
        console.warn(`login_health: sign-out failed (not treated as a finding): ${signOutError.message}`);
      }
    }
  }

  if (loginHealthFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily synthetic login check failed. This means a real trustee or community member could be hitting the same failure right now.\n\n` +
      loginHealthFindings.map(f => `- ${f.step} — ${f.error}`).join('\n') +
      `\n\nPlease check Supabase Auth and the login-check account directly.` +
      footer();

    await notifyAdmin(`Login health check — ${loginHealthFindings.length} issue${loginHealthFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'login_health',
    findings_count: loginHealthFindings.length,
    details: loginHealthFindings,
  });

  // ── Silent adoption gap check (ClickUp 86d3u7790, Stage 5 item 2) ───────
  // Flags a real, invited trustee who has genuinely never logged in even
  // once -- a structurally different problem from "gone quiet recently"
  // (that recency signal already exists elsewhere, e.g. the Top Priorities
  // insight arrays, and is deliberately untouched by this check).
  //
  // Uses auth.users.last_sign_in_at via find_never_logged_in_trustees()
  // (migration 20260829020000), not profiles.last_sign_in_at -- confirmed
  // live that column only exists on the test project, not Opeke, so it
  // cannot be the source for a check that has to run identically on both.
  //
  // 14-day grace period, grounded in a real data audit of this session:
  // on Opeke, every one of the 7 real trustees had logged in within 10
  // days of being invited (the slowest case). 14 days gives slack beyond
  // the slowest real onboarding seen so far without letting a genuinely
  // stalled invite go unnoticed for long.
  //
  // Deliberately runs identically on both projects, no per-project
  // special-casing -- a real, session-scoped decision (86d3u7790 comment,
  // 29 Aug 2026): the test project's trustee list is known to mix real
  // usage with leftover dev/QA seed rows, and may produce a low-cost,
  // easily-dismissed admin-only finding against one of those seed rows.
  // Accepted as-is rather than adding project-identity branching to this
  // shared function, or silently cleaning up data this check was not
  // asked to touch.
  //
  // Same weekly-throttle pattern as dead_field_detection (86d43fnk3): an
  // ongoing, not-yet-resolved gap should not re-alert daily while it
  // remains open, matching this whole stage's own stated principle --
  // "silent unless there's genuinely something worth Waj's attention."
  const NEVER_LOGGED_IN_GRACE_DAYS = 14;

  const { data: neverLoggedInRows, error: neverLoggedInErr } = await db.rpc('find_never_logged_in_trustees');

  const adoptionGapFindings: {
    id?: string; full_name?: string; email?: string;
    created_at?: string; days_since_invite?: number; error?: string;
  }[] = [];

  if (neverLoggedInErr) {
    adoptionGapFindings.push({ error: 'query failed' });
  } else {
    for (const row of neverLoggedInRows ?? []) {
      const daysSinceInvite = Math.floor((Date.now() - new Date(row.created_at).getTime()) / 86400000);
      if (daysSinceInvite >= NEVER_LOGGED_IN_GRACE_DAYS) {
        adoptionGapFindings.push({
          id: row.id,
          full_name: row.full_name,
          email: row.email,
          created_at: row.created_at,
          days_since_invite: daysSinceInvite,
        });
      }
    }
  }

  if (adoptionGapFindings.length > 0) {
    const ALERT_INTERVAL_DAYS = 7;
    const { data: alertState } = await db
      .from('check_alert_state')
      .select('last_alerted_at')
      .eq('check_name', 'silent_adoption_gap')
      .maybeSingle();
    const daysSinceLastAlert = alertState?.last_alerted_at
      ? (Date.now() - new Date(alertState.last_alerted_at).getTime()) / (1000 * 60 * 60 * 24)
      : Infinity;

    if (daysSinceLastAlert >= ALERT_INTERVAL_DAYS) {
      const body =
        `Tēnā koutou,\n\n` +
        `MaraeHub's daily check found ${adoptionGapFindings.length} invited trustee${adoptionGapFindings.length !== 1 ? 's' : ''} who ${adoptionGapFindings.length !== 1 ? 'have' : 'has'} never logged in, more than ${NEVER_LOGGED_IN_GRACE_DAYS} days after being invited. This check runs daily, but this alert only repeats at most once a week while the gap remains.\n\n` +
        adoptionGapFindings.map(f => f.error
          ? `- check could not run (${f.error})`
          : `- ${f.full_name || '(no name set)'} — ${f.email}, invited ${f.days_since_invite} days ago, never logged in`
        ).join('\n') +
        `\n\nWorth a direct follow-up with them, or checking whether the invite itself reached them.` +
        footer();

      await notifyAdmin(`Silent adoption gap check — ${adoptionGapFindings.length} trustee${adoptionGapFindings.length !== 1 ? 's' : ''} never logged in`, body);
      await db.from('check_alert_state').upsert({ check_name: 'silent_adoption_gap', last_alerted_at: new Date().toISOString() });
    }
  }

  await db.from('system_check_log').insert({
    check_name: 'silent_adoption_gap',
    findings_count: adoptionGapFindings.length,
    details: adoptionGapFindings,
  });

  // ── Customer feedback follow-through check (86d3u7790 Stage 5 item 4) ──
  // Confirms real, submitted feedback (86d3pkfqv) genuinely gets addressed,
  // not silently forgotten. Requires a real "addressed" signal to check
  // against -- migration 20260911000000 added feedback.status/resolved_at,
  // and FounderDashboard now has a "Mark Addressed" action, since without
  // that this check could only flag by age and could never go quiet once
  // something is actually handled outside the app (which is how every
  // feedback item has been handled so far).
  //
  // 'compliment' is excluded -- it expects no action. 'ux_pulse' is a
  // separate passive monthly rating (UxPulsePrompt.js), not an individual
  // request. Bug/question get a tighter grace period than suggestion since
  // someone may be actively blocked or waiting on an answer; suggestion is
  // lower urgency by nature.
  const FEEDBACK_URGENT_GRACE_DAYS   = 7;  // bug, question
  const FEEDBACK_SUGGESTION_GRACE_DAYS = 14;

  const { data: openFeedbackRows, error: openFeedbackErr } = await db
    .from('feedback')
    .select('id, type, user_name, user_email, message, created_at')
    .eq('status', 'open')
    .in('type', ['bug', 'question', 'suggestion'])
    .order('created_at', { ascending: true });

  const feedbackFollowThroughFindings: {
    id?: string; type?: string; user_name?: string; user_email?: string;
    message?: string; created_at?: string; days_open?: number; error?: string;
  }[] = [];

  if (openFeedbackErr) {
    feedbackFollowThroughFindings.push({ error: 'query failed' });
  } else {
    for (const row of openFeedbackRows ?? []) {
      const graceDays = row.type === 'suggestion' ? FEEDBACK_SUGGESTION_GRACE_DAYS : FEEDBACK_URGENT_GRACE_DAYS;
      const daysOpen = Math.floor((Date.now() - new Date(row.created_at).getTime()) / 86400000);
      if (daysOpen >= graceDays) {
        feedbackFollowThroughFindings.push({
          id: row.id,
          type: row.type,
          user_name: row.user_name,
          user_email: row.user_email,
          message: row.message,
          created_at: row.created_at,
          days_open: daysOpen,
        });
      }
    }
  }

  if (feedbackFollowThroughFindings.length > 0) {
    const ALERT_INTERVAL_DAYS = 7;
    const { data: alertState } = await db
      .from('check_alert_state')
      .select('last_alerted_at')
      .eq('check_name', 'feedback_follow_through')
      .maybeSingle();
    const daysSinceLastAlert = alertState?.last_alerted_at
      ? (Date.now() - new Date(alertState.last_alerted_at).getTime()) / (1000 * 60 * 60 * 24)
      : Infinity;

    if (daysSinceLastAlert >= ALERT_INTERVAL_DAYS) {
      const body =
        `Tēnā koutou,\n\n` +
        `MaraeHub's daily check found ${feedbackFollowThroughFindings.length} real feedback submission${feedbackFollowThroughFindings.length !== 1 ? 's' : ''} still open past its grace period (${FEEDBACK_URGENT_GRACE_DAYS} days for bug/question, ${FEEDBACK_SUGGESTION_GRACE_DAYS} for suggestion). This check runs daily, but this alert only repeats at most once a week while items remain open.\n\n` +
        feedbackFollowThroughFindings.map(f => f.error
          ? `- check could not run (${f.error})`
          : `- [${f.type}] ${f.user_name || f.user_email || 'Unknown'}, open ${f.days_open} days: "${(f.message || '').slice(0, 140)}"`
        ).join('\n') +
        `\n\nMark each one Addressed on the Founder Dashboard once it's genuinely handled.` +
        footer();

      await notifyAdmin(`Feedback follow-through check — ${feedbackFollowThroughFindings.length} item${feedbackFollowThroughFindings.length !== 1 ? 's' : ''} past grace period`, body);
      await db.from('check_alert_state').upsert({ check_name: 'feedback_follow_through', last_alerted_at: new Date().toISOString() });
    }
  }

  await db.from('system_check_log').insert({
    check_name: 'feedback_follow_through',
    findings_count: feedbackFollowThroughFindings.length,
    details: feedbackFollowThroughFindings,
  });

  // ── Login-attempt burst check (14yhc7kpfz3 Step 2) ──────────────────────
  // Real, honest scope: login_attempts is written client-side by
  // LoginPage.js's password-login form only -- it does not see attempts
  // against the Supabase Auth API made directly (bypassing the app UI), nor
  // the separate community magic-link path (already gated by its own
  // secret token). First-layer signal for a naive automated attack against
  // the visible login form, not a defense against a targeted attacker who
  // already knows to go around it. Supabase Auth's own audit log
  // (auth.audit_log_entries) was investigated and ruled out first -- it
  // stayed empty across 5 real login attempts even with its Postgres-write
  // setting genuinely enabled and the project restarted afterward.
  //
  // No check_alert_state throttle here, deliberately, unlike
  // feedback_follow_through: that throttle exists because feedback stays
  // open for weeks and would otherwise re-alert daily about the same
  // unresolved item. A login burst is a point-in-time event -- each day's
  // check looks at that day's fresh window, so the daily run cadence
  // already prevents repeat alerts about the same burst without extra state.
  const LOGIN_BURST_WINDOW_MINUTES  = 15;
  const LOGIN_BURST_THRESHOLD       = 5;
  const LOGIN_ATTEMPTS_LOOKBACK_HOURS = 24;
  const LOGIN_ATTEMPTS_RETENTION_DAYS = 30;

  const lookbackStart = new Date(Date.now() - LOGIN_ATTEMPTS_LOOKBACK_HOURS * 60 * 60 * 1000).toISOString();
  const { data: recentFailedAttempts, error: loginAttemptsErr } = await db
    .from('login_attempts')
    .select('email, attempted_at')
    .eq('success', false)
    .gte('attempted_at', lookbackStart)
    .order('attempted_at', { ascending: true });

  const loginBurstFindings: { email: string; window_start: string; failed_count: number }[] = [];

  if (!loginAttemptsErr) {
    const windowMs = LOGIN_BURST_WINDOW_MINUTES * 60 * 1000;
    const byEmail = new Map<string, number[]>();
    for (const row of recentFailedAttempts ?? []) {
      const t = new Date(row.attempted_at).getTime();
      const arr = byEmail.get(row.email) ?? [];
      arr.push(t);
      byEmail.set(row.email, arr);
    }
    for (const [emailAddr, timestamps] of byEmail) {
      timestamps.sort((a, b) => a - b);
      for (let i = 0; i + LOGIN_BURST_THRESHOLD - 1 < timestamps.length; i++) {
        const windowEndIdx = i + LOGIN_BURST_THRESHOLD - 1;
        if (timestamps[windowEndIdx] - timestamps[i] <= windowMs) {
          loginBurstFindings.push({
            email: emailAddr,
            window_start: new Date(timestamps[i]).toISOString(),
            failed_count: LOGIN_BURST_THRESHOLD,
          });
          break; // one flag per email per run is enough signal
        }
      }
    }
  }

  if (loginBurstFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily check found ${loginBurstFindings.length} account${loginBurstFindings.length !== 1 ? 's' : ''} with ${LOGIN_BURST_THRESHOLD}+ failed login attempts within a ${LOGIN_BURST_WINDOW_MINUTES}-minute window in the last ${LOGIN_ATTEMPTS_LOOKBACK_HOURS} hours -- a common early sign of an automated attack against the login form.\n\n` +
      loginBurstFindings.map(f => `- ${f.email}: ${f.failed_count}+ failed attempts starting ${f.window_start}`).join('\n') +
      `\n\nReal, honest coverage note: this only sees attempts against the app's own login form, not the Supabase Auth API directly or the community magic-link path.` +
      footer();

    await notifyAdmin(`Login attempt burst — ${loginBurstFindings.length} account${loginBurstFindings.length !== 1 ? 's' : ''} flagged`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'login_attempt_burst',
    findings_count: loginBurstFindings.length,
    details: loginBurstFindings,
  });

  // Prune: login_attempts has no natural cap unlike most tables here.
  await db
    .from('login_attempts')
    .delete()
    .lt('attempted_at', new Date(Date.now() - LOGIN_ATTEMPTS_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString());

  // ── Unusual data-export size check (14yhc7kpfz3 Step 3) ─────────────────
  // Real, honest scope: an audit of the whole codebase found exactly one
  // genuine bulk-export feature -- exportAccountantCSV() in
  // FinanceManager.js, self-logged to export_log at export time. Everything
  // else is a single-item download or a print view of already-visible
  // data, not covered here. Same self-reported/spoofable caveat as
  // login_attempts -- a first-layer signal, not a defense against a user
  // who deliberately avoids triggering the log.
  //
  // Flat absolute threshold, not a per-account historical baseline:
  // checked both real projects' entire transaction history at build time --
  // under 10 rows combined, on each project. "Baseline per account" isn't
  // a meaningful statistic at this org's real scale yet; a flat threshold
  // matches the actual data instead of over-building for a problem this
  // app doesn't have. 500 rows is a judgment call -- clearly whole-history/
  // bulk-scale for a single marae's finance ledger, comfortably above any
  // normal single-period export, but not scientifically derived. Revisit
  // once real export volume exists to look at.
  const EXPORT_SIZE_THRESHOLD = 500;
  const EXPORT_LOG_LOOKBACK_HOURS = 24;

  const { data: recentExports, error: exportLogErr } = await db
    .from('export_log')
    .select('account_email, export_type, row_count, exported_at')
    .gt('row_count', EXPORT_SIZE_THRESHOLD)
    .gte('exported_at', new Date(Date.now() - EXPORT_LOG_LOOKBACK_HOURS * 60 * 60 * 1000).toISOString())
    .order('exported_at', { ascending: true });

  const largeExportFindings: { email?: string; export_type?: string; row_count?: number; exported_at?: string; error?: string }[] = [];

  if (exportLogErr) {
    largeExportFindings.push({ error: 'query failed' });
  } else {
    for (const row of recentExports ?? []) {
      largeExportFindings.push({
        email: row.account_email,
        export_type: row.export_type,
        row_count: row.row_count,
        exported_at: row.exported_at,
      });
    }
  }

  if (largeExportFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily check found ${largeExportFindings.length} data export${largeExportFindings.length !== 1 ? 's' : ''} larger than ${EXPORT_SIZE_THRESHOLD} rows in the last ${EXPORT_LOG_LOOKBACK_HOURS} hours.\n\n` +
      largeExportFindings.map(f => f.error
        ? `- check could not run (${f.error})`
        : `- ${f.email} exported ${f.row_count} rows (${f.export_type}) at ${f.exported_at}`
      ).join('\n') +
      `\n\nWorth confirming this was a genuine, expected export.` +
      footer();

    await notifyAdmin(`Large data export — ${largeExportFindings.length} flagged`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'unusual_export_size',
    findings_count: largeExportFindings.length,
    details: largeExportFindings,
  });

  // ── Founder capacity check (ClickUp 86d3u7790 Stage 5 item 3) ───────────
  // Real, deliberate difference from every other check in this file:
  // there is no DB anomaly to detect here. This is a pure calendar-based
  // nudge toward Waj's own existing, real, human-judgment monthly review
  // -- the Business Survival Checkpoint (ClickUp 86d426vgx), paired with
  // the Marae News Check (86d410gj1). Both source tasks explicitly and
  // independently say this must NOT be automated -- the actual
  // assessment (is there real traction? what's pipeline status?)
  // requires real human judgment this check does not attempt to
  // replace. It only restates the real questions and links back to
  // both source tasks so Waj can record the real outcome there himself.
  //
  // FOUNDER_CHECK_INTERVAL_DAYS reuses the same check_alert_state
  // throttle idiom already proven by dead_field_detection and
  // silent_adoption_gap, just at a longer, monthly interval. The
  // check_alert_state row for this check is deliberately pre-seeded
  // (migration 20260901030000) with last_alerted_at = 2026-08-17, the
  // date the Business Survival Checkpoint was first raised -- so the
  // first real nudge lands naturally around 16 September 2026, matching
  // both source tasks' own stated real timing, not immediately on
  // deploy before anything has had a chance to genuinely change.
  const FOUNDER_CHECK_INTERVAL_DAYS = 30;
  const { data: founderAlertState } = await db
    .from('check_alert_state')
    .select('last_alerted_at')
    .eq('check_name', 'founder_capacity_check')
    .maybeSingle();
  const daysSinceFounderAlert = founderAlertState?.last_alerted_at
    ? (Date.now() - new Date(founderAlertState.last_alerted_at).getTime()) / (1000 * 60 * 60 * 24)
    : Infinity;

  let founderCheckDue = false;
  if (daysSinceFounderAlert >= FOUNDER_CHECK_INTERVAL_DAYS) {
    founderCheckDue = true;
    const body =
      `Tēnā koe,\n\n` +
      `It's time for your monthly Business Survival Checkpoint and Marae News Check.\n\n` +
      `BUSINESS SURVIVAL CHECKPOINT (https://app.clickup.com/t/86d426vgx):\n` +
      `- Real paying customer count — has it changed?\n` +
      `- Real active engagement (logins) on the one real, signed account\n` +
      `- Real pipeline status (Lorraine, Waiaua Marae, others) — genuinely progressing or genuinely stalled?\n` +
      `- The honest question: has at least ONE real, genuine sign of traction emerged since last time?\n\n` +
      `MARAE NEWS CHECK (https://app.clickup.com/t/86d410gj1):\n` +
      `- 15-20 min focused search for new official templates, funding news relevant to current conversations, or anything updating the existing national context research.\n\n` +
      `This is a real, honest, manual review — not something MaraeHub can assess for you. Record the outcome directly on the two tasks above.` +
      footer();

    await notifyAdmin(`Monthly Business Survival Checkpoint — due`, body);
    await db.from('check_alert_state').upsert({ check_name: 'founder_capacity_check', last_alerted_at: new Date().toISOString() });
  }

  await db.from('system_check_log').insert({
    check_name: 'founder_capacity_check',
    findings_count: founderCheckDue ? 1 : 0,
    details: founderCheckDue ? [{ note: 'Monthly checkpoint nudge sent' }] : [],
  });

  // ── Migration-tracking drift check (maintenance shield, new) ─────────────
  // supabase_migrations.schema_migrations vs. the local supabase/migrations/
  // directory -- a migration applied for real via direct db query/SQL
  // editor rather than `supabase db push` never gets recorded here, fully
  // invisible to schema_drift (which only diffs schema.sql against live
  // table/column structure, never this tracking table). Real, known,
  // currently-open gap: roughly 90 migrations on Opeke, per the
  // migration-tracking drift investigation.
  //
  // EXPECTED_MIGRATIONS is generated from supabase/migrations/ by
  // scripts/generate-expected-migrations.js, same "committed output, not
  // read live" reasoning as EXPECTED_SCHEMA -- check-deadlines has no
  // filesystem access to the repo at runtime.
  //
  // Throttled weekly, not immediate, same precedent as dead_field_detection:
  // the underlying gap is real and known but isn't something a code fix in
  // this file resolves, or that changes between one daily run and the
  // next -- an immediate daily alert would just be noise until the
  // dedicated cleanup investigation happens.
  const migrationVersionsRes = await db.rpc('get_schema_migrations_versions');

  const migrationDriftFindings: { type: string; version: string }[] = [];

  if (migrationVersionsRes.error) {
    migrationDriftFindings.push({ type: 'query_failed', version: migrationVersionsRes.error.message });
  } else {
    const liveVersions = new Set((migrationVersionsRes.data ?? []).map((r: { version: string }) => r.version));
    const expectedVersions = new Set(EXPECTED_MIGRATIONS);

    for (const version of EXPECTED_MIGRATIONS) {
      if (!liveVersions.has(version)) migrationDriftFindings.push({ type: 'missing_in_schema_migrations', version });
    }
    for (const version of liveVersions) {
      if (!expectedVersions.has(version)) migrationDriftFindings.push({ type: 'missing_local_migration_file', version });
    }
  }

  if (migrationDriftFindings.length > 0) {
    const ALERT_INTERVAL_DAYS = 7;
    const { data: migrationAlertState } = await db
      .from('check_alert_state')
      .select('last_alerted_at')
      .eq('check_name', 'migration_tracking_drift')
      .maybeSingle();
    const daysSinceMigrationAlert = migrationAlertState?.last_alerted_at
      ? (Date.now() - new Date(migrationAlertState.last_alerted_at).getTime()) / (1000 * 60 * 60 * 24)
      : Infinity;

    if (daysSinceMigrationAlert >= ALERT_INTERVAL_DAYS) {
      const body =
        `Tēnā koutou,\n\n` +
        `MaraeHub's migration-tracking check found ${migrationDriftFindings.length} difference${migrationDriftFindings.length !== 1 ? 's' : ''} between the local migration files and the database's own tracking table. This check runs daily, but this alert only repeats at most once a week while the gap remains.\n\n` +
        migrationDriftFindings.slice(0, 20).map(f => `- ${f.type} — ${f.version}`).join('\n') +
        (migrationDriftFindings.length > 20 ? `\n...and ${migrationDriftFindings.length - 20} more (see system_check_log for the full list).` : '') +
        `\n\nThis is a known, already-tracked gap, not necessarily a new problem -- see the migration-tracking drift investigation notes before treating every entry as urgent.` +
        footer();

      await notifyAdmin(`Migration-tracking drift check — ${migrationDriftFindings.length} difference${migrationDriftFindings.length !== 1 ? 's' : ''} found`, body);
      await db.from('check_alert_state').upsert({ check_name: 'migration_tracking_drift', last_alerted_at: new Date().toISOString() });
    }
  }

  await db.from('system_check_log').insert({
    check_name: 'migration_tracking_drift',
    findings_count: migrationDriftFindings.length,
    details: migrationDriftFindings,
  });

  // ── Edge function reachability check (maintenance shield) ────────────────
  // Real incident this protects against: generate-grant-draft was deployed
  // to Tineka but not Opeke for a period this session, uncaught by any
  // existing check -- process_config_safety checks buckets/secrets, nothing
  // checks whether a function that exists in the codebase is actually live
  // on both projects.
  //
  // Expected/excluded functions come from EXPECTED_DEPLOYMENT (generated by
  // scripts/generate-expected-deployment.js from marae-registry.json),
  // looked up by this project's own ref -- not a hand-maintained allowlist
  // keyed off a single IS_OPEKE boolean anymore (14yhc7kw74b). check-deadlines
  // itself is never in either list -- probing its own reachability from
  // within its own currently-running invocation is trivially always true.
  // iwi-pull-snapshot is excluded everywhere -- it deploys to the separate
  // Iwi Hub project, not any of these three.
  //
  // An excluded function is still probed, so exemption is proven rather than
  // assumed, but it's logged as exempt (with its reason) instead of
  // alerting, regardless of whether it's actually reachable.
  //
  // Sends an OPTIONS preflight to each function's URL. Flags 404 only (or a
  // network-level failure), not "any non-200" -- confirmed live that a
  // genuinely undeployed function returns 404, but stripe-webhook, which
  // has no OPTIONS handling at all (Stripe's own server-to-server webhook
  // calls never trigger a browser CORS preflight, so it was never written
  // to expect one), returns 500 while still being genuinely deployed and
  // reachable. 500 proves the function exists and executed real code; only
  // 404 or a thrown fetch error actually means "not deployed here." No new
  // credentials needed: this runs against whichever project this
  // invocation of check-deadlines is already deployed to, using its own
  // SUPABASE_URL.

  async function probeFunctionReachability(name: string): Promise<string | null> {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'OPTIONS' });
      return res.status === 404 ? `HTTP ${res.status}` : null;
    } catch (err) {
      return (err as Error).message;
    }
  }

  const reachabilityFindings: { function: string; error: string }[] = [];
  for (const name of CURRENT_DEPLOYMENT.expected_functions) {
    const error = await probeFunctionReachability(name);
    if (error) reachabilityFindings.push({ function: name, error });
  }

  const reachabilityExempt: { function: string; exempt: true; reason: string; error: string | null }[] = [];
  for (const ex of CURRENT_DEPLOYMENT.excluded_functions) {
    const error = await probeFunctionReachability(ex.name);
    reachabilityExempt.push({ function: ex.name, exempt: true, reason: ex.reason, error });
  }

  if (reachabilityFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily edge-function check found ${reachabilityFindings.length} function${reachabilityFindings.length !== 1 ? 's' : ''} that should be deployed here but ${reachabilityFindings.length !== 1 ? "aren't" : "isn't"} reachable. This shouldn't happen through normal use of the app — worth a look.\n\n` +
      reachabilityFindings.map(f => `- ${f.function} — ${f.error}`).join('\n') +
      `\n\nPlease check this function's deployment status directly.` +
      footer();

    await notifyAdmin(`Edge function reachability check — ${reachabilityFindings.length} issue${reachabilityFindings.length !== 1 ? 's' : ''} found`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'edge_function_reachability',
    findings_count: reachabilityFindings.length,
    details: [...reachabilityFindings, ...reachabilityExempt],
  });

  // ── AI key health check (14yhc7kw74b) ────────────────────────────────────
  // The 6 Anthropic-backed functions (draft-minutes, generate-*-report,
  // generate-grant-draft) all read ANTHROPIC_API_KEY and nothing else
  // credential-wise -- a single project-wide key, so this checks it once,
  // not per function. GET /v1/models is used because it bills no tokens
  // (confirmed via Anthropic's own API docs) while still exercising real
  // auth the same way a chat completion call would.
  //
  // Same exemption pattern as LOCK_KPI_SNAPSHOT_EXCLUDED above: skip the
  // live check and log one exempt entry only if every one of these
  // functions is excluded on this project (the registry's own signal that
  // AI isn't provisioned here at all), rather than guessing from the key's
  // presence alone.
  //
  // Never logs the key itself -- only whether it's set and what HTTP
  // status Anthropic returned.
  const AI_FUNCTION_NAMES = [
    'draft-minutes',
    'generate-compliance-report',
    'generate-financial-report',
    'generate-grant-draft',
    'generate-report',
    'generate-tasks-report',
  ];
  const AI_FUNCTIONS_EXCLUDED = AI_FUNCTION_NAMES.every(name => EXCLUDED_FUNCTION_NAMES.has(name));
  const aiKeyExemptReason = CURRENT_DEPLOYMENT.excluded_functions.find(e => AI_FUNCTION_NAMES.includes(e.name))?.reason ?? '';

  const aiKeyFindings: { detail: string; status: number | null }[] = [];
  const aiKeyExempt: { check: string; exempt: true; reason: string }[] = [];

  if (AI_FUNCTIONS_EXCLUDED) {
    aiKeyExempt.push({ check: 'ai_key_health', exempt: true, reason: aiKeyExemptReason });
  } else {
    const anthropicKeyForHealthCheck = Deno.env.get('ANTHROPIC_API_KEY');
    if (!anthropicKeyForHealthCheck) {
      aiKeyFindings.push({ detail: 'ANTHROPIC_API_KEY is not set', status: null });
    } else {
      try {
        const res = await fetch('https://api.anthropic.com/v1/models', {
          headers: {
            'x-api-key': anthropicKeyForHealthCheck,
            'anthropic-version': '2023-06-01',
          },
        });
        if (res.status === 401) {
          aiKeyFindings.push({ detail: 'ANTHROPIC_API_KEY appears expired or revoked (Anthropic returned 401)', status: 401 });
        } else if (res.status !== 200) {
          aiKeyFindings.push({ detail: `Anthropic API returned HTTP ${res.status}`, status: res.status });
        }
      } catch (err) {
        aiKeyFindings.push({ detail: `Could not reach the Anthropic API: ${(err as Error).message}`, status: null });
      }
    }
  }

  if (aiKeyFindings.length > 0) {
    const body =
      `Tēnā koutou,\n\n` +
      `MaraeHub's daily check found a problem with the AI service key on this project.\n\n` +
      aiKeyFindings.map(f => `- ${f.detail}`).join('\n') +
      `\n\nPlease check the ANTHROPIC_API_KEY secret directly in the Supabase dashboard.` +
      footer();

    await notifyAdmin(`AI key health check — ${aiKeyFindings[0].detail}`, body);
  }

  await db.from('system_check_log').insert({
    check_name: 'ai_key_health',
    findings_count: aiKeyFindings.length,
    details: [...aiKeyFindings, ...aiKeyExempt],
  });

  // ── Self-liveness ping (ClickUp 86d3u7790, self-liveness monitor) ───────
  // Every check above depends on check-deadlines itself actually firing --
  // if pg_cron stops invoking this function, or it throws before reaching
  // here, none of the checks above run, and nothing in this file can
  // notice its own absence. Cronitor is an external dead-man's-switch: it
  // alerts if this ping doesn't arrive on schedule, catching exactly that
  // blind spot.
  //
  // Awaited, not truly detached, so the request is guaranteed to leave the
  // isolate before Supabase can suspend it post-response -- but a Cronitor
  // outage must never fail this function's own response, so any error is
  // caught and logged, never thrown. Optional: absent CRONITOR_PING_URL
  // silently skips the ping.
  if (CRONITOR_PING_URL) {
    try {
      await fetch(CRONITOR_PING_URL);
    } catch (err) {
      console.warn(`Cronitor ping failed: ${(err as Error).message}`);
    }
  }

  return new Response(
    JSON.stringify({
      checked:           dueDate,
      today,
      null_drift_findings: driftFindings.length,
      orphaned_records_findings: orphanFindings.length,
      single_row_invariant_findings: singleRowFindings.length,
      cron_health_findings: cronFindings.length,
      orphaned_auth_users_findings: orphanedAuthFindings.length,
      schema_drift_findings: filteredSchemaDriftFindings.length,
      security_access_control_findings: securityFindings.length,
      process_config_safety_findings: processConfigFindings.length,
      dead_field_detection_findings: deadFieldFindings.length,
      login_health_findings: loginHealthFindings.length,
      silent_adoption_gap_findings: adoptionGapFindings.length,
      feedback_follow_through_findings: feedbackFollowThroughFindings.length,
      login_attempt_burst_findings: loginBurstFindings.length,
      unusual_export_size_findings: largeExportFindings.length,
      founder_capacity_check_findings: founderCheckDue ? 1 : 0,
      migration_tracking_drift_findings: migrationDriftFindings.length,
      edge_function_reachability_findings: reachabilityFindings.length,
      ai_key_health_findings: aiKeyFindings.length,
      grants:            grants?.length ?? 0,
      reminders:         reminders?.length ?? 0,
      meeting_action_reminders_sent:    actionReminderLog.length,
      meeting_action_reminders_log:     actionReminderLog,
      meeting_action_reminders_skipped: actionSkippedLog,
      compliance_reminders_sent:    complianceReminderLog.length,
      compliance_reminders_log:     complianceReminderLog,
      compliance_reminders_skipped: complianceSkippedLog,
      trustees:          trusteeEmails.length,
      workflows_created: workflowLog.length,
      workflows_log:     workflowLog,
      workflows_skipped: skippedLog,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
});
