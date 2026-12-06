import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { formatDay } from '../lib/complianceEvidence';
import { lifeCycle, STAGE_LABEL } from '../lib/assetLifeCycle';

// Life cycle of one asset: bought, expected life, how much is used, when to replace and what
// it will cost. Edited here directly; worked out from the dates, never guessed.
const BAR = { new: '#1a7a4a', mid: '#1a7a4a', late: '#BA7517', past: '#A32D2D' };

export default function AssetLifeCycle({ asset, onChanged }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const lc = lifeCycle(asset);
  const money = v => (v != null && v !== '' ? `$${Number(v).toLocaleString()}` : '—');

  function start() {
    setF({
      purchase_date: asset.purchase_date || '', purchase_cost: asset.purchase_cost ?? '',
      lifespan_years: asset.lifespan_years ?? '', replacement_date: asset.replacement_date || '',
      replacement_cost: asset.replacement_cost ?? '', value: asset.value ?? '',
    });
    setError(''); setEdit(true);
  }
  async function save() {
    setSaving(true); setError('');
    const patch = {
      purchase_date: f.purchase_date || null,
      purchase_cost: f.purchase_cost !== '' ? parseFloat(f.purchase_cost) : null,
      lifespan_years: f.lifespan_years !== '' ? parseInt(f.lifespan_years, 10) : null,
      replacement_date: f.replacement_date || null,
      replacement_cost: f.replacement_cost !== '' ? parseFloat(f.replacement_cost) : null,
      value: f.value !== '' ? parseFloat(f.value) : null,
    };
    const { error: err } = await supabase.from('assets').update(patch).eq('id', asset.id);
    setSaving(false);
    if (err) { setError('Could not save. Please check the numbers and try again.'); return; }
    setEdit(false); if (onChanged) onChanged();
  }
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));
  const Row = ({ label, value }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderTop: '1px solid var(--border, #eee)', fontSize: 14 }}>
      <span style={{ color: 'var(--text2)' }}>{label}</span><strong>{value}</strong>
    </div>
  );

  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600 }}>Life cycle</div>
        {!edit && <button className="btn-secondary" onClick={start} style={{ padding: '8px 15px', fontSize: 14 }}>Edit</button>}
      </div>

      {!edit ? (
        <>
          {lc.usedPct != null && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 4 }}>
                <strong>{STAGE_LABEL[lc.stage]}</strong><span>{Math.min(lc.usedPct, 100)}% of expected life used</span>
              </div>
              <div style={{ height: 10, background: '#eee', borderRadius: 6, overflow: 'hidden' }}>
                <div style={{ width: `${Math.min(lc.usedPct, 100)}%`, height: '100%', background: BAR[lc.stage] }} />
              </div>
            </div>
          )}
          <Row label="Purchased" value={asset.purchase_date ? formatDay(asset.purchase_date) : '—'} />
          <Row label="Age" value={lc.ageYears != null ? `${lc.ageYears} years` : '—'} />
          <Row label="Expected life" value={asset.lifespan_years ? `${asset.lifespan_years} years` : '—'} />
          <Row label="Replace by" value={lc.replaceOn ? `${formatDay(lc.replaceOn)}${lc.remainingYears != null ? ` (${lc.remainingYears >= 0 ? `${lc.remainingYears} years left` : 'overdue'})` : ''}` : '—'} />
          <Row label="Purchase cost" value={money(asset.purchase_cost)} />
          <Row label="Estimated replacement cost" value={money(asset.replacement_cost)} />
          <Row label="Estimated value now" value={money(asset.value)} />
          {lc.usedPct == null && <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 8 }}>Add the purchase date and expected life to see how much life is left.</div>}
        </>
      ) : (
        <div>
          {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 8 }}>{error}</div>}
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Purchase date</label><input type="date" className="form-input" value={f.purchase_date} onChange={e => set('purchase_date', e.target.value)} /></div>
            <div className="form-group"><label className="form-label">Purchase cost ($)</label><input type="number" className="form-input" value={f.purchase_cost} onChange={e => set('purchase_cost', e.target.value)} /></div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Expected life (years)</label><input type="number" min="1" className="form-input" value={f.lifespan_years} onChange={e => set('lifespan_years', e.target.value)} /></div>
            <div className="form-group"><label className="form-label">Replace by (leave blank to work it out)</label><input type="date" className="form-input" value={f.replacement_date} onChange={e => set('replacement_date', e.target.value)} /></div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label">Estimated replacement cost ($)</label><input type="number" className="form-input" value={f.replacement_cost} onChange={e => set('replacement_cost', e.target.value)} /></div>
            <div className="form-group"><label className="form-label">Estimated value now ($)</label><input type="number" className="form-input" value={f.value} onChange={e => set('value', e.target.value)} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn-secondary" onClick={() => setEdit(false)} disabled={saving}>Cancel</button>
            <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
