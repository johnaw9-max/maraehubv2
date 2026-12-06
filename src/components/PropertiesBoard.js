import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { openStorageFile } from '../lib/storageLinks';
import { formatDay } from '../lib/complianceEvidence';
import { groupByAsset } from '../lib/propertyBoard';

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
  const [items, setItems] = useState([]);
  const [assets, setAssets] = useState([]);
  const [completions, setCompletions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [i, a, c] = await Promise.all([
      supabase.from('compliance_items').select('id, name, due_date, last_checked_date, not_applicable_at, asset_id, status'),
      supabase.from('assets').select('id, name, category').order('name'),
      supabase.from('compliance_completions').select('compliance_item_id, done_on, document_url, document_name'),
    ]);
    if (i.error) { setError('This marae has not been set up for buildings yet.'); setLoading(false); return; }
    setItems(i.data || []); setAssets(a.data || []); setCompletions(c.data || []);
    setError(''); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function assign(row, assetId) {
    await supabase.from('compliance_items').update({ asset_id: assetId || null }).eq('id', row.id);
    load();
  }

  async function openProof(proof) {
    const r = await openStorageFile(supabase, 'compliance-docs', proof.url);
    if (!r.ok) alert(r.message);
  }

  if (loading) return <div style={{ padding: 16, color: 'var(--text3)' }}>Loading…</div>;
  const { groups, unassigned } = groupByAsset(assets, items, completions);

  const Row = ({ row, withMove }) => {
    const s = STATUS[row.status] || STATUS.not_set;
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) auto auto auto auto', gap: 10, alignItems: 'center', padding: '7px 0', borderTop: '1px solid var(--border, #eee)', fontSize: 14 }}>
        <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {row.name}
        </div>
        <span style={{ background: s.bg, color: s.fg, borderRadius: 6, padding: '2px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{s.label}</span>
        <span style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>Last done {row.last_done ? formatDay(row.last_done) : '—'}</span>
        <span style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>Next due {row.due_date ? formatDay(row.due_date) : '—'}</span>
        {withMove ? (
          <select className="form-input" value="" onChange={e => assign(row, e.target.value)} style={{ fontSize: 13, padding: '2px 6px' }}>
            <option value="">Move to…</option>
            {assets.map(a => <option key={a.id} value={a.id}>{a.name}{a.category === 'Building' ? '' : ` (${a.category})`}</option>)}
          </select>
        ) : row.proof ? (
          <button onClick={() => openProof(row.proof)} style={{ background: 'none', border: 'none', color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', padding: 0 }}>📎 Proof</button>
        ) : (
          <span style={{ color: 'var(--text3)' }}>No proof</span>
        )}
      </div>
    );
  };

  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>🏠 Properties</div>
      <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 14 }}>
        Each building (and any asset with schedule items) with the checks that belong to it: last done, next due and proof.
        Add buildings in Assets with the category Building.
      </div>
      {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 10 }}>{error}</div>}

      {groups.map(({ asset, rows }) => (
        <div key={asset.id} className="panel" style={{ marginBottom: 14, padding: 14 }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
            {asset.name}{asset.category !== 'Building' && <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text3)' }}> · {asset.category}</span>}
          </div>
          {rows.length === 0
            ? <div style={{ fontSize: 14, color: 'var(--text3)' }}>Nothing here yet. Move items in from "Not yet placed" below.</div>
            : rows.map(r => <Row key={r.id} row={r} />)}
        </div>
      ))}

      {unassigned.length > 0 && (
        <div className="panel" style={{ padding: 14 }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 2 }}>Not yet placed</div>
          <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 6 }}>
            {assets.length === 0 ? 'Add a building in Assets first, then move items into it.' : 'Move each item to the building or asset it belongs to.'}
          </div>
          {unassigned.map(r => <Row key={r.id} row={r} withMove={assets.length > 0} />)}
        </div>
      )}
    </div>
  );
}
