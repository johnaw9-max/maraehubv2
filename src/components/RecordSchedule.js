import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { openStorageFile } from '../lib/storageLinks';
import { formatDay } from '../lib/complianceEvidence';
import { getItemComplianceStatus } from '../lib/complianceStatus';

// On an asset or non-asset record: the recurring checks that belong to it, with last done,
// next due, the history of when it was done, and the proof. Items are linked from the
// Maintenance Schedule; completing the task on the Task Board updates this automatically.
const STATUS = {
  overdue:   { label: 'Overdue',     bg: '#faeae7', fg: 'var(--danger)' },
  due_soon:  { label: 'Due soon',    bg: '#fdf0dc', fg: 'var(--warning)' },
  compliant: { label: 'Current',     bg: '#e8f4ef', fg: 'var(--success)' },
  not_set:   { label: 'No date yet', bg: '#f1f1f1', fg: 'var(--text3)' },
};

export default function RecordSchedule({ asset }) {
  const [linked, setLinked] = useState([]);
  const [unlinked, setUnlinked] = useState([]);
  const [completions, setCompletions] = useState({});
  const [ready, setReady] = useState(false);
  const [pick, setPick] = useState('');

  const load = useCallback(async () => {
    const l = await supabase.from('compliance_items')
      .select('id, name, due_date, last_checked_date, not_applicable_at, asset_id').eq('asset_id', asset.id).order('name');
    if (l.error) { setReady(false); return; }
    const u = await supabase.from('compliance_items')
      .select('id, name').is('asset_id', null).is('not_applicable_at', null).order('name');
    const ids = (l.data || []).map(i => i.id);
    let byItem = {};
    if (ids.length) {
      const c = await supabase.from('compliance_completions')
        .select('compliance_item_id, done_on, done_by, note, document_url, document_name').in('compliance_item_id', ids).order('done_on', { ascending: false });
      (c.data || []).forEach(r => { (byItem[r.compliance_item_id] = byItem[r.compliance_item_id] || []).push(r); });
    }
    setLinked(l.data || []); setUnlinked(u.data || []); setCompletions(byItem); setReady(true);
  }, [asset.id]);
  useEffect(() => { load(); }, [load]);

  async function link() {
    if (!pick) return;
    await supabase.from('compliance_items').update({ asset_id: asset.id }).eq('id', pick);
    setPick(''); load();
  }
  async function unlink(id) {
    await supabase.from('compliance_items').update({ asset_id: null }).eq('id', id);
    load();
  }
  async function openProof(url) {
    const r = await openStorageFile(supabase, 'compliance-docs', url);
    if (!r.ok) alert(r.message);
  }

  if (!ready) return null;
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Checks, history and proof</div>
      <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 12 }}>
        The recurring checks that belong to this record. When the task is completed on the Task Board, last done, next due and the proof are kept here.
      </div>

      {linked.length === 0 && <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 10 }}>No checks linked yet.</div>}
      {linked.map(i => {
        const s = STATUS[getItemComplianceStatus(i)] || STATUS.not_set;
        const hist = completions[i.id] || [];
        const last = hist[0]?.done_on || i.last_checked_date || null;
        return (
          <div key={i.id} style={{ borderTop: '1px solid var(--border, #eee)', padding: '10px 0' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontSize: 14 }}>
              <strong style={{ flex: '1 1 220px', minWidth: 0 }}>{i.name}</strong>
              <span style={{ background: s.bg, color: s.fg, borderRadius: 6, padding: '2px 8px', fontWeight: 600 }}>{s.label}</span>
              <span style={{ color: 'var(--text2)' }}>Last done {last ? formatDay(last) : '—'}</span>
              <span style={{ color: 'var(--text2)' }}>Next due {i.due_date ? formatDay(i.due_date) : '—'}</span>
              <button onClick={() => unlink(i.id)} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', padding: 0 }}>Unlink</button>
            </div>
            {hist.length > 0 && (
              <div style={{ margin: '6px 0 0 12px', fontSize: 14, color: 'var(--text2)' }}>
                {hist.slice(0, 8).map((h, n) => (
                  <div key={n} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <span>{formatDay(h.done_on)}</span>
                    {h.done_by && <span>{h.done_by}</span>}
                    {h.note && <span style={{ color: 'var(--text3)' }}>{h.note}</span>}
                    {h.document_url && (
                      <button onClick={() => openProof(h.document_url)} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                        📎 {h.document_name || 'Proof'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {unlinked.length > 0 && (
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <select className="form-input" value={pick} onChange={e => setPick(e.target.value)}>
            <option value="">Link a check from the Maintenance Schedule…</option>
            {unlinked.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <button className="btn" onClick={link} disabled={!pick}>Link</button>
        </div>
      )}
    </div>
  );
}
