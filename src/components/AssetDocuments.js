import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { openStorageFile } from '../lib/storageLinks';
import { formatDay } from '../lib/complianceEvidence';

// Evidence for one asset or non-asset: service records, invoices, warranties, certificates,
// photos. Files are kept in the same private storage as other proof.
const TYPES = ['Service record', 'Invoice', 'Warranty', 'Certificate', 'Photo', 'Contractor report', 'Other'];

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function AssetDocuments({ asset }) {
  const [docs, setDocs] = useState([]);
  const [ready, setReady] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: '', doc_type: 'Service record', service_date: today(), note: '' });
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editId, setEditId] = useState(null);
  const [ef, setEf] = useState({ title: '', doc_type: 'Other', service_date: '', note: '' });
  const [efile, setEfile] = useState(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('asset_documents').select('*').eq('asset_id', asset.id)
      .order('service_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
    if (err) { setReady(false); return; }
    setDocs(data || []); setReady(true);
  }, [asset.id]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    setError('');
    if (!form.title.trim()) { setError('Please give it a short title.'); return; }
    if (!file) { setError('Please choose the file or photo.'); return; }
    if (form.service_date && form.service_date > today()) { setError('The date cannot be in the future.'); return; }
    setSaving(true);
    const path = `assets/${asset.id}/${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
    const { error: upErr } = await supabase.storage.from('compliance-docs').upload(path, file);
    if (upErr) { setSaving(false); setError('The file could not be uploaded. Please try again.'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    let by = null;
    if (user) { const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(); by = prof?.full_name || null; }
    const { error: err } = await supabase.from('asset_documents').insert({
      asset_id: asset.id, title: form.title.trim(), doc_type: form.doc_type, service_date: form.service_date || null,
      note: form.note.trim() || null, document_url: path, document_name: file.name, uploaded_by: by,
    });
    setSaving(false);
    if (err) { setError('Could not save. Please try again.'); return; }
    setAdding(false); setFile(null); setForm({ title: '', doc_type: 'Service record', service_date: today(), note: '' });
    load();
  }

  function startEdit(d) {
    setEditId(d.id); setEfile(null); setError('');
    setEf({ title: d.title || '', doc_type: d.doc_type || 'Other', service_date: d.service_date || '', note: d.note || '' });
  }
  async function saveEdit(d) {
    setError('');
    if (!ef.title.trim()) { setError('Please give it a short title.'); return; }
    if (ef.service_date && ef.service_date > today()) { setError('The date cannot be in the future.'); return; }
    setSaving(true);
    const patch = {
      title: ef.title.trim(), doc_type: ef.doc_type, service_date: ef.service_date || null, note: ef.note.trim() || null,
      edited_at: new Date().toISOString(),
    };
    const { data: { user } } = await supabase.auth.getUser();
    if (user) { const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(); patch.edited_by = prof?.full_name || null; }
    if (efile) {
      const path = `assets/${asset.id}/${Date.now()}-${efile.name.replace(/\s+/g, '_')}`;
      const { error: upErr } = await supabase.storage.from('compliance-docs').upload(path, efile);
      if (upErr) { setSaving(false); setError('The new file could not be uploaded. Nothing was changed.'); return; }
      patch.document_url = path; patch.document_name = efile.name;
    }
    const { error: err } = await supabase.from('asset_documents').update(patch).eq('id', d.id);
    setSaving(false);
    if (err) { setError('Could not save the change. Please try again.'); return; }
    setEditId(null); setEfile(null); load();
  }

  async function open(d) {
    const r = await openStorageFile(supabase, 'compliance-docs', d.document_url);
    if (!r.ok) alert(r.message);
  }
  async function remove(d) {
    if (!window.confirm(`Remove "${d.title}" from this record? The file stays in storage.`)) return;
    await supabase.from('asset_documents').delete().eq('id', d.id);
    load();
  }

  if (!ready) return <div className="panel" style={{ fontSize: 14, color: 'var(--text3)' }}>Documents are not set up for this marae yet.</div>;
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600 }}>Documents and proof</div>
        {!adding && <button className="btn-accent" onClick={() => setAdding(true)} style={{ padding: '8px 15px', fontSize: 14 }}>+ Add document</button>}
      </div>
      <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 12 }}>
        Service records, invoices, warranties, certificates and photos for {asset.name}. This is the evidence you show an insurer, council or funder.
      </div>

      {adding && (
        <div style={{ border: '1px solid var(--border, #ddd)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 8 }}>{error}</div>}
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Title *</label>
              <input className="form-input" value={form.title} maxLength={120} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Annual service by ABC Heating" /></div>
            <div className="form-group"><label className="form-label">Type</label>
              <select className="form-input" value={form.doc_type} onChange={e => setForm({ ...form, doc_type: e.target.value })}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Date of service or document</label>
              <input type="date" className="form-input" value={form.service_date} onChange={e => setForm({ ...form, service_date: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">File or photo *</label>
              <input type="file" onChange={e => setFile(e.target.files?.[0] || null)} /></div>
          </div>
          <div className="form-group"><label className="form-label">Note (optional)</label>
            <input className="form-input" value={form.note} maxLength={300} onChange={e => setForm({ ...form, note: e.target.value })} /></div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn-secondary" onClick={() => { setAdding(false); setError(''); }} disabled={saving}>Cancel</button>
            <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save document'}</button>
          </div>
        </div>
      )}

      {docs.length === 0 && !adding && <div style={{ fontSize: 14, color: 'var(--text3)' }}>No documents yet.</div>}
      {error && !adding && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 8 }}>{error}</div>}
      {docs.map(d => editId === d.id ? (
        <div key={d.id} style={{ border: '1px solid var(--border, #ddd)', borderRadius: 8, padding: 12, margin: '8px 0' }}>
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Title *</label>
              <input className="form-input" value={ef.title} maxLength={120} onChange={e => setEf({ ...ef, title: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">Type</label>
              <select className="form-input" value={ef.doc_type} onChange={e => setEf({ ...ef, doc_type: e.target.value })}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Date</label>
              <input type="date" className="form-input" value={ef.service_date} onChange={e => setEf({ ...ef, service_date: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">Replace the file (optional)</label>
              <input type="file" onChange={e => setEfile(e.target.files?.[0] || null)} /></div>
          </div>
          <div className="form-group"><label className="form-label">Note</label>
            <input className="form-input" value={ef.note} maxLength={300} onChange={e => setEf({ ...ef, note: e.target.value })} /></div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn-secondary" onClick={() => { setEditId(null); setError(''); }} disabled={saving}>Cancel</button>
            <button className="btn-primary" onClick={() => saveEdit(d)} disabled={saving}>{saving ? 'Saving…' : 'Save change'}</button>
          </div>
        </div>
      ) : (
        <div key={d.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--border, #eee)', fontSize: 14 }}>
          <button onClick={() => open(d)} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', padding: 0, textAlign: 'left', flex: '1 1 240px' }}>📎 {d.title}</button>
          <span style={{ color: 'var(--text3)' }}>{d.doc_type || 'Document'}</span>
          <span style={{ color: 'var(--text2)' }}>{d.service_date ? formatDay(d.service_date) : ''}</span>
          {d.uploaded_by && <span style={{ color: 'var(--text3)' }}>{d.uploaded_by}</span>}
          {d.note && <span style={{ color: 'var(--text3)', flexBasis: '100%' }}>{d.note}</span>}
          {d.edited_at && <span style={{ color: 'var(--text3)', flexBasis: '100%' }}>Edited{d.edited_by ? ` by ${d.edited_by}` : ''} {formatDay(String(d.edited_at).slice(0, 10))}</span>}
          <button onClick={() => startEdit(d)} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', padding: 0 }}>Edit</button>
          <button onClick={() => remove(d)} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', padding: 0 }}>Remove</button>
        </div>
      ))}
    </div>
  );
}
