import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import FormError from './FormError';
import { HandoverPackPanel } from './HandoverPackPanel';
import RoleSetupModal from './RoleSetup';
import { ROLE_QUESTIONS } from '../lib/handoverPack';
import { UNASSIGNED, titleMatchFor, titleWithRole, titleWithoutRole, buildRoleList, nextTrusteeRole, dutiesByRole, addDuty, removeDuty, moveDuty } from '../lib/roleDuties';

function day(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

// A handover pack for one role: what it looks after, the role note, then the open items that carry a name.
// Built from what the app already holds. Nothing is saved. Trustees edit the text, then print or copy it.
function RoleCard({ role, roles, duties, row, panel, holder, holderId, trustees, canAssign, onAssign, canSetup, onSetup, onAdd, onRemove, onMove, onEdit, onPack }) {
  const [draft, setDraft] = useState('');
  const [poolOpen, setPoolOpen] = useState(false);
  const [moving, setMoving] = useState(null);
  const [dutiesOpen, setDutiesOpen] = useState(false);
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
              : row?.updated_at ? `Updated ${day(row.updated_at)}${row.updated_by ? ` by ${row.updated_by}` : ''}` : 'Ready to use. Change a duty only if it is wrong for your marae.'}
          </div>
        </div>
        {isPool && (
          <button className="btn-secondary" type="button" data-testid="pool-toggle" aria-expanded={poolOpen} onClick={() => setPoolOpen(o => !o)}>
            {poolOpen ? 'Hide' : `Show (${duties.length})`}
          </button>
        )}
        {!isPool && (
          <div style={{ display: 'flex', gap: 8 }}>
            {canSetup && <button className="btn-secondary" type="button" onClick={() => onSetup(role.key)}>Set up recurring jobs</button>}
            <button className="btn-primary" type="button" onClick={() => onPack(role.key)}>Handover pack</button>
          </div>
        )}
      </div>

      {holder !== undefined && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <label htmlFor={`held-by-${role.key}`} style={{ fontSize: 14, color: 'var(--text2)' }}>Held by</label>
          {canAssign ? (
          <select
            id={`held-by-${role.key}`}
            data-testid={`held-by-${role.key}`}
            className="form-input"
            style={{ width: 'auto', minWidth: 200 }}
            value={holderId || ''}
            onChange={e => onAssign(role.key, e.target.value)}
          >
            <option value="">Nobody picked</option>
            {trustees.map(t => <option key={t.id} value={t.id}>{t.full_name.trim()}</option>)}
          </select>
          ) : (
            <span data-testid={`held-by-${role.key}`}>{holder ? holder : 'Nobody has this title yet'}</span>
          )}
        </div>
      )}
      {!isPool && !panel && (
        <button type="button" data-testid={`note-line-${role.key}`} onClick={() => onEdit(role.key)} style={{ display: 'block', width: '100%', textAlign: 'left', background: '#f7f8fa', border: '1px dashed #cbd5e1', borderRadius: 8, padding: '8px 12px', fontSize: 14, cursor: 'pointer', marginBottom: 8, color: 'var(--text2)' }}>
          {noteSnippet ? `Note: ${noteSnippet} — Edit` : 'Nothing needed. Add a note only if the next person will not find it in MaraeHub.'}
        </button>
      )}
      {panel}

      {!isPool && (
        <button type="button" data-testid={`duties-toggle-${role.key}`} aria-expanded={dutiesOpen} onClick={() => setDutiesOpen(o => !o)} style={{ background: 'none', border: 'none', padding: '4px 0', fontSize: 14, cursor: 'pointer', color: 'var(--primary, #1f6f4a)', textDecoration: 'underline' }}>
          {dutiesOpen ? 'Hide duties' : `Duties (${duties.length})`}
        </button>
      )}
      {(isPool ? !poolOpen : !dutiesOpen) ? null : (<>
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
export default function RoleNotes({ isAdmin = false }) {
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
  const [packPerson, setPackPerson] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const [userName, setUserName] = useState('');
  const [trustees, setTrustees] = useState([]);
  const [activeRoles, setActiveRoles] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [setupKey, setSetupKey] = useState(null);

  async function load() {
    const [setup, notes, people] = await Promise.all([
      supabase.from('role_configs').select('role_key, label, is_active'),
      supabase.from('role_notes').select('*'),
      supabase.from('profiles').select('id, full_name, title').eq('role', 'trustee'),
    ]);
    setTrustees((people?.data || []).filter(x => (x.full_name || '').trim()));
    setActiveRoles((setup.data || []).filter(r => r.is_active).map(r => r.role_key));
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
    supabase.from('workflow_templates').select('id, name').eq('is_active', true).then(r => setTemplates(r?.data || []), () => setTemplates([]));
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

  // Who holds the role is already on each trustee's title (Settings → Marae Profile). Read it, never copy it.
  function holderOf(key) {
    const test = titleMatchFor(key);
    if (!test) return undefined;
    const found = trustees.find(t => test.test(t.title || ''));
    return found ? found.full_name.trim() : null;
  }

  function holderIdOf(key) {
    const test = titleMatchFor(key);
    if (!test) return '';
    const found = trustees.find(t => test.test(t.title || ''));
    return found ? found.id : '';
  }

  // Pick who holds a role. The trustee's title is the one record, so this updates the title: add the role to the new holder, then take it off the old one.
  async function onAssign(key, newId) {
    setError(''); setUndo(null); setNotice('');
    const roleLabel = label(key);
    const oldHolders = trustees.filter(t => titleMatchFor(key).test(t.title || '') && t.id !== newId);
    const writes = [];
    if (newId) {
      const person = trustees.find(t => t.id === newId);
      writes.push([newId, titleWithRole(person?.title, key, roleLabel)]);
    }
    oldHolders.forEach(t => writes.push([t.id, titleWithoutRole(t.title, key)]));
    for (const [id, title] of writes) {
      const { error: e } = await supabase.from('profiles').update({ title: title || null }).eq('id', id);
      if (e) { setError('Could not save. Only an admin trustee can change a title.'); await load(); return; }
    }
    setNotice('Saved.');
    setLeaving(oldHolders.length ? { key, name: oldHolders[0].full_name.trim() } : null);
    await load();
  }

  const shownRoles = roles;
  const officeTitle = t => roles.some(r => { const re = titleMatchFor(r.key); return re && re.test(t.title || ''); });
  const otherTrustees = trustees.filter(t => !officeTitle(t));
  const packRole = packKey === 'other' ? { key: 'other', label: 'Trustee' } : packKey ? roles.find(r => r.key === packKey) : null;

  const packPanel = packRole ? (
    <HandoverPackPanel
      role={packRole}
      note={rows[packRole.key] || {}}
      duties={duties[packRole.key] || []}
      defaultPerson={packPerson || holderOf(packRole.key) || ''}
      onClose={() => { setPackKey(null); setPackPerson(null); }}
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
        What each role looks after. It is ready to use as it is. Change only what is wrong. No passwords or private details.
      </p>
      <FormError message={loadError || error} />
      {notice && !undo && (
        <div role="status" style={{ background: '#eef6f1', borderRadius: 8, padding: '8px 12px', fontSize: 14, marginBottom: 12 }}>{notice}</div>
      )}
      {leaving && (
        <div role="status" data-testid="leaving-bar" style={{ background: '#fff7e6', borderRadius: 8, padding: '8px 12px', fontSize: 14, marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{leaving.name} no longer holds {label(leaving.key)}. Print what they were looking after, so the next person has it.</span>
          <button type="button" className="btn-primary" onClick={() => { setPackPerson(leaving.name); setPackKey(leaving.key); setLeaving(null); }}>Handover pack</button>
          <button type="button" className="btn-secondary" onClick={() => setLeaving(null)}>Not now</button>
        </div>
      )}
      {undo && (
        <div role="status" style={{ background: '#eef6f1', borderRadius: 8, padding: '8px 12px', fontSize: 14, marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{undo.text} Saved.</span>
          <button type="button" className="btn-secondary" onClick={doUndo}>Undo</button>
        </div>
      )}

      {shownRoles.map(r => (
        <RoleCard
          key={r.key}
          role={r}
          roles={shownRoles}
          duties={duties[r.key] || []}
          row={rows[r.key]}
          panel={editKey === r.key ? editPanel : packKey === r.key ? packPanel : null}
          holder={holderOf(r.key)}
          holderId={holderIdOf(r.key)}
          trustees={trustees}
          canAssign={isAdmin}
          onAssign={onAssign}
          canSetup={activeRoles.includes(r.key)}
          onSetup={setSetupKey}
          onAdd={onAdd}
          onRemove={onRemove}
          onMove={onMove}
          onEdit={startEdit}
          onPack={k => { setPackPerson(null); setPackKey(k); }}
        />
      ))}

      {otherTrustees.length > 0 && (
        <div data-testid="other-trustees" style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: '14px 16px', marginBottom: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Other trustees</div>
          <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 8 }}>Trustees not placed yet. Pick them on a role above, or use their pack here.</div>
          {otherTrustees.map(t => {
            const name = t.full_name.trim();
            const extra = (t.title || '').trim();
            return (
              <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid #f1f1f1', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 160px', fontSize: 14 }}>{name}{extra && !/^trustee$/i.test(extra) ? ` — ${extra}` : ''}</span>
                <button className="btn-secondary" type="button" aria-label={`Handover pack for ${name}`} onClick={() => { setPackPerson(name); setPackKey('other'); }}>Handover pack</button>
              </div>
            );
          })}
          {packKey === 'other' && packPanel}
        </div>
      )}

      {setupKey && (
        <RoleSetupModal
          trustee={{ full_name: holderOf(setupKey) || '', email: '' }}
          templates={templates}
          initialRoleKey={setupKey}
          onClose={() => setSetupKey(null)}
        />
      )}


      {nextTrusteeRole(roles) && (
        <button className="btn-secondary" type="button" onClick={addTrustee}>+ Add another trustee</button>
      )}
    </div>
  );
}
