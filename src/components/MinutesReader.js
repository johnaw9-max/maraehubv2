import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { groupByKind, saveSuggestion } from '../lib/minutesReader';
import useProfiles from '../lib/useProfiles';
import { needsOwnerOrDate, withEdits } from '../lib/secretaryGaps';

// Reads the approved minutes of one hui and lists what a trustee may want to add.
// The AI only suggests: each item shows the line it came from, and nothing is saved
// until a trustee ticks it and presses Save.

const KIND_ICONS = { task: '✅', risk: '⚠️', asset: '🔧', grant: '💰', decision: '📜' };
const KIND_PLURAL = { task: 'Jobs', risk: 'Risks', asset: 'Assets', grant: 'Grants', decision: 'Decisions' };
const KIND_DEST = { task: 'Task Board', risk: 'Risk Register', asset: 'Assets', grant: 'Grants', decision: 'this hui\'s Resolutions' };

function describe(s) {
  if (s.kind === 'task') {
    return `${s.description}${s.assigned_to ? ' — ' + s.assigned_to : ' — no owner stated'}${s.due_date ? ' (due ' + s.due_date + ')' : ''}`;
  }
  if (s.kind === 'risk') return s.description;
  if (s.kind === 'asset') return `${s.name}${s.notes ? ': ' + s.notes : ''}`;
  if (s.kind === 'grant') return `${s.name === s.funder ? s.funder : s.name + ' (' + s.funder + ')'}${s.amount != null ? ', $' + Number(s.amount).toLocaleString('en-NZ') : ''}${s.deadline ? ', deadline ' + s.deadline : ''}`;
  return s.description;
}

// The meeting screen reloads after a save, which rebuilds this panel. This keeps each meeting's
// suggestions and what has been saved, so the panel comes back as it was and the minutes are
// not sent to the AI a second time.
const kept = new Map(); // meeting id -> { suggestions, done }

export default function MinutesReader({ meeting, minutes, maraeName, requestConsent, canSave, onSaved, autoRun }) {
  const memory = kept.get(meeting.id);
  const [open, setOpen] = useState(!!memory);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState(memory ? memory.suggestions : null); // null = not run yet
  const [ticked, setTicked] = useState({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(memory ? memory.done : {});     // _id -> true once saved
  const [failed, setFailed] = useState({}); // _id -> message
  const profiles = useProfiles();
  const [edits, setEdits] = useState({}); // _id -> { assigned_to, due_date } chosen by the trustee
  const setEdit = (id, patch) => setEdits(e => ({ ...e, [id]: { ...(e[id] || {}), ...patch } }));

  async function run() {
    const consented = await requestConsent();
    if (!consented) return;
    setLoading(true); setError(''); setSuggestions(null); setTicked({}); setDone({}); setFailed({});
    const { data, error: err } = await supabase.functions.invoke('extract-from-minutes', {
      body: { maraeName, minutes, meetingDate: meeting.meeting_date || null },
    });
    setLoading(false);
    if (err) {
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setError(data.error); return; }
    setSuggestions(data.suggestions || []);
  }

  // Dropped-in minutes: read them as soon as the meeting is open, so the suggestions are waiting.
  useEffect(() => {
    if (suggestions) kept.set(meeting.id, { suggestions, done }); else kept.delete(meeting.id);
  }, [suggestions, done, meeting.id]);

  const startedRef = useRef(!!memory);
  useEffect(() => {
    if (autoRun && minutes && minutes.trim() && !startedRef.current) {
      startedRef.current = true;
      setOpen(true);
      run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, minutes]);

  const groups = suggestions ? groupByKind(suggestions) : [];
  const tickedItems = suggestions
    ? suggestions.map((s, i) => withEdits({ ...s, _id: i }, edits[i], profiles)).filter(s => ticked[s._id] && !done[s._id])
    : [];

  async function saveTicked() {
    setSaving(true);
    const nextDone = { ...done };
    const nextFailed = {};
    for (const item of tickedItems) {
      const r = await saveSuggestion(item, meeting);
      if (r.ok) nextDone[item._id] = true; else nextFailed[item._id] = r.message;
    }
    // Keep the saved marks now: the meeting screen reloads straight after this and rebuilds the panel.
    if (suggestions) kept.set(meeting.id, { suggestions, done: nextDone });
    setDone(nextDone); setFailed(nextFailed); setSaving(false);
    setTicked(t => { const n = { ...t }; Object.keys(nextDone).forEach(k => { delete n[k]; }); return n; });
    if (onSaved) onSaved();
  }

  return (
    <div className="panel" style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600 }}>🔎 Find risks, jobs and more in these minutes</div>
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
            The AI suggests. You tick what to keep. Nothing is saved until you press Save.
          </div>
        </div>
        <button className="btn-secondary" style={{ fontSize: 12, flexShrink: 0 }} onClick={() => setOpen(o => !o)}>
          {open ? 'Hide' : 'Open'}
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          {!suggestions && (
            <>
              <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 0 }}>
                This sends the minutes text of this hui to Anthropic's Claude service to find suggestions. It only runs when you press the button.
              </p>
              <button className="btn-primary" style={{ fontSize: 13 }} onClick={run} disabled={loading || !minutes}>
                {loading ? '⏳ Reading the minutes…' : '🔎 Read these minutes'}
              </button>
            </>
          )}
          {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}

          {suggestions && suggestions.length === 0 && (
            <div style={{ fontSize: 13, color: 'var(--text2)' }}>
              Nothing to suggest from these minutes. That can mean they are short or already fully recorded.
              <div style={{ marginTop: 8 }}><button className="btn-secondary" style={{ fontSize: 12 }} onClick={() => setSuggestions(null)}>Read again</button></div>
            </div>
          )}

          {suggestions && suggestions.length > 0 && (
            <>
              {!canSave && (
                <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
                  You can read the suggestions. Only an administrator or the Secretary can save them.
                </div>
              )}
              {groups.map(g => (
                <div key={g.kind} style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                    {KIND_ICONS[g.kind]} {KIND_PLURAL[g.kind]} <span style={{ fontWeight: 400, color: 'var(--text3)' }}>→ {KIND_DEST[g.kind]}</span>
                  </div>
                  {g.items.map(s => (
                    <label key={s._id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 12px', background: done[s._id] ? '#e8f4ef' : 'var(--surface2)', borderRadius: 8, marginBottom: 6, cursor: canSave && !done[s._id] ? 'pointer' : 'default' }}>
                      <input
                        type="checkbox"
                        checked={!!ticked[s._id] || !!done[s._id]}
                        disabled={!canSave || !!done[s._id] || saving}
                        onChange={e => setTicked(t => ({ ...t, [s._id]: e.target.checked }))}
                        style={{ marginTop: 3 }}
                      />
                      <span style={{ flex: 1 }}>
                        <span style={{ fontSize: 13, display: 'block' }}>{describe(withEdits(s, edits[s._id], profiles))}</span>
                        {s.kind === 'task' && !done[s._id] && canSave && (
                          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0 2px' }} onClick={e => e.preventDefault()}>
                            <select
                              className="form-input"
                              style={{ fontSize: 12, padding: '4px 6px', width: 'auto' }}
                              value={withEdits(s, edits[s._id], profiles).assigned_to || ''}
                              onChange={e => setEdit(s._id, { assigned_to: e.target.value })}
                              aria-label="Who is it for?"
                            >
                              <option value="">Who?</option>
                              {profiles.map(p => <option key={p.full_name} value={p.full_name}>{p.full_name}</option>)}
                            </select>
                            <input
                              type="date"
                              className="form-input"
                              style={{ fontSize: 12, padding: '4px 6px', width: 'auto' }}
                              value={withEdits(s, edits[s._id], profiles).due_date || ''}
                              onChange={e => setEdit(s._id, { due_date: e.target.value })}
                              aria-label="By when?"
                            />
                            {needsOwnerOrDate(withEdits(s, edits[s._id], profiles)) && (
                              <span style={{ fontSize: 12, color: 'var(--warning, #a65a00)' }}>Needs {needsOwnerOrDate(withEdits(s, edits[s._id], profiles))}</span>
                            )}
                          </span>
                        )}
                        {s.kind === 'risk' && (
                          <span style={{ fontSize: 12, color: 'var(--text3)', display: 'block' }}>
                            {s.category} · likelihood {s.likelihood}, consequence {s.consequence} (the AI's estimate, check it){s.controls ? ' · Controls: ' + s.controls : ''}
                          </span>
                        )}
                        <span style={{ fontSize: 12, color: 'var(--text3)', display: 'block', fontStyle: 'italic' }}>From the minutes: “{s.quote}”</span>
                        {s.removed && s.removed.length > 0 && (
                          <span style={{ fontSize: 12, color: 'var(--warning, #a65a00)', display: 'block' }}>Left blank because the {s.removed.join(' and ')} was not clearly written in the minutes. Please add it if you need it.</span>
                        )}
                        {done[s._id] && <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 600 }}>Saved to {KIND_DEST[s.kind]}</span>}
                        {failed[s._id] && <span style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>Could not save: {failed[s._id]}</span>}
                      </span>
                    </label>
                  ))}
                </div>
              ))}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <button className="btn-primary" style={{ fontSize: 13 }} onClick={saveTicked} disabled={!canSave || saving || tickedItems.length === 0}>
                  {saving ? 'Saving…' : `Save ${tickedItems.length} ticked`}
                </button>
                <button className="btn-secondary" style={{ fontSize: 12 }} onClick={() => { const all = {}; suggestions.forEach((s, i) => { if (!done[i]) all[i] = true; }); setTicked(all); }} disabled={!canSave || saving}>
                  Tick all
                </button>
                <button className="btn-secondary" style={{ fontSize: 12 }} onClick={() => { setSuggestions(null); setTicked({}); setDone({}); setFailed({}); setEdits({}); }} disabled={saving}>
                  Start again
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
