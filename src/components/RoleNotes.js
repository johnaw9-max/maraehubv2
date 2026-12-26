import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import FormError from './FormError';
import { HandoverPackPanel } from './HandoverPackPanel';
import RoleSetupModal from './RoleSetup';
import { ROLE_QUESTIONS } from '../lib/handoverPack';
import { UNASSIGNED, titleMatchFor, holdMode, titleWithRole, titleWithoutRole, buildRoleList, nextTrusteeRole, dutiesByRole, addDuty, removeDuty, moveDuty } from '../lib/roleDuties';

// A starting sentence for "What does this job involve?", for the three office roles. Other roles use the general one.
const WHAT_DRAFT = {
  chairperson: 'Runs the hui and speaks for the marae. Signs off the minutes.',
  secretary: 'Takes the minutes and sends the agenda. Keeps the trustee list.',
  treasurer: 'Keeps the accounts and pays the bills. Reports to the trustees.',
};

function day(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

// A handover pack for one role: what it looks after, the role note, then the open items that carry a name.
// Built from what the app already holds. Nothing is saved. Trustees edit the text, then print or copy it.
const isPoolRole = role => role.key === UNASSIGNED;

function RoleCard({ role, roles, duties, pool, msg, pending, onResolve, optionLabel, canDelete, confirming, confirmText, onAskDelete, onConfirmDelete, onCancelDelete, row, panel, holder, holderId, backup, backupId, trustees, canAssign, onAssign, onBackup, canSetup, onSetup, onAdd, onRemove, onMove, onEdit, onPack }) {
  const [draft, setDraft] = useState('');
  const [poolOpen, setPoolOpen] = useState(false);
  const [moving, setMoving] = useState(null);
  const [dutiesOpen, setDutiesOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const suggestions = isPoolRole(role) ? [] : (pool || []).filter(d => !duties.includes(d));
  const others = roles.filter(r => r.key !== role.key);
  const isPool = isPoolRole(role);
  const firstAnswer = row ? ROLE_QUESTIONS.map(q => (row[q.key] || '').trim()).find(Boolean) : '';
  const noteSnippet = firstAnswer ? (firstAnswer.length > 60 ? firstAnswer.slice(0, 60) + '…' : firstAnswer) : '';

  function submit(e) {
    e.preventDefault();
    if (!draft.trim()) { setHint(true); return; }
    setHint(false);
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
              ? 'Add anything new here first. Move it to a role when someone takes it on.'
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
            {canDelete && <button className="btn-secondary" type="button" aria-label={`Delete ${role.label}`} onClick={() => onAskDelete(role.key)}>Delete</button>}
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
          {canAssign ? (
            <>
              <label htmlFor={`backup-${role.key}`} style={{ fontSize: 14, color: 'var(--text2)', marginLeft: 8 }}>Backup</label>
              <select id={`backup-${role.key}`} data-testid={`backup-${role.key}`} className="form-input" style={{ width: 'auto', minWidth: 160 }} value={backupId || ''} onChange={e => onBackup(role.key, e.target.value)}>
                <option value="">No backup</option>
                {trustees.map(t => <option key={t.id} value={t.id}>{t.full_name.trim()}</option>)}
              </select>
            </>
          ) : (backup ? <span data-testid={`backup-${role.key}`} style={{ fontSize: 14, color: 'var(--text2)' }}>Backup: {backup}</span> : null)}
        </div>
      )}
      {pending && (
        <div id={`pending-${role.key}`} role="status" data-testid={`pending-${role.key}`} style={{ background: '#fff7e6', borderRadius: 8, padding: '8px 12px', fontSize: 14, margin: '8px 0', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{pending.mainName} already holds {role.label}. What should {pending.personName} be?</span>
          <button type="button" className="btn-secondary" onClick={() => onResolve('backup')}>Backup</button>
          <button type="button" className="btn-primary" onClick={() => onResolve('main')}>Give it to {pending.personName}</button>
          <button type="button" className="btn-secondary" onClick={() => onResolve('cancel')}>Cancel</button>
        </div>
      )}
      {confirming && (
        <div role="status" data-testid={`confirm-delete-${role.key}`} style={{ background: '#fdecea', borderRadius: 8, padding: '8px 12px', fontSize: 14, margin: '8px 0', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{confirmText}</span>
          <button type="button" className="btn-primary" onClick={() => onConfirmDelete(role.key)}>Delete {role.label}</button>
          <button type="button" className="btn-secondary" onClick={onCancelDelete}>Cancel</button>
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
                {others.map(o => <option key={o.key} value={o.key}>{optionLabel(o)}</option>)}
              </select>
              <button type="button" onClick={() => setMoving(null)} style={{ background: 'none', border: 'none', fontSize: 13, cursor: 'pointer', color: 'var(--text3)' }}>Cancel</button>
            </>
          ) : (
            <button type="button" aria-label={`Choose where to move ${d}`} onClick={() => setMoving(d)} style={{ background: 'none', border: 'none', fontSize: 13, cursor: 'pointer', color: 'var(--primary, #1f6f4a)', textDecoration: 'underline' }}>Move</button>
          )}
          <button type="button" aria-label={`Remove ${d}`} onClick={() => onRemove(role.key, d)} style={{ background: 'none', border: 'none', fontSize: 16, cursor: 'pointer', color: 'var(--text3)' }}>✕</button>
        </div>
      ))}

      {suggestions.length > 0 && (
        <div data-testid={`suggest-${role.key}`} style={{ marginTop: 8 }}>
          <select className="form-input" aria-label={`Give a duty from Other trustee duties to ${role.label}`} value="" style={{ width: 'auto', minWidth: 220 }} onChange={e => { if (e.target.value) onMove(UNASSIGNED, role.key, e.target.value); }}>
            <option value="">Pick from Other trustee duties…</option>
            {suggestions.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      )}
      <form onSubmit={submit} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <input className="form-input" aria-label={`Add a duty to ${role.label}`} placeholder="Or type your own duty" maxLength={120} value={draft} onChange={e => { setDraft(e.target.value); setHint(false); }} style={{ flex: '1 1 200px' }} />
        <button className="btn-secondary" type="submit">Add</button>
      </form>
      {msg && <p role="status" data-testid={`card-msg-${role.key}`} style={{ fontSize: 13, color: 'var(--text2)', margin: '6px 0 0' }}>{msg}</p>}
      {hint && <p role="status" style={{ fontSize: 13, color: 'var(--text2)', margin: '6px 0 0' }}>Type a duty first{suggestions.length > 0 ? ', or pick one above' : ''}.</p>}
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
  const [cardMsg, setCardMsg] = useState({ key: '', text: '' });
  const [pending, setPending] = useState(null);
  const [howOpen, setHowOpen] = useState(false);
  const [confirmKey, setConfirmKey] = useState(null);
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
  const matchFor = key => titleMatchFor(key, label(key));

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
    if (!result.changed.length) return undefined;
    const before = duties;
    setError(''); setNotice('');
    setDuties(result.map);
    const ok = await persist(saveOrder, result.map);
    if (!ok) {
      setDuties(before);
      setUndo(null);
      setError('Could not save that change. Please try again.');
      await load();
      return false;
    }
    setUndo(undoText ? { text: undoText, before, keys: result.changed } : null);
    if (!undoText) setNotice('Saved.');
    await load();
    return true;
  }

  // The answer to Add is shown on the card itself, so it is never out of sight.
  const onAdd = async (key, text) => {
    const t = String(text || '').trim();
    setCardMsg({ key, text: '' });
    if (t && (duties[key] || []).some(d => d.toLowerCase() === t.toLowerCase())) { setCardMsg({ key, text: 'That duty is already here.' }); return; }
    const ok = await apply(addDuty(duties, key, text), [key], null);
    if (ok === true) setCardMsg({ key, text: `Added “${t}”.` });
    else if (ok === false) setCardMsg({ key, text: 'Could not save that. Please try again.' });
    else setCardMsg({ key, text: 'That could not be added. Keep it short, and under 40 duties.' });
  };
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
  // Who holds a role is on each trustee's title. The main holder and the backup are both read from it, never copied.
  const holderWith = (key, mode) => trustees.find(t => holdMode(t.title, key, label(key)) === mode);
  function holderOf(key) {
    if (!matchFor(key)) return undefined;
    const found = holderWith(key, 'main');
    return found ? found.full_name.trim() : null;
  }
  const holderIdOf = key => (holderWith(key, 'main') || {}).id || '';
  const backupOf = key => { const f = holderWith(key, 'backup'); return f ? f.full_name.trim() : ''; };
  const backupIdOf = key => (holderWith(key, 'backup') || {}).id || '';

  async function writeTitles(writes) {
    for (const [id, title] of writes) {
      const { error: e } = await supabase.from('profiles').update({ title: title || null }).eq('id', id);
      if (e) { setError('Could not save. Only an admin trustee can change a title.'); await load(); return false; }
    }
    return true;
  }

  // Pick who holds a role. Anyone can pick any role. If someone already holds it, the new person becomes the backup and the app says so.
  // To change the main holder, take them off first (Nobody picked), then pick the new one.
  async function onAssign(key, newId) {
    setError(''); setUndo(null); setNotice(''); setLeaving(null);
    const roleLabel = label(key);
    const main = holderWith(key, 'main');
    if (!newId) {
      if (!main) return;
      if (!(await writeTitles([[main.id, titleWithoutRole(main.title, key, roleLabel, 'main')]]))) return;
      setNotice('Saved.');
      setLeaving({ key, name: main.full_name.trim() });
      await load();
      return;
    }
    const person = trustees.find(t => t.id === newId);
    if (!person) return;
    if (main && main.id === newId) { setNotice(`${person.full_name.trim()} already holds ${roleLabel}.`); return; }
    if (main) {
      setPending({ key, newId });
      setTimeout(() => { const el = document.getElementById(`pending-${key}`); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 50);
      return;
    }
    if (!(await writeTitles([[newId, titleWithRole(titleWithoutRole(person.title, key, roleLabel, 'backup'), key, roleLabel, 'main')]]))) return;
    setNotice('Saved.');
    await load();
  }

  // Someone already holds the role. Ask: make the new person the backup, or give the role to them.
  async function resolvePending(choice) {
    const p = pending;
    setPending(null);
    if (!p || choice === 'cancel') return;
    setError(''); setUndo(null); setNotice(''); setLeaving(null);
    const { key, newId } = p;
    const roleLabel = label(key);
    const main = holderWith(key, 'main');
    const person = trustees.find(t => t.id === newId);
    if (!person || !main) return;
    if (choice === 'backup') {
      const writes = [[newId, titleWithRole(person.title, key, roleLabel, 'backup')]];
      trustees.filter(t => t.id !== newId && holdMode(t.title, key, roleLabel) === 'backup').forEach(t => writes.push([t.id, titleWithoutRole(t.title, key, roleLabel, 'backup')]));
      if (!(await writeTitles(writes))) return;
      setNotice(`${person.full_name.trim()} is now the backup for ${roleLabel}.`);
      await load();
      return;
    }
    const writes = [[newId, titleWithRole(titleWithoutRole(person.title, key, roleLabel, 'backup'), key, roleLabel, 'main')]];
    writes.push([main.id, titleWithoutRole(main.title, key, roleLabel, 'main')]);
    if (!(await writeTitles(writes))) return;
    setNotice(`${person.full_name.trim()} now holds ${roleLabel}.`);
    setLeaving({ key, name: main.full_name.trim() });
    await load();
  }

  // A role in a drop-down: its name, plus who holds it ("Trustee 1 – Maude Maxwell"). Nothing stored twice.
  const optionLabel = (r) => {
    if (r.key === UNASSIGNED) return r.label;
    const who = holderOf(r.key);
    if (who) return `${r.label} – ${who}`;
    return /^trustee_\d+$/.test(r.key) ? `${r.label} – empty` : r.label;
  };

  // Delete a trustee slot. Its duties go back to Other trustee duties, and the title comes off whoever held it.
  async function deleteRole(key) {
    setConfirmKey(null); setError(''); setUndo(null); setNotice(''); setLeaving(null);
    const roleLabel = label(key);
    const pool = duties[UNASSIGNED] || [];
    const moved = (duties[key] || []).filter(d => !pool.some(x => x.toLowerCase() === d.toLowerCase()));
    if (moved.length) {
      const map = { ...duties, [UNASSIGNED]: [...pool, ...moved].slice(0, 40), [key]: [] };
      if (!(await persist([UNASSIGNED], map))) { setError('Could not delete that. Please try again.'); await load(); return; }
    }
    const holders = trustees.filter(t => holdMode(t.title, key, roleLabel));
    if (holders.length && !(await writeTitles(holders.map(t => [t.id, titleWithoutRole(t.title, key, roleLabel)])))) return;
    const { error: e } = await supabase.from('role_notes').delete().eq('role_key', key);
    if (e) { setError('Could not delete that. Please try again.'); await load(); return; }
    setNotice(/^trustee_[12]$/.test(key) ? `Cleared ${roleLabel}. It stays as an empty slot.` : `Deleted ${roleLabel}.`);
    await load();
  }

  async function onBackup(key, newId) {
    setError(''); setUndo(null); setNotice(''); setLeaving(null);
    const roleLabel = label(key);
    const writes = trustees.filter(t => t.id !== newId && holdMode(t.title, key, roleLabel) === 'backup').map(t => [t.id, titleWithoutRole(t.title, key, roleLabel, 'backup')]);
    if (newId) {
      const person = trustees.find(t => t.id === newId);
      if (!person) return;
      if (holdMode(person.title, key, roleLabel) === 'main') { setNotice(`${person.full_name.trim()} already holds ${roleLabel}.`); return; }
      writes.push([newId, titleWithRole(person.title, key, roleLabel, 'backup')]);
    }
    if (!(await writeTitles(writes))) return;
    setNotice('Saved.');
    await load();
  }

  const shownRoles = roles;
  const officeTitle = t => roles.some(r => { const re = titleMatchFor(r.key, r.label); return re && re.test(t.title || ''); });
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
          {!(form[q.key] || '').trim() && (
            <div style={{ fontSize: 13, color: 'var(--text3)', marginTop: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span>Example: {q.key === 'what_it_does' && WHAT_DRAFT[editKey] ? WHAT_DRAFT[editKey] : q.draft}</span>
              <button type="button" className="btn-secondary" aria-label={`Use the example for ${q.label}`} onClick={() => setForm({ ...form, [q.key]: q.key === 'what_it_does' && WHAT_DRAFT[editKey] ? WHAT_DRAFT[editKey] : q.draft })}>Use this</button>
            </div>
          )}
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
      <div data-testid="role-notes-howto" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 16px', marginBottom: 14 }}>
        <button type="button" data-testid="role-notes-howto-toggle" aria-expanded={howOpen} onClick={() => setHowOpen(o => !o)}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0, font: 'inherit', color: 'inherit' }}>
          <strong style={{ fontSize: 14 }}>ℹ️ How this works</strong>
          <span aria-hidden="true" style={{ fontSize: 14, color: 'var(--text3)' }}>{howOpen ? '▲ Hide' : '▼ Show'}</span>
        </button>
        {howOpen && (
          <ol style={{ fontSize: 14, lineHeight: 1.55, margin: '8px 0 0', paddingLeft: 20 }}>
            <li>Each role lists what it looks after. It is ready to use as it is.</li>
            <li>Pick who holds it, and a backup.</li>
            <li>Add a note only if the next person will not find it in MaraeHub.</li>
            <li>The Handover pack gives all of it to the next person.</li>
            <li>New jobs go in Other trustee duties, at the bottom.</li>
            <li>No passwords or private details.</li>
          </ol>
        )}
      </div>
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
          pool={duties[UNASSIGNED] || []}
          msg={cardMsg.key === r.key ? cardMsg.text : ''}
          pending={pending && pending.key === r.key ? { mainName: (holderOf(r.key) || ''), personName: ((trustees.find(t => t.id === pending.newId) || {}).full_name || '').trim() } : null}
          onResolve={resolvePending}
          optionLabel={optionLabel}
          canDelete={isAdmin && /^trustee_\d+$/.test(r.key)}
          confirming={confirmKey === r.key}
          confirmText={`Delete ${r.label}? Its duties go to Other trustee duties${holderOf(r.key) ? `, and ${holderOf(r.key)} loses this title` : ''}.${/^trustee_[12]$/.test(r.key) ? ' It stays as an empty slot.' : ''}`}
          onAskDelete={setConfirmKey}
          onConfirmDelete={deleteRole}
          onCancelDelete={() => setConfirmKey(null)}
          row={rows[r.key]}
          panel={editKey === r.key ? editPanel : packKey === r.key ? packPanel : null}
          holder={holderOf(r.key)}
          holderId={holderIdOf(r.key)}
          backup={backupOf(r.key)}
          backupId={backupIdOf(r.key)}
          onBackup={onBackup}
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
          <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 8 }}>Not on a role yet. Pick one, or open their pack.</div>
          {otherTrustees.map(t => {
            const name = t.full_name.trim();
            const extra = (t.title || '').trim();
            return (
              <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid #f1f1f1', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 160px', fontSize: 14 }}>{name}{extra && !/^trustee$/i.test(extra) ? ` — ${extra}` : ''}</span>
                <select className="form-input" aria-label={`Pick a role for ${name}`} value="" disabled={!isAdmin} style={{ width: 'auto', minWidth: 150 }} onChange={e => { if (e.target.value) onAssign(e.target.value, t.id); }}>
                  <option value="">Pick a role…</option>
                  {roles.filter(r => r.key !== UNASSIGNED).map(r => <option key={r.key} value={r.key}>{optionLabel(r)}</option>)}
                </select>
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


      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {nextTrusteeRole(roles) && (
          <button className="btn-secondary" type="button" onClick={addTrustee}>+ Add another trustee</button>
        )}
      </div>
    </div>
  );
}
