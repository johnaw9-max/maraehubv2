import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { openStorageFile } from '../lib/storageLinks';
import { formatDay } from '../lib/complianceEvidence';
import { groupByProperty } from '../lib/propertyBoard';

// Properties: each building or site holds its own recurring checks and equipment (first aid
// kits, fire extinguishers, alarms) with last done, next due and proof. The Maintenance
// Schedule is still the one list; this view groups it by where things are.
const STATUS = {
  overdue:   { label: 'Overdue',   bg: '#faeae7', fg: 'var(--danger)' },
  due_soon:  { label: 'Due soon',  bg: '#fdf0dc', fg: 'var(--warning)' },
  compliant: { label: 'Current',   bg: '#e8f4ef', fg: 'var(--success)' },
  not_set:   { label: 'No date yet', bg: '#f1f1f1', fg: 'var(--text3)' },
};

export default function PropertiesBoard() {
  const [properties, setProperties] = useState([]);
  const [items, setItems] = useState([]);
  const [assets, setAssets] = useState([]);
  const [completions, setCompletions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, i, a, c] = await Promise.all([
      supabase.from('properties').select('*').order('name'),
      supabase.from('compliance_items').select('id, name, due_date, last_checked_date, not_applicable_at, property_id, status'),
      supabase.from('assets').select('id, name, last_service, next_service, property_id'),
      supabase.from('compliance_completions').select('compliance_item_id, done_on, document_url, document_name'),
    ]);
    if (p.error) { setError('Properties are not set up for this marae yet.'); setLoading(false); return; }
    setProperties(p.data || []); setItems(i.data || []); setAssets(a.data || []); setCompletions(c.data || []);
    setError(''); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function addProperty() {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    const { error: err } = await supabase.from('properties').insert({ name });
    setBusy(false);
    if (err) { setError('Could not add the property. Please try again.'); return; }
    setNewName(''); load();
  }

  async function renameProperty(p) {
    const name = window.prompt('Property name', p.name);
    if (!name || !name.trim() || name.trim() === p.name) return;
    await supabase.from('properties').update({ name: name.trim() }).eq('id', p.id);
    load();
  }

  async function deleteProperty(p) {
    if (!window.confirm(`Delete "${p.name}"? Its items go back to "Not yet at a property". Nothing else is deleted.`)) return;
    await supabase.from('properties').delete().eq('id', p.id);
    load();
  }

  async function assign(row, propertyId) {
    const table = row.kind === 'item' ? 'compliance_items' : 'assets';
    await supabase.from(table).update({ property_id: propertyId || null }).eq('id', row.id);
    load();
  }

  async function openProof(proof) {
    const r = await openStorageFile(supabase, 'compliance-docs', proof.url);
    if (!r.ok) alert(r.message);
  }

  if (loading) return <div style={{ padding: 16, color: 'var(--text3)' }}>Loading…</div>;
  const { groups, unassigned } = groupByProperty(properties, items, assets, completions);

  const Row = ({ row, withMove }) => {
    const s = STATUS[row.status] || STATUS.not_set;
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) auto auto auto auto', gap: 10, alignItems: 'center', padding: '7px 0', borderTop: '1px solid var(--border, #eee)', fontSize: 14 }}>
        <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {row.kind === 'asset' ? '🧰 ' : ''}{row.name}
        </div>
        <span style={{ background: s.bg, color: s.fg, borderRadius: 6, padding: '2px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{s.label}</span>
        <span style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>Last done {row.last_done ? formatDay(row.last_done) : '—'}</span>
        <span style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>Next due {row.due_date ? formatDay(row.due_date) : '—'}</span>
        {withMove ? (
          <select className="form-input" value="" onChange={e => assign(row, e.target.value)} style={{ fontSize: 13, padding: '2px 6px' }}>
            <option value="">Move to…</option>
            {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : row.proof ? (
          <button onClick={() => openProof(row.proof)} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', padding: 0 }}>📎 Proof</button>
        ) : (
          <span style={{ color: 'var(--text3)' }}>{row.kind === 'item' ? 'No proof' : ''}</span>
        )}
      </div>
    );
  };

  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>🏠 Properties</div>
      <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 14 }}>
        Each building or site and the checks and equipment that belong to it: last done, next due and proof.
      </div>
      {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 10 }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input className="form-input" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Add a property, e.g. Wharenui" maxLength={80}
          onKeyDown={e => { if (e.key === 'Enter') addProperty(); }} />
        <button className="btn" onClick={addProperty} disabled={busy || !newName.trim()}>Add</button>
      </div>

      {groups.map(({ property, rows }) => (
        <div key={property.id} className="panel" style={{ marginBottom: 14, padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{property.name}</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => renameProperty(property)} style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', padding: 0 }}>Rename</button>
              <button onClick={() => deleteProperty(property)} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: 0 }}>Delete</button>
            </div>
          </div>
          {rows.length === 0
            ? <div style={{ fontSize: 14, color: 'var(--text3)' }}>Nothing here yet. Move items in from "Not yet at a property" below.</div>
            : rows.map(r => <Row key={r.kind + r.id} row={r} />)}
        </div>
      ))}

      {unassigned.length > 0 && (
        <div className="panel" style={{ padding: 14 }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 2 }}>Not yet at a property</div>
          <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 6 }}>
            {properties.length === 0 ? 'Add a property above, then move items into it.' : 'Move each item to the building it belongs to.'}
          </div>
          {unassigned.map(r => <Row key={r.kind + r.id} row={r} withMove={properties.length > 0} />)}
        </div>
      )}
    </div>
  );
}
