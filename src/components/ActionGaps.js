import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import useProfiles from '../lib/useProfiles';
import { gapActions, changesFor } from '../lib/secretaryGaps';

// Catch-up for open meeting actions that have no person or no date. The trustee chooses; nothing is guessed.
// A date can only be today or later, so old jobs do not suddenly turn overdue.
function Row({ action, profiles, entityId, onSaved }) {
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const today = new Date().toISOString().split('T')[0];
  const changes = changesFor(action, { assigned_to: owner, due_date: due });

  async function save() {
    if (!changes) return;
    setSaving(true); setError('');
    const { data, error: err } = await supabase.from('meeting_actions').update(changes).eq('id', action.id).select();
    setSaving(false);
    if (err || !data || data.length === 0) { setError('Could not save. Ask an administrator.'); return; }
    logAudit({ entityId, action: 'update', resourceType: 'meeting_action', resourceId: action.id, resourceName: (action.description || '').slice(0, 80), metadata: { fields: Object.keys(changes), via: 'action catch-up' } });
    onSaved({ ...action, ...changes });
  }

  return (
    <div style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
      <div style={{ fontSize: 13 }}>{action.description}</div>
      {action.meetings && <div style={{ fontSize: 12, color: 'var(--text3)' }}>From: {action.meetings.title}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
        {!String(action.assigned_to || '').trim() && (
          <select className="form-input" style={{ fontSize: 12, padding: '4px 6px', width: 'auto' }} value={owner} onChange={e => setOwner(e.target.value)} aria-label="Who is it for?">
            <option value="">Who?</option>
            {profiles.map(p => <option key={p.full_name} value={p.full_name}>{p.full_name}</option>)}
          </select>
        )}
        {!action.due_date && (
          <input type="date" className="form-input" style={{ fontSize: 12, padding: '4px 6px', width: 'auto' }} min={today} value={due} onChange={e => setDue(e.target.value)} aria-label="By when?" />
        )}
        <button className="btn-primary" style={{ fontSize: 12, padding: '4px 12px' }} onClick={save} disabled={saving || !changes}>{saving ? 'Saving…' : 'Save'}</button>
        {error && <span style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</span>}
      </div>
    </div>
  );
}

export default function ActionGaps({ actions, meetings, onSaved }) {
  const profiles = useProfiles();
  const [open, setOpen] = useState(false);
  const gaps = gapActions(actions);
  if (gaps.length === 0) return null;
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>
          {gaps.length} open action{gaps.length === 1 ? '' : 's'} need a person or a date
        </div>
        <button className="btn-secondary" style={{ fontSize: 12 }} onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Fill in'}</button>
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          {gaps.map(a => <Row key={a.id} action={a} profiles={profiles} entityId={((meetings || []).find(m => m.id === a.meeting_id) || {}).entity_id} onSaved={onSaved} />)}
        </div>
      )}
    </div>
  );
}
