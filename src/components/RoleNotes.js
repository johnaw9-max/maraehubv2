import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import FormError from './FormError';
import { ROLE_QUESTIONS, buildHandoverPack, handoverPackToText } from '../lib/handoverPack';
import { UNASSIGNED, buildRoleList, nextTrusteeRole, dutiesByRole, addDuty, removeDuty, moveDuty } from '../lib/roleDuties';

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function day(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

// A handover pack for one role: what it looks after, the role note, then the open items that carry a name.
// Built from what the app already holds. Nothing is saved. Trustees edit the text, then print or copy it.
function HandoverPackPanel({ role, note, duties, defaultPerson, onClose }) {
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
      supabase.from('profiles').select('full_name').eq('role', 'trustee'),
      supabase.from('incidents').select('title, responsible_name, resolved, follow_up_date'),
      supabase.from('service_reminders').select('type, owner, due_date'),
    ]).then(([m, a, t, c, r, g, p, go, tr, inc, rem]) => {
      if (!live) return;
      setData({
        maraeName: m.data?.marae_name || '',
        trusteeNames: [...new Set((tr?.data || []).map(x => (x.full_name || '').trim()).filter(Boolean))].sort(),
        actions: a.data || [], tasks: t.data || [], jobs: c.data || [],
        risks: r.data || [], grants: g.data || [], projects: p.data || [], goals: go.data || [],
        incidents: inc?.data || [], reminders: rem?.data || [],
      });
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!data || edited) return;
    setText(handoverPackToText(buildHandoverPack({ ...data, role: role.label, note, duties, person, today })));
  }, [data, edited, person, role, note, duties, today]);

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
        <strong style={{ fontSize: 15 }}>📋 {role.label} handover</strong>
        <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--text3)' }}>✕</button>
      </div>
      <p style={{ fontSize: 14, color: 'var(--text3)', margin: '0 0 12px' }}>
        What the role looks after, the role note, then the open jobs with this name on them. Change anything, then print or copy it. Nothing is saved.
      </p>
      <div className="form-group" style={{ maxWidth: 300 }}>
        <label className="form-label">Name to look for</label>
        <input className="form-input" list="handover-trustees" placeholder="Pick or type a name" value={person} onChange={e => { setPerson(e.target.value); setEdited(false); }} />
        <datalist id="handover-trustees">
          {(data?.trusteeNames || []).map(n => <option key={n} value={n} />)}
        </datalist>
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

function RoleCard({ role, roles, duties, row, panel, trusteeNames, onHolder, onAdd, onRemove, onMove, onEdit, onPack }) {
  const [draft, setDraft] = useState('');
  const [poolOpen, setPoolOpen] = useState(false);
  const [moving, setMoving] = useState(null);
  const others = roles.filter(r => r.key !== role.key);
  const isPool = role.key === UNASSIGNED;
  const firstAnswer = row ? ROLE_QUESTIONS.map(q => (row[q.key] || '').trim()).find(Boolean) : '';
  const noteSnippet = firstAnswer ? (firstAnswer.length > 60 ? firstAnswer.slice(0, 60) + '…' : firstAnswer) : '';

  function submit(e) {
    e.preventDefault();
    if (!draft.trim()) return;
    onAdd(role.key, draft);
    setDraft('');
  }

  return (
    <div data-testid={`role-${role.key}`} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: '14px 16px', marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{role.label}</div>
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>
            {isPool
              ? 'Not used right now. Move one to a role when someone takes it on.'
              : row?.updated_at ? `Updated ${day(row.updated_at)}${row.updated_by ? ` by ${row.updated_by}` : ''}` : 'Suggested duties. Change them to suit.'}
          </div>
        </div>
        {isPool && (
          <button className="btn-secondary" type="button" data-testid="pool-toggle" aria-expanded={poolOpen} onClick={() => setPoolOpen(o => !o)}>
            {poolOpen ? 'Hide' : `Show (${duties.length})`}
          </button>
        )}
        {!isPool && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-primary" type="button" onClick={() => onPack(role.key)}>Handover pack</button>
          </div>
        )}
      </div>

      {!isPool && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <label htmlFor={`held-by-${role.key}`} style={{ fontSize: 14, color: 'var(--text2)' }}>Held by</label>
          <select
            id={`held-by-${role.key}`}
            className="form-input"
            style={{ width: 'auto', minWidth: 180 }}
            value={row?.held_by || ''}
            onChange={e => onHolder(role.key, e.target.value)}
          >
            <option value="">Nobody picked</option>
            {row?.held_by && !trusteeNames.includes(row.held_by) && <option value={row.held_by}>{row.held_by}</option>}
            {trusteeNames.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      )}
      {!isPool && !panel && (
        <button type="button" data-testid={`note-line-${role.key}`} onClick={() => onEdit(role.key)} style={{ display: 'block', width: '100%', textAlign: 'left', background: '#f7f8fa', border: '1px dashed #cbd5e1', borderRadius: 8, padding: '8px 12px', fontSize: 14, cursor: 'pointer', marginBottom: 8, color: 'var(--text2)' }}>
          {noteSnippet ? `Note: ${noteSnippet} — Edit` : 'No note yet. Add one for the next person.'}
        </button>
      )}
      {panel}

      {isPool && !poolOpen ? null : (<>
      {duties.length === 0 && <p style={{ fontSize: 14, color: 'var(--text2)', margin: '0 0 8px' }}>Nothing here yet.</p>}
      {duties.map(d => (
        <div key={d} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid #f1f1f1', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 160px', fontSize: 14 }}>{d}</span>
          {moving === d ? (
            <>
              <select
                className="form-input"
                autoFocus
                aria-label={`Move ${d} to another role`}
                value=""
                style={{ width: 'auto', minWidth: 140 }}
                onChange={e => { if (e.target.value) { setMoving(null); onMove(role.key, e.target.value, d); } }}
              >
                <option value="">Move to…</option>
                {others.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <button type="button" onClick={() => setMoving(null)} style={{ background: 'none', border: 'none', fontSize: 13, cursor: 'pointer', color: 'var(--text3)' }}>Cancel</button>
            </>
          ) : (
            <button type="button" aria-label={`Choose where to move ${d}`} onClick={() => setMoving(d)} style={{ background: 'none', border: 'none', fontSize: 13, cursor: 'pointer', color: 'var(--primary, #1f6f4a)', textDecoration: 'underline' }}>Move</button>
          )}
          <button type="button" aria-label={`Remove ${d}`} onClick={() => onRemove(role.key, d)} style={{ background: 'none', border: 'none', fontSize: 16, cursor: 'pointer', color: 'var(--text3)' }}>✕</button>
        </div>
      ))}

      <form onSubmit={submit} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <input className="form-input" aria-label={`Add a duty to ${role.label}`} placeholder="Add a duty" maxLength={120} value={draft} onChange={e => setDraft(e.target.value)} style={{ flex: '1 1 200px' }} />
        <button className="btn-secondary" type="submit" disabled={!draft.trim()}>Add</button>
      </form>
      </>)}
    </div>
  );
}

// What each role looks after, with starter duties, so the next person is not starting from nothing.
// Move a duty to another role, add one, or take one off. Trustees only (Our Marae sits in the trustee area).
export default function RoleNotes() {
  const [roles, setRoles] = useState(() => buildRoleList([]));
  const [rows, setRows] = useState({});
  const [duties, setDuties] = useState(() => dutiesByRole(buildRoleList([]), []));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [undo, setUndo] = useState(null);
  const [notice, setNotice] = useState('');
  const [editKey, setEditKey] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [packKey, setPackKey] = useState(null);
  const [userName, setUserName] = useState('');
  const [trusteeNames, setTrusteeNames] = useState([]);

  async function load() {
    const [setup, notes, people] = await Promise.all([
      supabase.from('role_configs').select('role_key, label'),
      supabase.from('role_notes').select('*'),
      supabase.from('profiles').select('full_name').eq('role', 'trustee'),
    ]);
    setTrusteeNames([...new Set((people?.data || []).map(x => (x.full_name || '').trim()).filter(Boolean))].sort());
    const list = buildRoleList(setup.data || [], (notes.data || []).map(r => r.role_key));
    setRoles(list);
    if (notes.error) {
      setLoadError('Could not load the roles.');
    } else {
      setLoadError('');
      const byKey = {};
      (notes.data || []).forEach(r => { byKey[r.role_key] = r; });
      setRows(byKey);
      setDuties(dutiesByRole(list, notes.data || []));
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
    supabase.auth.getUser().then(({ data }) => {
      const id = data?.user?.id;
      if (!id) return;
      supabase.from('profiles').select('full_name').eq('id', id).maybeSingle().then(r => setUserName(r.data?.full_name || ''));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = key => (roles.find(r => r.key === key) || { label: key }).label;

  // Save the duties of each role, in the order given. Returns true when every save worked.
  async function persist(keys, map) {
    for (const key of keys) {
      const { error: e } = await supabase.from('role_notes').upsert(
        { role_key: key, role_name: label(key), duties: map[key], updated_by: userName || null, updated_at: new Date().toISOString() },
        { onConflict: 'role_key' },
      );
      if (e) return false;
    }
    return true;
  }

  // result: { map, changed }. saveOrder: which roles to save first. undoText: shown with an Undo button.
  async function apply(result, saveOrder, undoText) {
    if (!result.changed.length) return;
    const before = duties;
    setError(''); setNotice('');
    setDuties(result.map);
    const ok = await persist(saveOrder, result.map);
    if (!ok) {
      setDuties(before);
      setUndo(null);
      setError('Could not save that change. Please try again.');
      await load();
      return;
    }
    setUndo(undoText ? { text: undoText, before, keys: result.changed } : null);
    if (!undoText) setNotice('Saved.');
    await load();
  }

  async function onHolder(key, name) {
    setError(''); setUndo(null); setNotice('');
    const { error: e } = await supabase.from('role_notes').upsert(
      { role_key: key, role_name: label(key), duties: duties[key] || [], held_by: name || null, updated_by: userName || null, updated_at: new Date().toISOString() },
      { onConflict: 'role_key' },
    );
    if (e) { setError('Could not save. Please try again.'); await load(); return; }
    setNotice('Saved.');
    await load();
  }

  const onAdd = (key, text) => apply(addDuty(duties, key, text), [key], null);
  const onRemove = (key, text) => apply(removeDuty(duties, key, text), [key], `Removed “${text}” from ${label(key)}.`);
  const onMove = (from, to, text) => {
    const r = moveDuty(duties, from, to, text);
    // Add to the new role first, then take it off the old one, so a failed save never loses a duty.
    return apply(r, [to, from], `Moved “${text}” to ${label(to)}.`);
  };

  async function doUndo() {
    const u = undo;
    if (!u) return;
    setUndo(null); setError('');
    const current = duties;
    setDuties(u.before);
    // Put the first role back first, so a failed save leaves a repeat and never a gap.
    const ok = await persist(u.keys, u.before);
    if (!ok) { setDuties(current); setError('Could not undo that. Please try again.'); }
    await load();
  }

  async function addTrustee() {
    const next = nextTrusteeRole(roles);
    if (!next) return;
    setError('');
    const { error: e } = await supabase.from('role_notes').upsert(
      { role_key: next.key, role_name: next.label, duties: [], updated_by: userName || null, updated_at: new Date().toISOString() },
      { onConflict: 'role_key' },
    );
    if (e) { setError('Could not add that. Please try again.'); return; }
    await load();
  }

  function startEdit(key) {
    const row = rows[key] || {};
    const f = {};
    ROLE_QUESTIONS.forEach(q => { f[q.key] = row[q.key] || ''; });
    setForm(f); setEditKey(key); setError('');
  }

  async function saveNote(e) {
    e.preventDefault();
    setSaving(true); setError('');
    const row = { role_key: editKey, role_name: label(editKey), duties: duties[editKey] || [], updated_by: userName || null, updated_at: new Date().toISOString() };
    ROLE_QUESTIONS.forEach(q => { row[q.key] = (form[q.key] || '').trim(); });
    const { error: err } = await supabase.from('role_notes').upsert(row, { onConflict: 'role_key' });
    setSaving(false);
    if (err) { setError('Could not save. Please try again.'); return; }
    setEditKey(null);
    setUndo(null);
    setNotice('Role note saved.');
    load();
  }

  if (loading) return <p style={{ fontSize: 14, color: 'var(--text3)' }}>Loading…</p>;

  const packRole = packKey ? roles.find(r => r.key === packKey) : null;

  const packPanel = packRole ? (
    <HandoverPackPanel
      role={packRole}
      note={rows[packRole.key] || {}}
      duties={duties[packRole.key] || []}
      defaultPerson={rows[packRole.key]?.held_by || ''}
      onClose={() => setPackKey(null)}
    />
  ) : null;
  const editPanel = editKey ? (
    <form onSubmit={saveNote} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18, marginBottom: 14 }}>
      <strong style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>{label(editKey)} role note</strong>
      {ROLE_QUESTIONS.map(q => (
        <div className="form-group" key={q.key}>
          <label className="form-label" htmlFor={`role-note-${q.key}`}>{q.label}</label>
          <textarea id={`role-note-${q.key}`} className="form-input" rows={3} placeholder={q.example} maxLength={2000} style={{ width: '100%', fontFamily: 'inherit' }} value={form[q.key] || ''} onChange={e => setForm({ ...form, [q.key]: e.target.value })} />
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button className="btn-secondary" type="button" onClick={() => setEditKey(null)}>Cancel</button>
      </div>
    </form>
  ) : null;

  return (
    <div data-testid="role-notes">
      <p style={{ fontSize: 14, color: 'var(--text3)', margin: '0 0 12px' }}>
        What each role looks after, so the next person is not starting from nothing. Move a duty to another role, or add your own. No passwords or private details.
      </p>
      <FormError message={loadError || error} />
      {notice && !undo && (
        <div role="status" style={{ background: '#eef6f1', borderRadius: 8, padding: '8px 12px', fontSize: 14, marginBottom: 12 }}>{notice}</div>
      )}
      {undo && (
        <div role="status" style={{ background: '#eef6f1', borderRadius: 8, padding: '8px 12px', fontSize: 14, marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{undo.text} Saved.</span>
          <button type="button" className="btn-secondary" onClick={doUndo}>Undo</button>
        </div>
      )}

      {roles.map(r => (
        <RoleCard
          key={r.key}
          role={r}
          roles={roles}
          duties={duties[r.key] || []}
          row={rows[r.key]}
          panel={editKey === r.key ? editPanel : packKey === r.key ? packPanel : null}
          trusteeNames={trusteeNames}
          onHolder={onHolder}
          onAdd={onAdd}
          onRemove={onRemove}
          onMove={onMove}
          onEdit={startEdit}
          onPack={setPackKey}
        />
      ))}

      {nextTrusteeRole(roles) && (
        <button className="btn-secondary" type="button" onClick={addTrustee}>+ Add another trustee</button>
      )}
    </div>
  );
}
