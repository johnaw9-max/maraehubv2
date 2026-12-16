import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { formatDay } from '../lib/complianceEvidence';
import { buildAuditList, suggestedResult } from '../lib/keyAudit';
import { usePersistedOpen } from '../lib/usePersistedOpen';

const DAY_FMT = iso => (iso ? formatDay(String(iso).slice(0, 10)) : '');

// The key items audit. Shows only the items marked Key, worst first, so the
// auditor can see at a glance whether the important things are done on time and have proof.
// Recording the audit keeps who checked, the result and what was checked, and completes the
// repeating audit task.
const CHIP = {
  overdue:   { label: 'Overdue',     bg: '#faeae7', fg: 'var(--danger)' },
  due_soon:  { label: 'Due soon',    bg: '#fdf0dc', fg: 'var(--warning)' },
  compliant: { label: 'Current',     bg: '#e8f4ef', fg: 'var(--success)' },
  not_set:   { label: 'No date yet', bg: '#f1f1f1', fg: 'var(--text3)' },
};

export default function KeyAudit({ items, me, onClose, onRecorded }) {
  const [howOpen, toggleHow] = usePersistedOpen('key_audit_howto', false);
  const [completions, setCompletions] = useState(null);
  const [past, setPast] = useState([]);
  const [result, setResult] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editId, setEditId] = useState(null);
  const [editResult, setEditResult] = useState('all_good');
  const [editNote, setEditNote] = useState('');

  async function loadPast() {
    const a = await supabase.from('audits').select('id, audited_on, auditor_name, result, note, edited_by, edited_at').order('audited_on', { ascending: false }).limit(5);
    setPast(a.data || []);
  }
  async function saveEdit() {
    setError('');
    const { error: err } = await supabase.from('audits').update({
      result: editResult, note: editNote.trim() || null, edited_by: me?.full_name || null, edited_at: new Date().toISOString(),
    }).eq('id', editId);
    if (err) { setError('Could not save the change. Please try again.'); return; }
    setEditId(null); loadPast();
  }

  useEffect(() => {
    (async () => {
      const keyIds = (items || []).filter(i => i.is_key).map(i => i.id);
      const c = keyIds.length
        ? await supabase.from('compliance_completions').select('compliance_item_id, done_on, document_url').in('compliance_item_id', keyIds)
        : { data: [] };
      setCompletions(c.data || []);
      await loadPast();
    })();
  }, [items]);

  if (completions === null) return null;
  const rows = buildAuditList(items, completions);
  const chosen = result || suggestedResult(rows);
  const problems = rows.filter(r => r.problem).length;

  async function save() {
    setError('');
    if (rows.length === 0) { setError('Mark some items as Key first.'); return; }
    setSaving(true);
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const { error: err } = await supabase.from('audits').insert({
      audited_on: today, auditor_name: me?.full_name || null, result: chosen, note: note.trim() || null,
      checked: rows.map(r => ({ id: r.id, name: r.name, status: r.status, last_done: r.last_done, due_date: r.due_date, has_proof: r.has_proof })),
    });
    setSaving(false);
    if (err) { setError('Could not save the audit. Please try again.'); return; }
    if (onRecorded) await onRecorded();
    onClose();
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 760 }}>
        <div className="modal-title">✔ Key items audit</div>
        <div data-testid="audit-howto" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 16px', marginBottom: 12 }}>
          <button type="button" data-testid="audit-howto-toggle" aria-expanded={howOpen} onClick={toggleHow}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0, font: 'inherit', color: 'inherit' }}>
            <strong style={{ fontSize: 14 }}>ℹ️ How this works</strong>
            <span aria-hidden="true" style={{ fontSize: 14, color: 'var(--text3)' }}>{howOpen ? '▲ Hide' : '▼ Show'}</span>
          </button>
          {howOpen && (
            <div style={{ fontSize: 14, lineHeight: 1.55, marginTop: 8 }}>
              These are your most important jobs, the ones you ticked “Key item” on. Look them over. Choose All good if they are fine, or Issues found if not, then press Record audit to save who checked and when.
            </div>
          )}
        </div>
        {error && <div className="alert alert-error">{error}</div>}

        {rows.length === 0 ? (
          <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 12 }}>
            No key items yet. On the Maintenance Schedule, edit an item and tick “Key item” for things like the building warrant of fitness, fire extinguishers, alarms and evacuation routes.
          </div>
        ) : rows.map(r => {
          const s = CHIP[r.status] || CHIP.not_set;
          return (
            <div key={r.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '7px 0', borderTop: '1px solid var(--border, #eee)', fontSize: 14 }}>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>{r.name}</div>
              <span style={{ background: s.bg, color: s.fg, borderRadius: 6, padding: '2px 8px', fontWeight: 600 }}>{s.label}</span>
              <span style={{ color: 'var(--text2)' }}>Last done {r.last_done ? formatDay(r.last_done) : '—'}</span>
              <span style={{ color: 'var(--text2)' }}>Next due {r.due_date ? formatDay(r.due_date) : '—'}</span>
              <span style={{ fontWeight: 600, color: r.has_proof ? 'var(--success)' : 'var(--danger)' }}>{r.has_proof ? '📎 Proof' : 'No proof'}</span>
            </div>
          );
        })}

        {rows.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 14, marginBottom: 6 }}><strong>{problems}</strong> of {rows.length} need attention.</div>
            <div style={{ display: 'flex', gap: 16, marginBottom: 8, fontSize: 14 }}>
              <label><input type="radio" checked={chosen === 'all_good'} onChange={() => setResult('all_good')} /> All good</label>
              <label><input type="radio" checked={chosen === 'issues'} onChange={() => setResult('issues')} /> Issues found</label>
            </div>
            <input className="form-input" value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Note (optional), e.g. BWOF to be re-displayed" />
          </div>
        )}

        {past.length > 0 && (
          <div style={{ marginTop: 14, fontSize: 14, color: 'var(--text2)' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Earlier audits</div>
            {past.map(p => editId === p.id ? (
              <div key={p.id} style={{ border: '1px solid var(--border, #ddd)', borderRadius: 8, padding: 10, margin: '6px 0' }}>
                <div style={{ marginBottom: 6 }}>{formatDay(p.audited_on)} · {p.auditor_name || 'Unknown'}</div>
                <div style={{ display: 'flex', gap: 16, marginBottom: 6 }}>
                  <label><input type="radio" checked={editResult === 'all_good'} onChange={() => setEditResult('all_good')} /> All good</label>
                  <label><input type="radio" checked={editResult === 'issues'} onChange={() => setEditResult('issues')} /> Issues found</label>
                </div>
                <input className="form-input" value={editNote} maxLength={500} onChange={e => setEditNote(e.target.value)} placeholder="Note" />
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
                  <button className="btn-secondary" onClick={() => setEditId(null)}>Cancel</button>
                  <button className="btn-primary" onClick={saveEdit}>Save change</button>
                </div>
              </div>
            ) : (
              <div key={p.id}>
                {formatDay(p.audited_on)} · {p.auditor_name || 'Unknown'} · {p.result === 'all_good' ? 'All good' : 'Issues found'}{p.note ? ` · ${p.note}` : ''}
                {p.edited_at && <span style={{ color: 'var(--text3)' }}> (edited{p.edited_by ? ` by ${p.edited_by}` : ''} {DAY_FMT(p.edited_at)})</span>}
                {' '}<button onClick={() => { setEditId(p.id); setEditResult(p.result); setEditNote(p.note || ''); }} style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', padding: 0, fontWeight: 600 }}>Edit</button>
              </div>
            ))}
          </div>
        )}

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={saving}>Close</button>
          {rows.length > 0 && <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Record audit'}</button>}
        </div>
      </div>
    </div>
  );
}
