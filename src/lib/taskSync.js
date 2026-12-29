import { supabase } from './supabase';
import { recordCompletion } from './complianceCompletions';
import { updateWorkflowProgress } from './workflowEngine';

// Completing a due-soon compliance task finishes the whole cycle (history, last done, next due).
// Switched on per app with REACT_APP_TASK_CYCLE=on; off keeps the old "mark reviewed" behaviour.
const TASK_CYCLE = process.env.REACT_APP_TASK_CYCLE === 'on';

function localIso(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Done today: record it, set last done, move next due forward by the item's interval.
async function completeComplianceCycle(itemId) {
  const { data } = await supabase
    .from('compliance_items').select('renewal_months').eq('id', itemId).single();
  const today = localIso(new Date());
  const updates = { last_checked_date: today, updated_at: new Date().toISOString() };
  if (data && data.renewal_months) {
    const d = new Date(); d.setMonth(d.getMonth() + data.renewal_months);
    updates.due_date = localIso(d);
  }
  await supabase.from('compliance_items').update(updates).eq('id', itemId);
  await recordCompletion({ itemId, doneOn: today });
}

const RECURRING_MONTHS = { monthly: 1, quarterly: 3, biannual: 6, annual: 12, '2years': 24 };

function nextDate(months) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().split('T')[0];
}

function daysUntil(dateStr) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.ceil((new Date(dateStr + 'T12:00:00') - today) / 86400000);
}

export function parseSourceId(description) {
  const m = (description || '').match(/\[source_id:([^\]]+)\]/);
  return m ? m[1] : null;
}

export function parseSourceType(description) {
  const m = (description || '').match(/\[source_type:([^\]]+)\]/);
  return m ? m[1] : null;
}

// A system job with no owner takes the owner last used for the same item (same source item, else same title).
// Off unless REACT_APP_REMEMBER_OWNER=on. Never throws: no answer just means no owner, as before.
export const rememberOwnerOn = () => process.env.REACT_APP_REMEMBER_OWNER === 'on';
export async function rememberedOwner({ title, description, sourceId }) {
  try {
    if (!rememberOwnerOn()) return null;
    const id = sourceId || parseSourceId(description);
    const stripped = String(title || '').replace(/^(UPCOMING|OVERDUE): /, '').replace(/ — (due in|overdue by).*$/, '');
    const pick = async (q) => {
      const { data } = await q.not('assigned_to', 'is', null).neq('assigned_to', '').order('created_at', { ascending: false }).limit(1);
      return data && data[0] ? String(data[0].assigned_to).trim() : null;
    };
    if (id) {
      const bySource = await pick(supabase.from('tasks').select('assigned_to').like('description', `%[source_id:${id}]%`));
      if (bySource) return bySource;
    }
    if (stripped) return await pick(supabase.from('tasks').select('assigned_to').like('title', `%${stripped.replace(/[%_]/g, '')}%`));
    return null;
  } catch (_e) { return null; }
}

// Creates an OVERDUE task only if no open/in-progress task with this exact title exists.
// Also cancels any open UPCOMING task for the same source item so the board stays clean.
export async function ensureTask({ title, description, assigned_to, due_date, priority, keepOwnerBlank }) {
  const { data: existing } = await supabase
    .from('tasks')
    .select('id')
    .eq('title', title)
    .in('status', ['open', 'in-progress'])
    .limit(1);
  if (existing && existing.length > 0) return;

  // An action task made before titles were cut at a whole word has the old title.
  // Look it up by its action id too, so a second task is never made for the same action.
  const actionId = title.startsWith('ACTION: ') ? parseSourceId(description) : null;
  if (actionId) {
    const { data: sameAction } = await supabase
      .from('tasks')
      .select('id')
      .like('title', 'ACTION: %')
      .like('description', `%[source_id:${actionId}]%`)
      .in('status', ['open', 'in-progress'])
      .limit(1);
    if (sameAction && sameAction.length > 0) return;
  }

  // Cancel any lingering UPCOMING task for the same source item
  const sourceId = parseSourceId(description);
  if (sourceId) {
    await supabase
      .from('tasks')
      .update({ status: 'cancelled' })
      .like('title', 'UPCOMING: %')
      .like('description', `%[source_id:${sourceId}]%`)
      .in('status', ['open', 'in-progress']);
  }

  // Jobs from minutes keep exactly the owner they were given (blank stays blank for someone to pick).
  const fromMinutes = keepOwnerBlank === true || String(title || '').startsWith('ACTION: ');
  const owner = assigned_to || (fromMinutes ? null : await rememberedOwner({ title, description }));
  await supabase.from('tasks').insert({
    title,
    description: description || '',
    assigned_to: owner || null,
    due_date: due_date || null,
    priority: priority || 'High',
    status: 'open',
  });
}

// Creates an UPCOMING task (Medium priority) for an item approaching its due date.
// Deduplicates by [source_id] in description — avoids re-creating if one was recently dismissed.
// windowDays: how many days back to treat a completed UPCOMING task as "still dismissed".
export async function ensureUpcomingTask({ sourceId, sourceType, name, description, assigned_to, due_date, windowDays }) {
  // Skip if an open/in-progress UPCOMING task already exists for this source item
  const { data: open } = await supabase
    .from('tasks')
    .select('id')
    .like('title', 'UPCOMING: %')
    .like('description', `%[source_id:${sourceId}]%`)
    .in('status', ['open', 'in-progress'])
    .limit(1);
  if (open && open.length > 0) return;

  // Skip if a UPCOMING task for this item was completed within the trigger window
  // (trustee already acknowledged it — don't nag again until it goes overdue)
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - windowDays);
  const { data: recentDone } = await supabase
    .from('tasks')
    .select('id')
    .like('title', 'UPCOMING: %')
    .like('description', `%[source_id:${sourceId}]%`)
    .eq('status', 'completed')
    .gte('completed_at', cutoff.toISOString())
    .limit(1);
  if (recentDone && recentDone.length > 0) return;

  const days = due_date ? daysUntil(due_date) : null;
  const suffix = days !== null ? ` — due in ${days} day${days !== 1 ? 's' : ''}` : '';
  const title = `UPCOMING: ${name}${suffix}`;

  const owner = assigned_to || (await rememberedOwner({ title, sourceId }));
  await supabase.from('tasks').insert({
    title,
    description: `${description || ''} [source_type:${sourceType}] [source_id:${sourceId}]`.trim(),
    assigned_to: owner || null,
    due_date: due_date || null,
    priority: 'Medium',
    status: 'open',
  });
}

// Role Setup completion (86d... Role Setup, 2026-09-20; generalized into
// role_configs 2026-09-24): creates each of the role's recurring
// compliance_items rows the same way every other recurring obligation in
// this app works (renewal_months + due_date, see ComplianceTracker.js's
// nextDueDate()) -- plain Mark Done, no auto-re-run of the workflow. A
// duty's cadence is either 'meeting_frequency' (read from
// workflow_instances.context_data, set by the Role Setup modal's "how
// often does your marae meet?" input, falling back to annual if somehow
// missing) or a fixed RECURRING_MONTHS key for duties that aren't
// meeting-linked. entity_id is looked up from trustee_entities only when
// the trustee has exactly one marae assignment; multi-entity trustees or
// unassigned trustees get a null entity_id, matching how compliance_items
// already treats entity_id as optional elsewhere in this codebase.
//
// Role metadata and duty definitions live in role_configs (not a
// hardcoded JS object) so Chairperson/Treasurer can go live with a data
// change once their real duties exist, no deploy required.
async function ensureRoleDuties(roleKey, roleName, trusteeProfileId, contextData) {
  if (!roleKey || !roleName) return;

  const { data: config } = await supabase
    .from('role_configs')
    .select('duties')
    .eq('role_key', roleKey)
    .maybeSingle();
  if (!config?.duties?.length) return;

  let entityId = null;
  if (trusteeProfileId) {
    const { data: assigned } = await supabase
      .from('trustee_entities')
      .select('entity_id')
      .eq('profile_id', trusteeProfileId);
    if (assigned && assigned.length === 1) entityId = assigned[0].entity_id;
  }

  for (const duty of config.duties) {
    const { data: existing } = await supabase
      .from('compliance_items')
      .select('id')
      .eq('name', duty.name)
      .eq('responsible_name', roleName)
      .limit(1);
    if (existing && existing.length > 0) continue;

    const months = duty.cadence === 'meeting_frequency'
      ? (RECURRING_MONTHS[contextData?.meeting_frequency] || 12)
      : (RECURRING_MONTHS[duty.cadence] || 12);

    await supabase.from('compliance_items').insert({
      category: duty.category,
      name: duty.name,
      renewal_months: months,
      due_date: nextDate(months),
      responsible_name: roleName,
      entity_id: entityId,
      classification: 'task',
    });
  }
}

// Called when a task moves to 'completed'. Routes to the correct source action
// based on title prefix and [source_id] / [source_type] markers in description.
export async function onTaskCompleted(task) {
  if (task.workflow_instance_id) {
    await updateWorkflowProgress(task.workflow_instance_id);

    if (task.workflow_step_order != null) {
      const { data: inst } = await supabase
        .from('workflow_instances')
        .select('status, entity_name, entity_id, context_data, workflow_templates(name)')
        .eq('id', task.workflow_instance_id)
        .single();
      const templateName = inst?.workflow_templates?.name;
      // 'Secretary Role Setup' kept for backward compat: instances
      // started before the 2026-09-24 rename to the shared 'Role Setup'
      // template still carry the old name.
      const isRoleSetup = templateName === 'Role Setup' || templateName === 'Secretary Role Setup';
      // Triggers on the whole instance completing, not a fixed step
      // number, so each role's checklist can have a different step count.
      if (isRoleSetup && inst.status === 'complete') {
        // context_data is null for instances started before it existed
        // (and before any role but Secretary did) -- default accordingly.
        const roleKey = inst.context_data?.role_key || 'secretary';
        await ensureRoleDuties(roleKey, inst.entity_name, inst.entity_id, inst.context_data);
      }
    }
  }

  const title = task.title || '';
  const desc = task.description || '';
  const sourceId = parseSourceId(desc);
  const sourceType = parseSourceType(desc);

  // ── UPCOMING tasks — mark reviewed, do NOT advance due date ─────────────────
  if (title.startsWith('UPCOMING: ')) {
    if (TASK_CYCLE && sourceType === 'compliance' && sourceId) {
      await completeComplianceCycle(sourceId);
      return;
    }
    // Only compliance has a meaningful "last_checked_date" to record
    if (sourceType === 'compliance' && sourceId) {
      const today = new Date().toISOString().split('T')[0];
      await supabase.from('compliance_items')
        .update({ last_checked_date: today, updated_at: new Date().toISOString() })
        .eq('id', sourceId);
    }
    // For project / service / goal: completing the task is the acknowledgment — no DB change
    return;
  }

  // ── COMPLIANCE OVERDUE (prefix "OVERDUE: ") ─────────────────────────────────
  if (title.startsWith('OVERDUE: ')) {
    let itemId = sourceId;
    let renewalMonths = null;

    if (itemId) {
      const { data } = await supabase
        .from('compliance_items').select('renewal_months').eq('id', itemId).single();
      if (data) renewalMonths = data.renewal_months;
    } else {
      // Fallback for older tasks that pre-date source_id embedding
      const name = title.slice('OVERDUE: '.length);
      const { data } = await supabase
        .from('compliance_items').select('id, renewal_months').eq('name', name).limit(1);
      if (data && data[0]) { itemId = data[0].id; renewalMonths = data[0].renewal_months; }
    }

    if (itemId && TASK_CYCLE) {
      // Same cycle as a due-soon task, using the local (NZ) date instead of the UTC date.
      await completeComplianceCycle(itemId);
      return;
    }
    if (itemId) {
      const today = new Date().toISOString().split('T')[0];
      const updates = { last_checked_date: today, updated_at: new Date().toISOString() };
      if (renewalMonths) updates.due_date = nextDate(renewalMonths);
      await supabase.from('compliance_items').update(updates).eq('id', itemId);
      await recordCompletion({ itemId, doneOn: today });
    }
    return;
  }

  // ── PROJECTS (prefix "PROJECT: ") → move to review ──────────────────────────
  if (title.startsWith('PROJECT: ') && sourceId) {
    await supabase.from('projects')
      .update({ status: 'review' })
      .eq('id', sourceId)
      .neq('status', 'completed');
    return;
  }

  // ── SERVICE REMINDERS (prefix "SERVICE: ") → advance due date ───────────────
  if (title.startsWith('SERVICE: ') && sourceId) {
    const { data } = await supabase
      .from('service_reminders').select('recurring').eq('id', sourceId).single();
    if (data && data.recurring !== 'none') {
      const months = RECURRING_MONTHS[data.recurring];
      if (months) {
        await supabase.from('service_reminders')
          .update({ due_date: nextDate(months) }).eq('id', sourceId);
      }
    }
    return;
  }

  // ── MEETING ACTIONS (prefix "ACTION: ") → mark Completed ────────────────────
  if (title.startsWith('ACTION: ') && sourceId) {
    await supabase.from('meeting_actions')
      .update({ status: 'Completed' }).eq('id', sourceId);
    return;
  }

  // ── GOALS (prefix "GOAL: ") → move to in_progress ───────────────────────────
  if (title.startsWith('GOAL: ') && sourceId) {
    await supabase.from('goals')
      .update({ status: 'in_progress', updated_at: new Date().toISOString() })
      .eq('id', sourceId)
      .in('status', ['not_started', 'at_risk']);
    return;
  }

  // ── GRANTS (prefix "GRANT: ") → acknowledges the deadline reminder ─────────
  if (title.startsWith('GRANT: ')) {
    // No DB update: this task is a deadline-approaching reminder, not a
    // submission confirmation (see GrantsTracker.js's createUrgentTasks).
    // Auto-advancing grants.status to 'submitted' on completion would
    // assert something that may not be true -- the trustee might have
    // completed the task without having actually submitted the
    // application. Status changes stay a deliberate, explicit action in
    // GrantsTracker.js's own UI. A new task will be created next time
    // GrantsTracker.js loads if the deadline is still approaching and the
    // grant hasn't been moved out of researching/in-progress.
    return;
  }

  // ── FINANCE (prefix "FINANCE: ") → acknowledges over-budget review ───────────
  if (title.startsWith('FINANCE: ')) {
    // No DB update — completing the task is the review acknowledgment.
    // A new task will be created next time Finance tab is visited if still over budget.
    return;
  }

  // ── RISK REGISTER (prefix "RISK: ") → no DB write, by design ────────────────
  if (title.startsWith('RISK: ')) {
    // Deliberately writes nothing to risk_register or compliance_items.
    // A risk review is recorded by updating the risk's own review_date from
    // the Risk Register screen -- that save already calls closeLinkedTask(),
    // which closes this task directly. Ticking the task from the Task Board
    // is acknowledgment-only, same as GRANT:/FINANCE: above; it does not
    // advance review_date, so createOverdueTasks() will recreate this task
    // next load if the risk is still Open and overdue -- intentional, since
    // there's no renewal_months-equivalent cadence on risk_register to
    // advance to automatically (14yhc7kv4t3, fixing the previous bug where
    // this reused Compliance's "OVERDUE: " prefix and silently no-op'd
    // against compliance_items instead of touching the risk at all).
    return;
  }
}

// Reverse of onTaskCompleted -- closes any open/in-progress task linked to
// sourceId (via [source_id:] in its description) when the source item is
// marked done from its own screen instead of from the Task Board. Matches
// the same real behavior already proven in the other direction (ClickUp
// 86d44k63x).
// Returns the number of tasks that were closed (0 if none found).
export async function closeLinkedTask(sourceId) {
  if (!sourceId) return 0;
  const { data: openTasks } = await supabase
    .from('tasks')
    .select('id')
    .like('description', `%[source_id:${sourceId}]%`)
    .in('status', ['open', 'in-progress']);
  if (!openTasks || openTasks.length === 0) return 0;
  await supabase
    .from('tasks')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .in('id', openTasks.map(t => t.id));
  return openTasks.length;
}

// A trustee says an item applies to the marae: leave one clear task so the next step is not lost.
// The item has no due date yet, so reminders cannot start until the trustee sets one. Not made when a due date already exists.
export async function ensureSetupTask(item) {
  if (!item || !item.id || item.due_date) return;
  await ensureTask({
    title: `SET UP: ${item.name}`,
    description: `You said this applies to the marae. Set a due date and attach the evidence, so MaraeHub can remind you. [source_id:${item.id}] [source_type:compliance]`,
    assigned_to: item.responsible_name || null,
    due_date: null,
    priority: 'Medium',
  });
}

// A trustee says an item does not apply: cancel its open tasks so nobody chases it.
export async function cancelTasksForSource(sourceIds) {
  const ids = (sourceIds || []).filter(Boolean);
  for (const id of ids) {
    await supabase
      .from('tasks')
      .update({ status: 'cancelled' })
      .like('description', `%[source_id:${id}]%`)
      .in('status', ['open', 'in-progress']);
  }
}

// Map a task title prefix to a source label and icon for Board View grouping.
// UPCOMING must be listed before OVERDUE so its prefix is matched first.
//
// action classifies what completing the task does, per Step 4's audit
// (14yhc7kutvv): 'actionable' writes back to the source item, 'reference'
// is acknowledgment-only (no source write). GRANT: was 'ambiguous' (no
// completion handling at all) until the branch above was added -- now
// 'reference', same as FINANCE:, since a deadline reminder being checked
// off isn't proof the grant was actually submitted.
// Tasks made from the schedule carry the schedule's own name where an app calls it something else.
const SCHEDULE_NAME = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';

export const TASK_SOURCES = [
  { prefix: 'UPCOMING: ', label: 'Upcoming',        icon: '🟡', tab: 'tasks',      action: 'reference'  },
  { prefix: 'OVERDUE: ',  label: SCHEDULE_NAME,       icon: '✅', tab: 'compliance', action: 'actionable' },
  { prefix: 'SET UP: ',   label: SCHEDULE_NAME + ' set-up', icon: '🧭', tab: 'compliance', action: 'reference'  },
  { prefix: 'PROJECT: ',  label: 'Projects',          icon: '📋', tab: 'projects',   action: 'actionable' },
  { prefix: 'SERVICE: ',  label: 'Asset Services',    icon: '🔧', tab: 'assets',     action: 'actionable' },
  { prefix: 'ACTION: ',   label: 'Meeting Actions',   icon: '📝', tab: 'minutes',    action: 'actionable' },
  { prefix: 'GOAL: ',     label: 'Strategic Goals',   icon: '🎯', tab: 'goals',      action: 'actionable' },
  { prefix: 'GRANT: ',    label: 'Grants',            icon: '💰', tab: 'grants',     action: 'reference'  },
  { prefix: 'FINANCE: ',  label: 'Finance',           icon: '📊', tab: 'finance',    action: 'reference'  },
  { prefix: 'RISK: ',     label: 'Risk Register',     icon: '⚠️', tab: 'risks',      action: 'reference'  },
];

export function taskSource(title) {
  return TASK_SOURCES.find(s => (title || '').startsWith(s.prefix)) || null;
}
