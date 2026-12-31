import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import { findDoubles, cancellations, stripLabel } from '../lib/secretaryDoubles';
import { parseSourceId } from '../lib/taskSync';
import { isActionJob } from '../lib/secretaryTasks';

// Secretary job: find open jobs that are about the same thing. No AI, nothing is sent anywhere.
// The trustee picks the one to keep; the other is cancelled, never deleted. A minutes job also cancels its minutes action.
export default function SecretaryDoubles({ entityId, onBack, onDone }) {
  const [pairs, setPairs] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.from('tasks')
      .select('id, title, description, assigned_to, due_date, status, created_at, parent_task_id, workflow_instance_id')
      .in('status', ['open', 'in-progress']).limit(500)
      .then(({ data }) => setPairs(findDoubles(data || [])));
  }, []);

  const set = (id, patch) => setPairs((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const toCancel = pairs ? cancellations(pairs) : [];

  async function save() {
    if (!toCancel.length) return;
    setSaving(true); setError('');
    let done = 0;
    for (const t of toCancel) {
      const { data: fresh } = await supabase.from('tasks').select('*').eq('id', t.id).single();
      if (!fresh || !['open', 'in-progress'].includes(fresh.status) || fresh.parent_task_id || fresh.workflow_instance_id) continue;
      const sourceId = parseSourceId(fresh.description);
      if (isActionJob(fresh) && sourceId) {
        await supabase.from('meeting_actions').update({ status: 'Cancelled' }).eq('id', sourceId).in('status', ['Open', 'In Progress']);
      }
      const { error: err } = await supabase.from('tasks').update({ status: 'cancelled' }).eq('id', t.id).in('status', ['open', 'in-progress']);
      if (err) continue;
      logAudit({
        entityId, action: 'update', resourceType: 'task', resourceId: t.id,
        resourceName: `Cancelled as a double by the Secretary: ${t.title}`,
        metadata: { source: 'secretary', job: 'doubles', before: { status: fresh.status } },
      });
      done++;
    }
    setSaving(false);
    if (!done) { setError('Nothing was cancelled. Those jobs may have changed already.'); return; }
    onDone({ text: `Cancelled ${done} doubled ${done === 1 ? 'job' : 'jobs'}. Nothing was deleted.` });
  }

  if (pairs === null) return <div style={{ fontSize: 13 }}>Looking…</div>;
  if (pairs.length === 0) {
    return (
      <div data-testid="secretary-doubles-none">
        <div className="alert alert-success">No doubled jobs found.</div>
        <button className="btn-secondary" style={{ fontSize: 13, marginTop: 12 }} onClick={onBack}>Back</button>
      </div>
    );
  }
  const line = (t) => `${stripLabel(t.title)}${t.assigned_to ? ` · ${t.assigned_to}` : ' · no owner'}${t.due_date ? ` · by ${t.due_date}` : ''}`;
  return (
    <div data-testid="secretary-doubles">
      <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
        <strong>These look like the same job. Pick the one to keep.</strong> The other is cancelled, not deleted. Nothing changes until you press the button.
      </div>
      {pairs.map((p) => (
        <fieldset key={p.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px', margin: '0 0 10px' }}>
          {[p.a, p.b].map((t) => (
            <label key={t.id} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '4px 0', opacity: p.skip ? 0.5 : 1 }}>
              <input type="radio" name={p.id} checked={p.keep === t.id} disabled={p.skip} onChange={() => set(p.id, { keep: t.id })} data-testid="secretary-doubles-keep" />
              <span>{p.keep === t.id ? 'Keep: ' : 'Cancel: '}{line(t)}</span>
            </label>
          ))}
          <label style={{ display: 'flex', gap: 8, fontSize: 12, color: 'var(--text2)', paddingTop: 4 }}>
            <input type="checkbox" checked={p.skip} onChange={(e) => set(p.id, { skip: e.target.checked })} data-testid="secretary-doubles-skip" />
            These are different jobs. Keep both.
          </label>
        </fieldset>
      ))}
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
      <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
        <button className="btn-primary" style={{ fontSize: 13 }} onClick={save} disabled={!toCancel.length || saving} data-testid="secretary-doubles-save">{saving ? 'Saving…' : `Cancel ${toCancel.length} ${toCancel.length === 1 ? 'job' : 'jobs'}`}</button>
        <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onBack}>Back</button>
      </div>
    </div>
  );
}
