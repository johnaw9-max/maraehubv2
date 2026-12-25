import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import FormError from './FormError';
import { ROLE_QUESTIONS, buildHandoverPack, handoverPackToText } from '../lib/handoverPack';

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const EMPTY = { id: null, role_name: '', what_it_does: '', where_things_are: '', who_to_ask: '', due_this_year: '', open_now: '' };

function day(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

// A handover pack for one role: the role note, then the open items that carry a name.
// Built from what the app already holds. Nothing is saved. Trustees edit the text, then print or copy it.
function HandoverPackPanel({ note, defaultPerson, onClose }) {
  const today = new Date().toISOString().slice(0, 10);
  const [person, setPerson] = useState(defaultPerson || '');
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [msg, setMsg] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.from('marae_settings').select('marae_name').limit(1).maybeSingle(),
      supabase.from('meeting_actions').select('description, assigned_to, due_date, status'),
      supabase.from('tasks').select('title, assigned_to, due_date, status, completed_at'),
      supabase.from('compliance_items').select('name, due_date, responsible_name, not_applicable_at'),
      supabase.from('risk_register').select('risk_description, owner, status'),
      supabase.from('grants').select('name, funder, owner, status'),
      supabase.from('projects').select('name, lead, status, due_date'),
      supabase.from('goals').select('name, responsible_name, status'),
    ]).then(([m, a, t, c, r, g, p, go]) => {
      if (!live) return;
      setData({
        maraeName: m.data?.marae_name || '',
        actions: a.data || [], tasks: t.data || [], jobs: c.data || [],
        risks: r.data || [], grants: g.data || [], projects: p.data || [], goals: go.data || [],
      });
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!data || edited) return;
    setText(handoverPackToText(buildHandoverPack({ ...data, role: note.role_name, note, person, today })));
  }, [data, edited, person, note, today]);

  function copy() {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => setMsg('Copied.'), () => setMsg('Could not copy. Select the text and copy it.'));
    } else {
      setMsg('Could not copy. Select the text and copy it.');
    }
  }

  function print() {
    const w = window.open('', '_blank');
    if (!w) { setMsg('Your browser blocked the print window. Please allow pop-ups for this site.'); return; }
    w.document.open();
    w.document.write(`<html><head><title>Handover</title></head><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;padding:24px"><pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(text)}</pre></body></html>`);
    w.document.close(); w.focus(); w.print();
  }

  return (
    <div data-testid="handover-pack" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18, marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong style={{ fontSize: 15 }}>📋 {note.role_name} handover</strong>
        <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--text3)' }}>✕</button>
      </div>
      <p style={{ fontSize: 14, color: 'var(--text3)', margin: '0 0 12px' }}>
        The role note, then the open jobs with this name on them. Change anything, then print or copy it. Nothing is saved.
      </p>
      <div className="form-group" style={{ maxWidth: 300 }}>
        <label className="form-label">Name to look for</label>
        <input className="form-input" value={person} onChange={e => { setPerson(e.target.value); setEdited(false); }} />
      </div>
      <textarea
        className="form-input"
        data-testid="handover-pack-text"
        style={{ width: '100%', minHeight: 320, fontFamily: 'inherit', lineHeight: 1.5 }}
        value={data ? text : 'Loading…'}
        onChange={e => { setText(e.target.value); setEdited(true); }}
        disabled={!data}
      />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
        <button className="btn-primary" type="button" onClick={print} disabled={!data}>🖨 Print</button>
        <button className="btn-secondary" type="button" onClick={copy} disabled={!data}>Copy</button>
        {edited && <button className="btn-secondary" type="button" onClick={() => setEdited(false)}>Start again</button>}
        {msg && <span style={{ fontSize: 13, color: 'var(--text3)' }}>{msg}</span>}
      </div>
    </div>
  );
}

// One short note for each role, so the next person is not starting from nothing.
// Same five questions for every role. Trustees only (Our Marae sits inside the trustee area).
export default function RoleNotes() {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [packFor, setPackFor] = useState(null);
  const [userName, setUserName] = useState('');

  async function load() {
    const { data, error: e } = await supabase.from('role_notes').select('*').order('role_name');
    if (e) setLoadError('Could not load the role notes.');
    else { setLoadError(''); setNotes(data || []); }
    setLoading(false);
  }

  useEffect(() => {
    load();
    supabase.auth.getUser().then(({ data }) => {
      const id = data?.user?.id;
      if (!id) return;
      supabase.from('profiles').select('full_name').eq('id', id).maybeSingle().then(r => setUserName(r.data?.full_name || ''));
    });
  }, []);

  async function save(e) {
    e.preventDefault();
    const role = form.role_name.trim();
    if (!role) { setError('Please give the role a name.'); return; }
    setSaving(true); setError('');
    const row = { role_name: role, updated_by: userName || null, updated_at: new Date().toISOString() };
    ROLE_QUESTIONS.forEach(q => { row[q.key] = form[q.key].trim(); });
    const res = form.id
      ? await supabase.from('role_notes').update(row).eq('id', form.id)
      : await supabase.from('role_notes').insert(row);
    setSaving(false);
    if (res.error) {
      setError(/duplicate|unique/i.test(res.error.message || '') ? 'That role already has a note. Edit it instead.' : 'Could not save. Please try again.');
      return;
    }
    setForm(null);
    load();
  }

  if (loading) return <p style={{ fontSize: 14, color: 'var(--text3)' }}>Loading…</p>;

  return (
    <div data-testid="role-notes">
      <p style={{ fontSize: 14, color: 'var(--text3)', margin: '0 0 12px' }}>
        One short note for each role, so the next person is not starting from nothing. No passwords or private details.
      </p>
      <FormError message={loadError} />

      {packFor && <HandoverPackPanel note={packFor} defaultPerson={userName} onClose={() => setPackFor(null)} />}

      {notes.length === 0 && !form && !loadError && (
        <p style={{ fontSize: 14, color: 'var(--text2)' }}>No role notes yet.</p>
      )}

      {notes.map(n => (
        <div key={n.id} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: '12px 16px', marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{n.role_name}</div>
            <div style={{ fontSize: 13, color: 'var(--text3)' }}>
              {n.updated_at ? `Updated ${day(n.updated_at)}${n.updated_by ? ` by ${n.updated_by}` : ''}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-secondary" type="button" onClick={() => { setForm({ ...EMPTY, ...n }); setError(''); }}>Edit</button>
            <button className="btn-primary" type="button" onClick={() => setPackFor(n)}>Handover pack</button>
          </div>
        </div>
      ))}

      {form ? (
        <form onSubmit={save} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18 }}>
          <FormError message={error} />
          <div className="form-group">
            <label className="form-label" htmlFor="role-note-name">Role</label>
            <input id="role-note-name" className="form-input" value={form.role_name} maxLength={60} placeholder="For example: Secretary" onChange={e => setForm({ ...form, role_name: e.target.value })} />
          </div>
          {ROLE_QUESTIONS.map(q => (
            <div className="form-group" key={q.key}>
              <label className="form-label" htmlFor={`role-note-${q.key}`}>{q.label}</label>
              <textarea id={`role-note-${q.key}`} className="form-input" rows={3} maxLength={2000} style={{ width: '100%', fontFamily: 'inherit' }} value={form[q.key]} onChange={e => setForm({ ...form, [q.key]: e.target.value })} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            <button className="btn-secondary" type="button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button className="btn-secondary" type="button" onClick={() => { setForm({ ...EMPTY }); setError(''); }}>+ Add a role</button>
      )}
    </div>
  );
}
