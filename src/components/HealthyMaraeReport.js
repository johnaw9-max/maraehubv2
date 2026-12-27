import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getItemComplianceStatus, isNotApplicable } from '../lib/complianceStatus';
import useProfiles from '../lib/useProfiles';
import { logAudit } from '../lib/audit';
import { usePersistedOpen } from '../lib/usePersistedOpen';
import { indexSources, sourcesForItem, safeUrl, isFullyChecked, NO_SOURCE_NOTE } from '../lib/itemSources';

// Healthy Marae report: one page, one light per area. Read only.
// Sits beside Board View and changes nothing there. Switched on per app with
// REACT_APP_HEALTHY_REPORT=on (test app first).
export const HEALTHY_REPORT_ON = process.env.REACT_APP_HEALTHY_REPORT === 'on';

const LIGHT = {
  green:  { label: 'Green',       dot: '#1F7A4D', bg: '#DCFCE7', fg: '#14532D' },
  orange: { label: 'Orange',      dot: '#D97706', bg: '#FFEDD5', fg: '#7C2D12' },
  red:    { label: 'Red',         dot: '#C0261B', bg: '#FEE2E2', fg: '#7F1D1D' },
  grey:   { label: 'Not checked', dot: '#6B7280', bg: '#F1F5F9', fg: '#334155' },
};

// The six areas of the Marae Governance and Compliance Framework (Draft v0.4, Part 3),
// plus Drinking water, which the Framework lists as a cross-cutting topic.
export const AREA_ORDER = [
  'Governance and accountability',
  'People, health and safety',
  'Buildings, assets and facilities',
  'Emergency and resilience',
  'Financial and organisational management',
  'Information, privacy and continuity',
  'Drinking water',
  'Other',
];

const CATEGORY_AREA = {
  trustee: 'Governance and accountability',
  health_safety: 'People, health and safety',
  building: 'Buildings, assets and facilities',
  civil_defence: 'Emergency and resilience',
  emergency_preparedness: 'Emergency and resilience',
  insurance: 'Financial and organisational management',
  water: 'Drinking water',
};

// Items filed under "other" are placed by what they are about. Anything not
// matched stays under "Other" so nothing is hidden.
const OTHER_RULES = [
  [/annual return|performance report|financ|insur|budget|account/i, 'Financial and organisational management'],
  [/backed up|back up|backup|restore|privacy/i, 'Information, privacy and continuity'],
  [/charit|governed|trustee|minutes|conflict/i, 'Governance and accountability'],
  [/oven|van\b|vehicle|wof|rego|service|roof|building|asset|generator/i, 'Buildings, assets and facilities'],
];

export function areaFor(item) {
  const byCat = CATEGORY_AREA[String(item.category || '').toLowerCase()];
  if (byCat) return byCat;
  const hit = OTHER_RULES.find(([re]) => re.test(item.name || ''));
  return hit ? hit[1] : 'Other';
}

function fmt(d) {
  if (!d) return 'no date';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Pure: turn compliance items into areas with a light each.
export function buildAreas(items) {
  const by = {};
  (items || []).filter(i => !isNotApplicable(i)).forEach(i => {
    const key = areaFor(i);
    (by[key] = by[key] || []).push(i);
  });
  return AREA_ORDER.filter(k => by[k]).map(key => {
    const rows = by[key].map(i => ({ id: i.id, name: i.name, due: i.due_date, status: getItemComplianceStatus(i), source_keys: i.source_keys, owner: i.responsible_name }));
    const open = rows.filter(r => r.status === 'overdue' || r.status === 'due_soon');
    const uncheckedRows = rows.filter(r => r.status === 'not_set');
    const unchecked = uncheckedRows.length;
    const uncheckedNames = uncheckedRows.map(r => r.name).sort((a, b) => String(a).localeCompare(String(b)));
    const light = rows.some(r => r.status === 'overdue') ? 'red'
      : rows.some(r => r.status === 'due_soon') ? 'orange'
      : rows.some(r => r.status === 'not_set') ? 'grey' : 'green';
    return { key, name: key, light, open, unchecked, uncheckedNames, total: rows.length };
  });
}

// "No owner yet" becomes a picker: choose who is responsible, saved straight to the item.
function OwnerPicker({ item, names, onSaved }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function choose(e) {
    const name = e.target.value;
    if (!name) return;
    setBusy(true); setErr('');
    const { error } = await supabase.from('compliance_items')
      .update({ responsible_name: name, updated_at: new Date().toISOString() }).eq('id', item.id);
    setBusy(false);
    if (error) { setErr('Could not save. Please try again.'); return; }
    logAudit({ action: 'update', resourceType: 'compliance_item', resourceId: item.id, resourceName: item.name, metadata: { responsible_name: name } });
    onSaved(item.id, name);
  }
  return (
    <div className="no-print" style={{ marginTop: 4 }}>
      <select aria-label={`Choose an owner for ${item.name}`} defaultValue="" onChange={choose} disabled={busy}
        style={{ fontSize: 14, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', minHeight: 44, maxWidth: '100%' }}>
        <option value="">Choose an owner</option>
        {names.map(n => <option key={n} value={n}>{n}</option>)}
      </select>
      {err && <div style={{ fontSize: 13, color: 'var(--danger)', marginTop: 2 }}>{err}</div>}
    </div>
  );
}

// An item name that opens that item in Compliance (the one place items are completed).
function ItemLink({ name, onOpen }) {
  if (!onOpen) return <span>{name}</span>;
  return (
    <button type="button" onClick={() => onOpen(name)}
      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand)', textDecoration: 'underline', fontSize: 'inherit', fontFamily: 'inherit', textAlign: 'left' }}>
      {name}
    </button>
  );
}

// "N not checked yet" with a Show/Hide list of the item names (folded by default).
function UncheckedList({ area, onOpen }) {
  const [open, toggle] = usePersistedOpen(`healthy_unchecked_${area.key}`, false);
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <button type="button" onClick={toggle} aria-expanded={open} data-testid={`unchecked-toggle-${area.key}`}
        style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text2)', fontSize: 'inherit', fontFamily: 'inherit', textAlign: 'left' }}>
        <span>{area.unchecked} not checked yet</span>
        <span aria-hidden="true" style={{ fontSize: 14, color: 'var(--text3)' }}>{open ? '▲ Hide' : '▼ Show'}</span>
      </button>
      {open && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 20, color: 'var(--text2)' }}>
          {area.uncheckedNames.map((n, i) => (
            <li key={i}><ItemLink name={n} onOpen={onOpen} /></li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Source line under each item, built from the register (never written by AI).
function ItemSource({ item, sources }) {
  const list = sourcesForItem(item, sources);
  if (list.length === 0) return <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 2 }}>{NO_SOURCE_NOTE}</div>;
  return (
    <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 2 }}>
      Source:{' '}
      {list.map((src, n) => {
        const link = safeUrl(src.url);
        return (
          <span key={src.key}>
            {n > 0 && '; '}
            {link ? <a href={link} target="_blank" rel="noopener noreferrer">{src.name}</a> : src.name}
            {!isFullyChecked(src) && ' (partly checked)'}
          </span>
        );
      })}
    </div>
  );
}

export default function HealthyMaraeReport({ onNavigate }) {
  const [areas, setAreas] = useState(null);
  const [sources, setSources] = useState({});
  const [failed, setFailed] = useState(false);
  const [maraeName, setMaraeName] = useState('');
  const profiles = useProfiles();
  const trusteeNames = Array.from(new Set(profiles.filter(p => p.role === 'trustee').map(p => p.full_name).filter(Boolean)));
  const ownerNames = trusteeNames.length ? trusteeNames : Array.from(new Set(profiles.map(p => p.full_name).filter(Boolean)));
  const setOwner = (id, name) => setAreas(prev => prev.map(a => ({ ...a, open: a.open.map(r => r.id === id ? { ...r, owner: name } : r) })));

  useEffect(() => {
    let live = true;
    supabase.from('compliance_items')
      .select('id, name, category, due_date, last_checked_date, not_applicable_at, source_keys, responsible_name')
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setFailed(true); else setAreas(buildAreas(data));
      });
    supabase.from('marae_settings').select('marae_name').maybeSingle()
      .then(({ data }) => { if (live && data && data.marae_name) setMaraeName(data.marae_name); });
    // Sources come from the same register the Compliance tab uses. If they cannot load, items say so.
    supabase.from('legal_sources').select('key, name, status, url')
      .then(({ data }) => { if (live && data) setSources(indexSources(data)); });
    return () => { live = false; };
  }, []);

  if (failed) return <div className="panel" style={{ padding: 20 }}>Could not load. Please try again.</div>;
  if (!areas) return <div className="panel" style={{ padding: 20 }}>Loading…</div>;

  const openItem = name => onNavigate && onNavigate('compliance', { section: null, search: name });
  const todayDisplay = new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
  const count = l => areas.filter(a => a.light === l).length;
  const openTotal = areas.reduce((n, a) => n + a.open.length, 0);
  const uncheckedTotal = areas.reduce((n, a) => n + a.unchecked, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <style>{`
        @media print {
          .sidebar, .mobile-nav-bar, .sidebar-backdrop, .no-print { display: none !important; }
          .main { padding: 0 !important; }
          .panel { box-shadow: none !important; border: 1px solid #ddd !important; break-inside: avoid; }
        }
      `}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0 }}>Healthy Marae report</h2>
          <div style={{ color: 'var(--text2)', marginTop: 4 }}>
            {maraeName ? `${maraeName} · ` : ''}As at {todayDisplay}
          </div>
        </div>
        <div className="no-print" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn" style={{ minHeight: 44, flex: 'none' }} onClick={() => window.print()}>Print or save as PDF</button>
          <button type="button" className="btn" style={{ minHeight: 44, flex: 'none' }} onClick={() => onNavigate && onNavigate('compliance', { section: null })}>{(process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance') === 'Compliance' ? 'Open Compliance' : 'Open the ' + process.env.REACT_APP_COMPLIANCE_LABEL}</button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {['green', 'orange', 'red', 'grey'].map(l => (
          <div key={l} style={{ flex: '1 1 160px', background: LIGHT[l].bg, color: LIGHT[l].fg, borderRadius: 14, padding: '16px 20px' }}>
            <div style={{ fontSize: 36, fontWeight: 700, lineHeight: 1 }}>{count(l)}</div>
            <div style={{ fontWeight: 600, marginTop: 4 }}>{l === 'grey' ? 'Not checked yet' : `${LIGHT[l].label} areas`}</div>
          </div>
        ))}
        <div style={{ flex: '1 1 160px', background: '#fff', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 20px' }}>
          <div style={{ fontSize: 36, fontWeight: 700, lineHeight: 1 }}>{openTotal}</div>
          <div style={{ fontWeight: 600, marginTop: 4 }}>Overdue or due soon</div>
          <div style={{ fontSize: 13, color: 'var(--text2)' }}>{uncheckedTotal} items not checked yet</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {areas.map(a => (
          <div key={a.key} className="panel" style={{ flex: '1 1 380px', minWidth: 0, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{a.name}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, borderRadius: 999, padding: '4px 12px 4px 8px', fontSize: 13, fontWeight: 700, background: LIGHT[a.light].bg, color: LIGHT[a.light].fg }}>
                <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: '50%', background: LIGHT[a.light].dot, display: 'inline-block' }} />
                {LIGHT[a.light].label}
              </div>
            </div>
            {a.open.length === 0 && a.unchecked === 0 && <div style={{ color: 'var(--text2)' }}>Nothing overdue. Nothing due soon.</div>}
            {a.open.map(r => (
              <div key={r.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}><ItemLink name={r.name} onOpen={openItem} /></div>
                  <div style={{ fontSize: 13, color: 'var(--text2)' }}>
                    {r.status === 'overdue' ? 'Overdue: ' : 'Due: '}{fmt(r.due)}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text2)' }}>{r.owner ? `Owner: ${r.owner}` : 'No owner yet'}</div>
                  {!r.owner && ownerNames.length > 0 && <OwnerPicker item={r} names={ownerNames} onSaved={setOwner} />}
                  <ItemSource item={r} sources={sources} />
                </div>
              </div>
            ))}
            {a.unchecked > 0 && <UncheckedList area={a} onOpen={openItem} />}
          </div>
        ))}
      </div>

      <div style={{ fontSize: 13, color: 'var(--text2)', maxWidth: 800 }}>
        Green means nothing we track is overdue. It does not mean the marae meets the law.
      </div>
    </div>
  );
}
