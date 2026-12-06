import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { formatDay } from '../lib/complianceEvidence';

// Last serviced and next due for one asset. Mark serviced fills these in automatically;
// they can also be set by hand (for example, the date on the last service sticker).
export default function ServiceDates({ asset, nextFromReminders, onChanged }) {
  const [edit, setEdit] = useState(false);
  const [last, setLast] = useState('');
  const [next, setNext] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Shown, not copied: dates from this record's linked Maintenance Schedule items count too.
  const [linked, setLinked] = useState([]);
  useEffect(() => {
    if (process.env.REACT_APP_TASK_CYCLE !== 'on') return;
    supabase.from('compliance_items').select('due_date, last_checked_date, not_applicable_at')
      .eq('asset_id', asset.id).is('not_applicable_at', null)
      .then(({ data }) => setLinked(data || []));
  }, [asset.id, asset.last_service]);
  // With a linked schedule item, the schedule is the source and these dates are read-only.
  const fromSchedule = linked.length > 0;
  const nextShown = fromSchedule
    ? (linked.map(i => i.due_date).filter(Boolean).sort()[0] || null)
    : ([asset.next_service, nextFromReminders].filter(Boolean).sort()[0] || null);
  const lastShown = fromSchedule
    ? (linked.map(i => i.last_checked_date).filter(Boolean).sort().reverse()[0] || null)
    : asset.last_service;

  async function save() {
    setSaving(true); setError('');
    const { error: err } = await supabase.from('assets').update({ last_service: last || null, next_service: next || null }).eq('id', asset.id);
    setSaving(false);
    if (err) { setError('Could not save. Please try again.'); return; }
    setEdit(false); if (onChanged) onChanged();
  }
  const Box = ({ label, value }) => (
    <div style={{ flex: '1 1 160px' }}>
      <div style={{ fontSize: 13, color: 'var(--text3)' }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700 }}>{value ? formatDay(value) : '—'}</div>
    </div>
  );
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      {!edit ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
          <Box label="Last serviced" value={lastShown} />
          <Box label="Next due" value={nextShown} />
          {fromSchedule ? <span style={{ fontSize: 13, color: 'var(--text3)' }}>Set from the Maintenance Schedule</span> : <button className="btn-secondary" onClick={() => { setLast(asset.last_service || ''); setNext(asset.next_service || ''); setError(''); setEdit(true); }} style={{ padding: '8px 15px', fontSize: 14 }}>Edit dates</button>}
        </div>
      ) : (
        <div>
          {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 8 }}>{error}</div>}
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Last serviced</label><input type="date" className="form-input" value={last} onChange={e => setLast(e.target.value)} /></div>
            <div className="form-group"><label className="form-label">Next due</label><input type="date" className="form-input" value={next} onChange={e => setNext(e.target.value)} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn-secondary" onClick={() => setEdit(false)} disabled={saving}>Cancel</button>
            <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
