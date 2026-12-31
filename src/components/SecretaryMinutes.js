import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { logAudit } from '../lib/audit';
import { ensureTask } from '../lib/taskSync';
import { actionTitle, fullActionNote } from '../lib/actionTitle';
import { draftToRows, resolutionPayload, actionPayload, newMeetingPayload, findHuiDate } from '../lib/secretaryMinutes';

// Secretary job: rough hui notes -> draft minutes. Uses the existing draft-minutes function.
// The AI only drafts. Nothing is saved until the trustee ticks and presses the button.
// asIs: the pasted text already IS the minutes. They are saved word for word; the AI only picks out the resolutions.
// Actions are left to the Tasks job so nothing is added twice.
export default function SecretaryMinutes({ maraeName, entityId, notes, requestConsent, onBack, onDone, asIs = false }) {
  const [meetings, setMeetings] = useState(null);
  const [pick, setPick] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newTitle, setNewTitle] = useState('Trustee Meeting');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null); // { minutes, resolutions, actions, meeting }
  const [minutesText, setMinutesText] = useState('');
  const [saveMinutes, setSaveMinutes] = useState(true);

  useEffect(() => {
    supabase.from('meetings').select('id, title, meeting_date, minutes').order('meeting_date', { ascending: false }).limit(40)
      .then(({ data }) => {
        const list = data || [];
        setMeetings(list);
        if (asIs) {
          const d = findHuiDate(notes);
          if (d) {
            const hit = list.find((m) => String(m.meeting_date || '').slice(0, 10) === d);
            if (hit) setPick(hit.id); else { setPick('new'); setNewDate(d); }
          }
        }
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = (meetings || []).find((m) => m.id === pick) || null;
  const ready = pick === 'new' ? !!newDate : !!chosen;

  async function makeDraft() {
    if (!ready || loading) return;
    if (!(await requestConsent())) return;
    setLoading(true); setError('');
    const { data, error: err } = await supabase.functions.invoke('draft-minutes', { body: { maraeName, roughNotes: notes } });
    if (err) {
      setLoading(false);
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setLoading(false); setError(data.error); return; }
    let haveRes = []; let haveAct = [];
    if (chosen) {
      const [r, a] = await Promise.all([
        supabase.from('resolutions').select('description').eq('meeting_id', chosen.id),
        supabase.from('meeting_actions').select('description').eq('meeting_id', chosen.id),
      ]);
      haveRes = r.data || []; haveAct = a.data || [];
    }
    setLoading(false);
    const rows = draftToRows(data?.draft, haveRes, haveAct);
    if (asIs) rows.actions = [];
    setMinutesText(asIs ? notes : (data?.draft?.minutes || ''));
    setSaveMinutes(!(chosen && String(chosen.minutes || '').trim()));
    setDraft({ ...rows, meeting: chosen });
  }

  const setRow = (kind, id, tick) => setDraft((d) => ({ ...d, [kind]: d[kind].map((r) => (r.id === id ? { ...r, tick } : r)) }));
  const resCount = draft ? draft.resolutions.filter((r) => r.tick).length : 0;
  const actCount = draft ? draft.actions.filter((r) => r.tick).length : 0;
  const total = (saveMinutes && minutesText.trim() ? 1 : 0) + resCount + actCount;

  async function save() {
    if (!total) return;
    setSaving(true); setError('');
    let meeting = draft.meeting;
    if (!meeting) {
      const { data, error: err } = await supabase.from('meetings').insert(newMeetingPayload({ title: newTitle, date: newDate })).select();
      if (err || !data?.[0]) { setSaving(false); setError(err?.message || 'Could not make the hui.'); return; }
      meeting = data[0];
    }
    if (saveMinutes && minutesText.trim()) {
      const { error: err } = await supabase.from('meetings').update({ minutes: minutesText }).eq('id', meeting.id);
      if (err) { setSaving(false); setError(err.message || 'Could not save the minutes.'); return; }
    }
    const resRows = draft.resolutions.filter((r) => r.tick).map((r) => resolutionPayload(meeting.id, r));
    if (resRows.length) {
      const { error: err } = await supabase.from('resolutions').insert(resRows);
      if (err) { setSaving(false); setError(err.message || 'Could not save the resolutions.'); return; }
    }
    for (const a of draft.actions.filter((r) => r.tick)) {
      const payload = actionPayload(meeting.id, a);
      const { data, error: err } = await supabase.from('meeting_actions').insert(payload).select();
      if (err || !data?.[0]) { setSaving(false); setError(err?.message || 'Could not save an action.'); return; }
      // Same job on the Tasks screen as when an action is added on the Minutes screen. No email is sent.
      await ensureTask({
        keepOwnerBlank: true,
        title: actionTitle(payload.description),
        description: `Meeting action assigned. Hui: ${meeting.title}${meeting.meeting_date ? ' (' + meeting.meeting_date + ')' : ''}. Due: ${payload.due_date || 'no due date'}.${fullActionNote(payload.description)} [source_id:${data[0].id}]`,
        assigned_to: payload.assigned_to, due_date: payload.due_date, priority: 'Medium',
      });
    }
    logAudit({
      entityId, action: 'create', resourceType: 'meeting',
      resourceName: `Minutes drafted from notes by the Secretary: ${meeting.title}`,
      metadata: { source: 'secretary', job: 'minutes_notes', minutes: !!(saveMinutes && minutesText.trim()), resolutions: resRows.length, actions: actCount },
    });
    setSaving(false);
    onDone({ text: `Saved to Minutes for ${meeting.title}: ${saveMinutes && minutesText.trim() ? 'the minutes, ' : ''}${resRows.length} resolution${resRows.length === 1 ? '' : 's'}, ${actCount} action${actCount === 1 ? '' : 's'}.` });
  }

  if (!draft) {
    return (
      <div data-testid="secretary-minutes-pick">
        <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
          <strong>{asIs ? 'Save these as the minutes.' : 'Draft minutes from your notes.'}</strong> Which hui {asIs ? 'are these minutes from?' : 'are these notes from?'}
        </div>
        {meetings === null ? <div style={{ fontSize: 13 }}>Loading…</div> : (
          <>
            <select className="form-input" aria-label="Which hui" value={pick} onChange={(e) => setPick(e.target.value)} data-testid="secretary-minutes-hui">
              <option value="">Choose a hui</option>
              {meetings.map((m) => <option key={m.id} value={m.id}>{m.title}{m.meeting_date ? ` · ${String(m.meeting_date).slice(0, 10)}` : ''}</option>)}
              <option value="new">A new hui</option>
            </select>
            {pick === 'new' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <input className="form-input" style={{ flex: '1 1 200px' }} aria-label="Hui name" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
                <input className="form-input" style={{ width: 'auto' }} type="date" aria-label="Hui date" value={newDate} onChange={(e) => setNewDate(e.target.value)} data-testid="secretary-minutes-date" />
              </div>
            )}
          </>
        )}
        {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
        <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
          <button className="btn-primary" style={{ fontSize: 13 }} onClick={makeDraft} disabled={!ready || loading} data-testid="secretary-minutes-draft">{loading ? '⏳ Reading…' : (asIs ? 'Next' : 'Draft the minutes')}</button>
          <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onBack}>Back</button>
        </div>
      </div>
    );
  }

  const hasOld = draft.meeting && String(draft.meeting.minutes || '').trim();
  return (
    <div data-testid="secretary-minutes-review">
      <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
        <strong>{asIs ? 'The minutes are saved word for word. The AI only picked out the resolutions: check each one.' : 'Draft by AI. Check each one. Edit the minutes if you need to.'}</strong> Nothing is saved until you press the button.
      </div>
      <label style={{ display: 'flex', gap: 8, fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
        <input type="checkbox" checked={saveMinutes} onChange={(e) => setSaveMinutes(e.target.checked)} data-testid="secretary-minutes-tick" />
        Save the minutes
      </label>
      {hasOld && <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 6 }}>This hui already has minutes. Tick to replace them.</div>}
      <textarea className="form-input" rows={10} value={minutesText} onChange={(e) => setMinutesText(e.target.value)} aria-label="Draft minutes" />
      {draft.resolutions.length > 0 && <div style={{ fontSize: 13, fontWeight: 600, margin: '12px 0 6px' }}>Resolutions</div>}
      {draft.resolutions.map((r) => (
        <label key={r.id} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '4px 0' }}>
          <input type="checkbox" checked={r.tick} onChange={(e) => setRow('resolutions', r.id, e.target.checked)} data-testid="secretary-minutes-res" />
          <span>{r.description}{r.there && <em style={{ color: 'var(--text2)' }}> (already on this hui)</em>}</span>
        </label>
      ))}
      {draft.actions.length > 0 && <div style={{ fontSize: 13, fontWeight: 600, margin: '12px 0 6px' }}>Actions</div>}
      {draft.actions.map((a) => (
        <label key={a.id} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '4px 0' }}>
          <input type="checkbox" checked={a.tick} onChange={(e) => setRow('actions', a.id, e.target.checked)} data-testid="secretary-minutes-act" />
          <span>{a.description}{a.assigned_to ? ` · ${a.assigned_to}` : ''}{a.due_date ? ` · by ${a.due_date}` : ''}{a.there && <em style={{ color: 'var(--text2)' }}> (already on this hui)</em>}</span>
        </label>
      ))}
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
      <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
        <button className="btn-primary" style={{ fontSize: 13 }} onClick={save} disabled={!total || saving} data-testid="secretary-minutes-save">{saving ? 'Saving…' : `Save to Minutes (${total})`}</button>
        <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onBack}>Start again</button>
      </div>
    </div>
  );
}
