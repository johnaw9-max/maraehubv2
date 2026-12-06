import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

// Shown right after a compliance task is completed on the Task Board: add the proof
// (photo, contractor report, certificate) to the history record that completion just wrote.
// Optional, and skipping it never undoes the completion.
export default function TaskProofPrompt({ itemId, itemName, onClose }) {
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setError('');
    if (!file && !note.trim()) { onClose(); return; }
    if (note.length > 500) { setError('Please keep the note to 500 characters or fewer.'); return; }
    setSaving(true);
    let document_url = null; let document_name = null;
    if (file) {
      const path = `completions/${itemId}/${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
      const { error: upErr } = await supabase.storage.from('compliance-docs').upload(path, file);
      if (upErr) { setSaving(false); setError('The file could not be uploaded. Please try again, or skip.'); return; }
      document_url = path; document_name = file.name;
    }
    const today = new Date().toISOString().split('T')[0];
    const { data: rows } = await supabase.from('compliance_completions').select('id')
      .eq('compliance_item_id', itemId).eq('done_on', today).order('created_at', { ascending: false }).limit(1);
    const id = rows && rows[0] && rows[0].id;
    const patch = { note: note.trim() || null };
    if (document_url) { patch.document_url = document_url; patch.document_name = document_name; }
    const { error: err } = id
      ? await supabase.from('compliance_completions').update(patch).eq('id', id)
      : await supabase.from('compliance_completions').insert({ compliance_item_id: itemId, done_on: today, source: 'done_button', ...patch });
    setSaving(false);
    if (err) { setError('Could not save the proof. Please try again, or skip.'); return; }
    onClose();
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
      <div className="panel" style={{ background: '#fff', maxWidth: 440, width: '100%', padding: 20 }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>✅ Done. Add proof?</div>
        <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 12 }}>
          {itemName}. A photo, contractor report or certificate is kept with this record, so it is easy to find later.
        </div>
        <label className="form-label">Proof (optional)</label>
        <input type="file" onChange={e => setFile(e.target.files?.[0] || null)} />
        <label className="form-label" style={{ marginTop: 10 }}>Note (optional)</label>
        <textarea className="form-input" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. serviced by ABC Fire, next visit in 12 months" />
        {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginTop: 8 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>Skip</button>
          <button className="btn" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save proof'}</button>
        </div>
      </div>
    </div>
  );
}
