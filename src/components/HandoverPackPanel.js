import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { buildHandoverPack, handoverPackToText } from '../lib/handoverPack';
import { fetchTrusteeDecisions } from '../lib/trusteeWorkload';
import { TITLE_MATCH, titleParts, buildRoleList, dutiesByRole } from '../lib/roleDuties';

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function HandoverPackPanel({ role, note, duties, defaultPerson, onClose }) {
  const today = new Date().toISOString().slice(0, 10);
  const [person, setPerson] = useState(defaultPerson || '');
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [msg, setMsg] = useState('');
  const [data, setData] = useState(null);
  const [decisions, setDecisions] = useState([]);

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
    let live = true;
    if (!person.trim()) { setDecisions([]); return undefined; }
    (async () => {
      try {
        const d = await fetchTrusteeDecisions(person);
        if (live) setDecisions(d || []);
      } catch (e) { if (live) setDecisions([]); }
    })();
    return () => { live = false; };
  }, [person]);

  useEffect(() => {
    if (!data || edited) return;
    setText(handoverPackToText(buildHandoverPack({ ...data, role: role.label, note, duties, person, today, decisions })));
  }, [data, edited, person, role, note, duties, today, decisions]);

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

// The one Handover Pack for a trustee, opened from Settings. The role comes from the trustee's title.
export function TrusteeHandoverModal({ trustee, onClose }) {
  const [state, setState] = useState(null);

  useEffect(() => {
    let live = true;
    (async () => {
      let rows = [];
      try {
        const r = await supabase.from('role_notes').select('*');
        rows = r?.data || [];
      } catch (e) { rows = []; }
      const roles = buildRoleList([], rows.map(x => x.role_key));
      const parts = titleParts(trustee.title);
      const key = Object.keys(TITLE_MATCH).find(k => parts.some(part => TITLE_MATCH[k].test(part)));
      const role = key ? roles.find(x => x.key === key) : null;
      if (!live) return;
      setState({
        role: role || { key: 'trustee', label: (trustee.title || '').trim() || 'Trustee' },
        note: role ? (rows.find(x => x.role_key === role.key) || {}) : {},
        duties: role ? (dutiesByRole(roles, rows)[role.key] || []) : [],
      });
    })();
    return () => { live = false; };
  }, [trustee]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1100, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
      <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 720, padding: 20 }}>
        {state ? (
          <HandoverPackPanel role={state.role} note={state.note} duties={state.duties} defaultPerson={trustee.full_name || ''} onClose={onClose} />
        ) : <p style={{ fontSize: 14, color: 'var(--text3)' }}>Loading…</p>}
      </div>
    </div>
  );
}
