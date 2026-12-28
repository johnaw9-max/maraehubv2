import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useAiDrafting } from '../lib/useAiDrafting';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { logAudit } from '../lib/audit';
import { MEETING_TYPES, DEFAULT_TYPE, todayNZ, draftRows, rowsToSave, pastedLines } from '../lib/secretaryDates';

// The Secretary is switched on per app with REACT_APP_AI_SECRETARY=on (the test app first).
// Its dates go on the Calendar as events, so the app's Calendar events switch must be on too.
export const AI_SECRETARY_ON = process.env.REACT_APP_AI_SECRETARY === 'on' && process.env.REACT_APP_CALENDAR_EVENTS === 'on';

const fmt = (ds) => {
  const [y, m, d] = ds.split('-').map(Number);
  if (!y || !m || !d) return ds;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// What the Secretary can do today. The screen reads this list, so a new job added here shows up
// in the "It can" line and in the "could not tell" message without any other change.
export const SECRETARY_JOBS = ['add a list of meeting dates to the Calendar'];

// One place for the secretary's work. Paste what you have; the Secretary works out the job, shows a
// draft, and a trustee ticks what is right. Nothing is saved until the trustee presses Add.
// Job 1: a list of meeting dates. More jobs are added one at a time, each tested first.
export default function SecretaryScreen() {
  // The marae's settings are read first, so the AI consent step starts with the right answer
  // (the consent hook only looks at its starting value).
  const [settings, setSettings] = useState(null);
  useEffect(() => {
    supabase.from('marae_settings').select('id, marae_name, ai_drafting_enabled').single()
      .then(({ data }) => setSettings({
        maraeName: data?.marae_name || 'Our Marae',
        entityId: data?.id || null,
        aiEnabled: !!data?.ai_drafting_enabled,
      }));
  }, []);
  if (!settings) return null;
  return <Secretary {...settings} />;
}

function Secretary({ maraeName, entityId, aiEnabled }) {
  const { ConsentModal, requestConsent } = useAiDrafting(entityId, aiEnabled);

  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState(null);       // null = nothing read yet
  const [existing, setExisting] = useState([]);
  const [skipped, setSkipped] = useState(0);
  const [unknown, setUnknown] = useState(false);
  const [defaultType, setDefaultType] = useState(DEFAULT_TYPE);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(null);     // number added, once saved

  function startAgain() {
    setText(''); setRows(null); setSkipped(0); setUnknown(false); setError(''); setAdded(null);
  }

  async function read() {
    if (!text.trim()) { setError('Paste something first.'); return; }
    const consented = await requestConsent();
    if (!consented) return;
    setLoading(true); setError(''); setUnknown(false); setAdded(null);
    const { data, error: err } = await supabase.functions.invoke('secretary-read', { body: { maraeName, text } });
    if (err) {
      setLoading(false);
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setLoading(false); setError(data.error); return; }
    if (data?.job !== 'dates') { setLoading(false); setUnknown(true); setRows(null); return; }
    // What is already on the Calendar: meetings and events, so nothing shows twice.
    const [{ data: meetings }, { data: events }] = await Promise.all([
      supabase.from('meetings').select('title, meeting_date'),
      supabase.from('calendar_events').select('title, event_date'),
    ]);
    const already = [
      ...(meetings || []).map((m) => ({ title: m.title, date: m.meeting_date })),
      ...(events || []).map((e) => ({ title: e.title, date: e.event_date })),
    ];
    setLoading(false);
    setExisting(already);
    setSkipped(data.skipped || 0);
    setRows(draftRows(data.items || [], already, todayNZ()));
  }

  const setRow = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const toSave = rows ? rowsToSave(rows, defaultType, existing) : [];

  async function add() {
    if (!toSave.length) return;
    setSaving(true); setError('');
    const { error: err } = await supabase.from('calendar_events').insert(toSave);
    if (err) { setSaving(false); setError(err.message || 'Could not add the dates.'); return; }
    logAudit({
      entityId, action: 'create', resourceType: 'calendar_event',
      resourceName: `${toSave.length} dates added to the Calendar by the Secretary`,
      metadata: { source: 'secretary', dates: toSave.map((m) => m.event_date) },
    });
    setSaving(false); setAdded(toSave.length); setRows(null);
  }

  return (
    <div>
      <ConsentModal />
      <div className="panel" style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Secretary</div>

        {added !== null ? (
          <>
            <div className="alert alert-success" data-testid="secretary-done">
              Added {added} date{added === 1 ? '' : 's'} to the Calendar.
            </div>
            <button className="btn-primary" style={{ fontSize: 13, marginTop: 12 }} onClick={startAgain}>Paste more</button>
          </>
        ) : rows === null ? (
          <>
            <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 0 }}>
              Paste the original document or list. The Secretary only uses what is written there, so nothing is made up. Nothing is saved until you tick it and press Add.
            </p>
            <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 10 }} data-testid="secretary-can">
              <div><strong>It can:</strong> {SECRETARY_JOBS.join(', ')}.</div>
              <div><strong>It can't yet:</strong> read anything else. More jobs are coming.</div>
              <div><strong>It never:</strong> changes or deletes what you already have, or sends anything. It only adds what you tick.</div>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 0 }}>
              What you paste is sent to Anthropic's Claude service when you press Read it. Do not paste private whānau or money details.
            </p>
            <textarea className="form-input" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste here" data-testid="secretary-text" />
            {unknown && (
              <div className="alert alert-error" style={{ marginTop: 10 }} data-testid="secretary-unknown">
                I could not tell what this is. For now, the Secretary can {SECRETARY_JOBS.join(', ')}.
              </div>
            )}
            {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
            <div style={{ marginTop: 12 }}>
              <button className="btn-primary" style={{ fontSize: 13 }} onClick={read} disabled={loading} data-testid="secretary-read">
                {loading ? '⏳ Reading…' : 'Read it'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
              <strong>Draft by AI. Check each one.</strong>{' '}
              {rows.length === 0 ? 'I found no dates.' : `I found ${rows.length} meeting date${rows.length === 1 ? '' : 's'}.`}
              {skipped > 0 && ` ${skipped} could not be read. Add those by hand.`}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start' }}>
              {/* Left: what the trustee pasted, line by line, so it can be checked against the draft. */}
              <div data-testid="secretary-original">
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>What you pasted</div>
                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px', maxHeight: 460, overflowY: 'auto' }}>
                  {pastedLines(text, rows).map((l) => (
                    <div key={l.id} data-testid="secretary-line" data-picked={l.picked ? 'yes' : 'no'} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13, color: l.picked ? 'inherit' : 'var(--text3)' }}>
                      <span aria-hidden="true" style={{ width: 16 }}>{l.picked ? '✓' : '·'}</span>
                      <span style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{l.line}</span>
                      {!l.picked && <span style={{ fontSize: 11 }}>No date picked up</span>}
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: the draft. Tick what is right. */}
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Draft by AI</div>
                {rows.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, fontSize: 13 }}>
                    <label htmlFor="secretary-type">Add as</label>
                    <select id="secretary-type" className="form-input" style={{ width: 'auto' }} value={defaultType} onChange={(e) => setDefaultType(e.target.value)}>
                      {MEETING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  {rows.map((r) => (
                    <div key={r.id} data-testid="secretary-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0', borderTop: '1px solid var(--border)', opacity: r.exists ? 0.6 : 1 }}>
                      <input type="checkbox" checked={r.tick} onChange={(e) => setRow(r.id, { tick: e.target.checked })} aria-label={`Add ${r.date}`} style={{ marginTop: 10 }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input type="date" className="form-input" style={{ width: 'auto' }} value={r.date} onChange={(e) => setRow(r.id, { date: e.target.value })} aria-label="Date" />
                          <input className="form-input" style={{ flex: 1, minWidth: 140 }} value={r.title} onChange={(e) => setRow(r.id, { title: e.target.value })} placeholder={r.itemType || defaultType} aria-label="Name" />
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
                          {r.quote && <span data-testid="secretary-quote">You wrote: “{r.quote}” · </span>}
                          {fmt(r.date)}
                          {r.exists && ' · Already added'}
                          {r.past && !r.exists && ' · This date has passed'}
                          {r.note && ` · ${r.note}`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              {rows.length > 0 && (
                <button className="btn-primary" style={{ fontSize: 13 }} onClick={add} disabled={saving || toSave.length === 0} data-testid="secretary-add">
                  {saving ? 'Adding…' : `Add ${toSave.length} to the Calendar`}
                </button>
              )}
              <button className="btn-secondary" style={{ fontSize: 13 }} onClick={startAgain} disabled={saving}>Start again</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
