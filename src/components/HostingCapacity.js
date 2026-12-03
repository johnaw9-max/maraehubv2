import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import FormError from './FormError';
import {
  CAPACITY_FIELDS, parseCount, waterDays, capacityStatus,
} from '../lib/hostingCapacity';

function todayNZ() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
}

function fmtDate(d) {
  if (!d) return '';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

function toForm(row) {
  const f = { capacity_notes: row?.capacity_notes || '' };
  CAPACITY_FIELDS.forEach(c => { f[c.key] = row?.[c.key] != null ? String(row[c.key]) : ''; });
  return f;
}

// "Can we host?" Five numbers and a note. Everything is optional, entered by
// trustees, and never turned into a legal or safety claim.
export default function HostingCapacity({ settingsId, row, available, onSaved }) {
  const [form, setForm] = useState(toForm(row));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [calcPeople, setCalcPeople] = useState('');
  const [calcPerDay, setCalcPerDay] = useState('');

  useEffect(() => { setForm(toForm(row)); }, [row]);

  const status = capacityStatus(row, todayNZ());

  if (!available) {
    return (
      <div className="panel" style={{ padding: '14px 16px', fontSize: 14, color: 'var(--text3)' }}>
        This section is not switched on for your marae yet. It will appear after MaraeHub finishes updating your database.
      </div>
    );
  }

  async function handleSave() {
    setError(''); setSavedMsg('');
    const payload = {};
    for (const c of CAPACITY_FIELDS) {
      const n = parseCount(form[c.key]);
      if (Number.isNaN(n)) {
        setError(`"${c.label}" needs a whole number from 0 to 100,000, or leave it empty if you do not know.`);
        return;
      }
      payload[c.key] = n;
    }
    payload.capacity_notes = form.capacity_notes.trim() || null;
    payload.capacity_confirmed_on = todayNZ();
    if (!settingsId) { setError('Your marae settings could not be found. Please refresh and try again.'); return; }
    setSaving(true);
    const { error: err } = await supabase.from('marae_settings').update(payload).eq('id', settingsId);
    setSaving(false);
    if (err) { setError(err.message); return; }
    logAudit({
      entityId: null,
      action: 'update',
      resourceType: 'hosting_capacity',
      resourceId: settingsId,
      metadata: { recorded: CAPACITY_FIELDS.filter(c => payload[c.key] != null).length },
    });
    onSaved(payload);
    setSavedMsg('Saved. These numbers are now marked as confirmed today.');
  }

  const days = waterDays(row?.capacity_water_litres, calcPeople, calcPerDay);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 14, color: 'var(--text3)', maxWidth: 640 }}>
        If Civil Defence asks whether your marae can host, these are the numbers they will want. Enter what is true today, and leave a box empty if you do not know. These are your marae's own figures, not a safety check or a legal requirement.
      </div>

      {status.recorded === 0 ? (
        <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', fontSize: 14 }}>
          Nothing recorded yet.
        </div>
      ) : (
        <div style={{
          background: status.stale ? '#fff4e0' : 'var(--surface2)',
          border: `1px solid ${status.stale ? '#f0c987' : 'var(--border)'}`,
          borderRadius: 8, padding: '12px 14px', fontSize: 14,
        }}>
          {status.confirmedOn
            ? <>Last confirmed {fmtDate(status.confirmedOn)}.{status.stale && ' It is over a year old, so please check the numbers and save again.'}</>
            : 'These numbers have no confirmed date. Please check them and save again.'}
        </div>
      )}

      <div className="panel" style={{ padding: '16px 18px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          {CAPACITY_FIELDS.map(c => (
            <div className="form-group" key={c.key} style={{ margin: 0 }}>
              <label className="form-label" htmlFor={c.key}>{c.label} ({c.unit})</label>
              <input
                id={c.key}
                className="form-input"
                inputMode="numeric"
                value={form[c.key]}
                onChange={e => setForm(f => ({ ...f, [c.key]: e.target.value }))}
                placeholder="Not recorded"
              />
              {c.help && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>{c.help}</div>}
            </div>
          ))}
        </div>
        <div className="form-group" style={{ marginTop: 14 }}>
          <label className="form-label" htmlFor="capacity_notes">Notes</label>
          <textarea
            id="capacity_notes"
            className="form-input"
            rows={3}
            value={form.capacity_notes}
            onChange={e => setForm(f => ({ ...f, capacity_notes: e.target.value }))}
            placeholder="For example: the sleeping figure is for the wharenui only. Do not put passwords or key codes here."
          />
        </div>
        <FormError message={error} />
        {savedMsg && <div style={{ fontSize: 13, color: 'var(--brand)', marginBottom: 8 }}>{savedMsg}</div>}
        <button className="btn-primary" onClick={handleSave} disabled={saving} style={{ fontSize: 14 }}>
          {saving ? 'Saving…' : 'Save and confirm today'}
        </button>
      </div>

      <div className="panel" style={{ padding: '16px 18px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>How long would the water last?</div>
        <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 10 }}>
          Try your own figures. Nothing here is saved. The Civil Defence readiness page does not give a litres-per-person amount, so MaraeHub does not suggest one. Use the amount your marae decides to plan for.
        </div>
        {row?.capacity_water_litres == null ? (
          <div style={{ fontSize: 14 }}>Record your stored drinking water above and save, then try this.</div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" htmlFor="calc_people">People staying</label>
                <input id="calc_people" className="form-input" inputMode="numeric" value={calcPeople} onChange={e => setCalcPeople(e.target.value)} style={{ width: 140 }} />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" htmlFor="calc_perday">Litres each per day</label>
                <input id="calc_perday" className="form-input" inputMode="decimal" value={calcPerDay} onChange={e => setCalcPerDay(e.target.value)} style={{ width: 140 }} />
              </div>
            </div>
            <div style={{ fontSize: 14, marginTop: 10 }}>
              {days != null
                ? <><strong>{row.capacity_water_litres.toLocaleString('en-NZ')} litres</strong> would last about <strong>{days} days</strong> for {calcPeople} people at {calcPerDay} litres each per day.</>
                : 'Enter both numbers to see an answer.'}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
