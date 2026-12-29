// MaraeHub Committee Minutes & Resolutions
import { openStorageFile } from '../lib/storageLinks';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import { useAiDrafting } from '../lib/useAiDrafting';
import useProfiles from '../lib/useProfiles';
import { matchPersonName } from '../lib/matchPersonName';
import { MAX_NOTES_CHARS, notesTooLong } from '../lib/notesLimit';
import useEntities from '../lib/useEntities';
import { sendNotification, getEmailByName, meetingActionBody } from '../lib/notify';
import { ensureTask, closeLinkedTask } from '../lib/taskSync';
import { actionTitle, fullActionNote } from '../lib/actionTitle';
import { isResolutionOpen } from '../lib/resolutionStatus';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import MinutesReader from './MinutesReader';
import ActionGaps from './ActionGaps';
import DropInMinutes from './DropInMinutes';
import MinutesNote from './MinutesNote';
import HuiAgenda from './HuiAgenda';
import AgmPack from './AgmPack';
import { DropInHelp } from './DropInHelp';
import { usePersistedOpen } from '../lib/usePersistedOpen';
import { headerToForm, foundSummary } from '../lib/minutesHeader';
import { REPEAT_OPTIONS, MAX_REPEATS, clampCount, buildRepeatDates } from '../lib/repeatMeetings';
import { holdUpdates } from '../lib/updateGuard';
import { openOnClick, clickable } from '../lib/rowClick';

const MEETING_TYPES = ['Trustee Meeting', 'AGM', 'Special Meeting', 'Committee Meeting', 'Working Group Meeting'];

const RESOLUTION_STATUSES = ['Open', 'In Progress', 'Completed', 'Cancelled', 'Active', 'Implemented', 'Superseded'];
const DECISION_REGISTER_STATUSES = ['Active', 'Implemented', 'Superseded'];
const ACTION_STATUSES = ['Open', 'In Progress', 'Completed'];
const INTEREST_REGISTER_STATUSES = ['Active', 'Resolved'];

const MEETING_TYPE_COLORS = {
  'Trustee Meeting':      { bg: '#e8f4ef', color: '#1a4a3a' },
  'AGM':                  { bg: '#f0ecf8', color: '#6b42a8' },
  'Special Meeting':      { bg: '#fdf0dc', color: '#7a4f00' },
  'Committee Meeting':    { bg: '#e8eef8', color: '#1a4a8a' },
  'Working Group Meeting':{ bg: '#faeae7', color: '#a63020' },
};

const RESOLUTION_STATUS_COLORS = {
  'Open':        { bg: '#fdf0dc', color: '#7a4f00' },
  'In Progress': { bg: '#e8eef8', color: '#1a4a8a' },
  'Completed':   { bg: '#e8f4ef', color: '#1a4a3a' },
  'Cancelled':   { bg: '#f5f0e8', color: '#4a4438' },
  'Active':      { bg: '#e8eef8', color: '#1a4a8a' },
  'Implemented': { bg: '#e8f4ef', color: '#1a4a3a' },
  'Superseded':  { bg: '#f5f0e8', color: '#4a4438' },
};

const ACTION_STATUS_COLORS = {
  'Open':       { bg: '#fdf0dc', color: '#7a4f00' },
  'In Progress':{ bg: '#e8eef8', color: '#1a4a8a' },
  'Completed':  { bg: '#e8f4ef', color: '#1a4a3a' },
};

const INTEREST_STATUS_COLORS = {
  'Active':   { bg: '#e8eef8', color: '#1a4a8a' },
  'Resolved': { bg: '#e8f4ef', color: '#1a4a3a' },
};

const EMPTY_MEETING = {
  title: '', meeting_type: 'Trustee Meeting', meeting_date: '',
  chairperson: '', secretary: '', attendees: '', apologies: '',
  minutes: '', created_by: '', entity_id: '',
  repeat: 'none', repeat_count: 4,
};

const EMPTY_RESOLUTION = {
  resolution_number: '', description: '', date_passed: '',
  status: 'Open', notes: '',
  linked_document_id: '',
};

const EMPTY_ACTION = {
  description: '', assigned_to: '', due_date: '', status: 'Open',
};

const EMPTY_INTEREST = {
  trustee_name: '', nature_of_interest: '', related_matter: '', date_declared: '', status: 'Active', entity_id: '',
};

function fmt(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysUntil(d) {
  if (!d) return null;
  // `d` is a date-only string (e.g. "2026-10-10"), which Date parses as UTC
  // midnight. Diffing that directly against `new Date()` (the current
  // instant) mixes a UTC calendar boundary with NZ wall-clock time, so a
  // date can read a day short/long depending on time of day and NZDT/NZST.
  // Anchor "today" to the NZ calendar date instead, so both sides of the
  // subtraction are UTC-midnight timestamps of their respective dates.
  const nzToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
  return Math.round((new Date(d) - new Date(nzToday)) / (1000 * 60 * 60 * 24));
}

// Shows `value` via `setter`, auto-clearing after `ms` (or immediately when
// a fresh call passes `null`, e.g. at the start of the next save attempt).
function flashMessage(setter, timerRef, value, ms = 3000) {
  if (timerRef.current) clearTimeout(timerRef.current);
  setter(value);
  if (value) timerRef.current = setTimeout(() => setter(null), ms);
}

function StatusBadge({ status, colors }) {
  const s = colors[status] || { bg: '#f5f5f5', color: '#666' };
  return (
    <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 10px', fontWeight: 600, background: s.bg, color: s.color, whiteSpace: 'nowrap' }}>
      {status}
    </span>
  );
}

function SummaryTile({ icon, iconBg, value, label, valueColor, sub }) {
  return (
    <div className="panel" style={{ textAlign: 'center' }}>
      <div style={{ width: 40, height: 40, borderRadius: 10, background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, margin: '0 auto 10px' }}>{icon}</div>
      <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 28, fontWeight: 600, color: valueColor || 'var(--text1)' }}>{value}</div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

// ─── MEETING FORM ────────────────────────────────────────────────────────────

const REPEAT_ON = process.env.REACT_APP_REPEAT_MEETINGS === 'on';

// Shown at the top of a NEW meeting: what is still open from before (read-only, nothing new is stored).
export function OpenFromLastTime({ actions, resolutions }) {
  const [open, toggle] = usePersistedOpen('open_from_last_time', true);
  if (actions.length === 0 && resolutions.length === 0) return null;
  const fmt = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) : 'no date');
  const MAX = 5;
  const more = n => (n > MAX ? <div style={{ fontSize: 12, color: 'var(--text3)' }}>and {n - MAX} more</div> : null);
  return (
    <div data-testid="open-from-last-time" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          Still open from last time ({actions.length + resolutions.length})
        </div>
        <button type="button" data-testid="open-from-last-time-toggle" aria-expanded={open} aria-label={open ? 'Hide still open list' : 'Show still open list'} onClick={toggle}
          style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', fontSize: 14 }}>{open ? '▲ Hide' : '▼ Show'}</button>
      </div>
      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {actions.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Actions</div>
              {actions.slice(0, MAX).map(a => (
                <div key={a.id} style={{ fontSize: 14 }}>
                  {a.description} <span style={{ color: 'var(--text3)' }}>· {a.assigned_to || 'Nobody yet'} · {fmt(a.due_date)}</span>
                </div>
              ))}
              {more(actions.length)}
            </div>
          )}
          {resolutions.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Decisions</div>
              {resolutions.slice(0, MAX).map(r => (
                <div key={r.id} style={{ fontSize: 14 }}>
                  {r.description} <span style={{ color: 'var(--text3)' }}>· Not done yet</span>
                </div>
              ))}
              {more(resolutions.length)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MeetingForm({ initial, onSave, onCancel, saving, error, note, openActions = [], openResolutions = [] }) {
  const profiles = useProfiles();
  const entities = useEntities();
  const [form, setForm] = useState(() =>
    initial
      ? {
          ...EMPTY_MEETING,
          ...initial,
          chairperson: initial.chairperson || '',
          secretary:   initial.secretary || '',
          attendees:   initial.attendees || '',
          apologies:   initial.apologies || '',
          minutes:     initial.minutes || '',
          created_by:  initial.created_by || '',
        }
      : EMPTY_MEETING
  );
  const [attachmentFile, setAttachmentFile] = useState(null);
  const attachmentRef = useRef();
  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }

  return (
    <div className="panel" style={{ marginBottom: 20 }}>
      <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600, marginBottom: 20 }}>
        {initial?.id ? 'Edit Meeting' : 'Add New Meeting'}
      </div>

      {!initial?.id && <OpenFromLastTime actions={openActions} resolutions={openResolutions} />}

      {note && (
        <div className="alert" style={{ marginBottom: 16, fontSize: 13 }}>
          {note.found.length > 0
            ? <>Read from the minutes: <strong>{note.found.join(', ')}</strong>. Please check them.</>
            : <>Nothing could be read from the top of the minutes.</>}
          {note.dateNote && <> <strong>{note.dateNote}</strong> Please check the date.</>}
          {note.missing.length > 0 && <> Please add the <strong>{note.missing.join(' and ')}</strong>, because the minutes did not clearly state {note.missing.length > 1 ? 'them' : 'it'}.</>}
        </div>
      )}
      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Meeting Title *</label>
          <input className="form-input" value={form.title} onChange={e => setField('title', e.target.value)} placeholder="e.g. July Trustee Meeting" />
        </div>
        <div className="form-group">
          <label className="form-label">Meeting Type</label>
          <select className="form-input" value={form.meeting_type} onChange={e => setField('meeting_type', e.target.value)}>
            {MEETING_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>

      {entities.length > 0 && (
        <div className="form-group">
          <label className="form-label">Entity</label>
          <select className="form-input" value={form.entity_id} onChange={e => setField('entity_id', e.target.value)}>
            <option value="">— Shared (all entities) —</option>
            {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        </div>
      )}

      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Meeting Date *</label>
          <input type="date" className="form-input" value={form.meeting_date} onChange={e => setField('meeting_date', e.target.value)} />
        </div>
        <div className="form-group">
          <label className="form-label">Created By</label>
          <input className="form-input" value={form.created_by} onChange={e => setField('created_by', e.target.value)} placeholder="e.g. Jane Tūhoe" />
        </div>
      </div>

      {REPEAT_ON && !initial?.id && (
        <div className="grid-2" data-testid="repeat-meeting">
          <div className="form-group">
            <label className="form-label">Repeat</label>
            <select className="form-input" value={form.repeat} onChange={e => setField('repeat', e.target.value)}>
              {REPEAT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {form.repeat !== 'none' && (
            <div className="form-group">
              <label className="form-label">How many meetings in total (up to {MAX_REPEATS})</label>
              <input type="number" min={2} max={MAX_REPEATS} className="form-input" value={form.repeat_count} onChange={e => setField('repeat_count', e.target.value)} />
              <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>
                Each date is added as its own meeting. Minutes, attendees and attachments go on the first one only. You can run this again when the dates run out.
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Chairperson</label>
          <select className="form-input" value={form.chairperson} onChange={e => setField('chairperson', e.target.value)}>
            <option value="">— Select assignee —</option>
            {profiles.map(p => (
              <option key={p.full_name} value={p.full_name}>
                {p.full_name} ({p.role === 'trustee' ? 'Trustee' : 'Community'})
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Secretary</label>
          <select className="form-input" value={form.secretary} onChange={e => setField('secretary', e.target.value)}>
            <option value="">— Select assignee —</option>
            {profiles.map(p => (
              <option key={p.full_name} value={p.full_name}>
                {p.full_name} ({p.role === 'trustee' ? 'Trustee' : 'Community'})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-group">
        <label className="form-label">Attendees</label>
        <textarea className="form-input" rows={2} value={form.attendees} onChange={e => setField('attendees', e.target.value)} placeholder="Names of those present, comma-separated" style={{ resize: 'vertical' }} />
      </div>

      <div className="form-group">
        <label className="form-label">Apologies</label>
        <textarea className="form-input" rows={2} value={form.apologies} onChange={e => setField('apologies', e.target.value)} placeholder="Names of those who sent apologies, comma-separated" style={{ resize: 'vertical' }} />
      </div>

      <div className="form-group">
        <label className="form-label">Minutes</label>
        <textarea className="form-input" rows={6} value={form.minutes} onChange={e => setField('minutes', e.target.value)} placeholder="Enter the meeting minutes here..." style={{ resize: 'vertical' }} />
      </div>

      <div className="form-group">
        <label className="form-label">Attachment</label>
        <input type="file" ref={attachmentRef} style={{ display: 'none' }} accept=".pdf,.doc,.docx" onChange={e => setAttachmentFile(e.target.files[0] || null)} />
        <button type="button" onClick={() => attachmentRef.current?.click()} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 16px', fontSize: 13, cursor: 'pointer', color: 'var(--text2)' }}>
          {attachmentFile ? `📎 ${attachmentFile.name}` : initial?.attachment_name ? `📎 ${initial.attachment_name} (replace)` : '📎 Attach file'}
        </button>
      </div>

      <div className="modal-actions">
        <button className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="btn-primary" onClick={() => onSave(form, attachmentFile)} disabled={saving}>
          {saving ? 'Saving...' : initial?.id ? 'Save Changes' : 'Add Meeting'}
        </button>
      </div>
    </div>
  );
}

// ─── RESOLUTION INLINE FORM ───────────────────────────────────────────────────

function ResolutionForm({ initial, onSave, onCancel, saving, error, documents }) {
  const [form, setForm] = useState(() =>
    initial
      ? {
          ...EMPTY_RESOLUTION,
          ...initial,
          resolution_number: initial.resolution_number || '',
          description:       initial.description || '',
          notes:             initial.notes || '',
          linked_document_id: initial.linked_document_id || '',
        }
      : EMPTY_RESOLUTION
  );
  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }

  return (
    <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: 16, marginBottom: 12 }}>
      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Resolution Number</label>
          <input className="form-input" value={form.resolution_number} onChange={e => setField('resolution_number', e.target.value)} placeholder="e.g. RES-2024-01" />
        </div>
        <div className="form-group">
          <label className="form-label">Date Passed</label>
          <input type="date" className="form-input" value={form.date_passed} onChange={e => setField('date_passed', e.target.value)} />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label">Description *</label>
        <textarea className="form-input" rows={3} value={form.description} onChange={e => setField('description', e.target.value)} placeholder="Describe the resolution..." style={{ resize: 'vertical' }} />
      </div>
      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Status</label>
          <select className="form-input" value={form.status} onChange={e => setField('status', e.target.value)}>
            {RESOLUTION_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Notes</label>
          <input className="form-input" value={form.notes} onChange={e => setField('notes', e.target.value)} placeholder="Any additional notes" />
        </div>
      </div>
      {documents && documents.length > 0 && (
        <div className="form-group">
          <label className="form-label">Link to Existing Document (optional)</label>
          <select className="form-input" value={form.linked_document_id} onChange={e => setField('linked_document_id', e.target.value)}>
            <option value="">— No linked document —</option>
            {documents.map(d => <option key={d.id} value={d.id}>{d.title} ({d.category})</option>)}
          </select>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn-secondary" onClick={onCancel} style={{ fontSize: 12 }}>Cancel</button>
        <button className="btn-primary" onClick={() => onSave(form)} disabled={saving} style={{ fontSize: 12 }}>
          {saving ? 'Saving...' : initial?.id ? 'Save Changes' : 'Add Resolution'}
        </button>
      </div>
    </div>
  );
}

// ─── ACTION INLINE FORM ───────────────────────────────────────────────────────

function ActionForm({ initial, onSave, onCancel, saving, error }) {
  const profiles = useProfiles();
  const [form, setForm] = useState(() =>
    initial
      ? {
          ...EMPTY_ACTION,
          ...initial,
          description:  initial.description || '',
          assigned_to:  initial.assigned_to || '',
        }
      : EMPTY_ACTION
  );
  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }

  // A name from the AI is only kept if it is exactly someone on our list.
  const aiName = initial?.fromAi ? initial.assigned_to : '';
  useEffect(() => {
    if (!initial?.fromAi || !profiles.length) return;
    setForm(f => ({ ...f, assigned_to: matchPersonName(f.assigned_to, profiles) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles.length]);

  return (
    <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: 16, marginBottom: 12 }}>
      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="form-group">
        <label className="form-label">Description *</label>
        <textarea className="form-input" rows={2} value={form.description} onChange={e => setField('description', e.target.value)} placeholder="Describe the action..." style={{ resize: 'vertical' }} />
      </div>
      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Assigned To</label>
          <select className="form-input" value={form.assigned_to} onChange={e => setField('assigned_to', e.target.value)}>
              <option value="">— Select assignee —</option>
              {profiles.map(p => (
                <option key={p.full_name} value={p.full_name}>
                  {p.full_name} ({p.role === 'trustee' ? 'Trustee' : 'Community'})
                </option>
              ))}
            </select>
          {aiName && !form.assigned_to && (
            <div style={{ fontSize: 12, marginTop: 4 }}>The notes said "{aiName}". Pick the right person.</div>
          )}
          {initial?.fromAi && form.assigned_to && (
            <label style={{ fontSize: 12, marginTop: 6, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={!!form.sendEmail} onChange={e => setField('sendEmail', e.target.checked)} />
              Email this person
            </label>
          )}
        </div>
        <div className="form-group">
          <label className="form-label">Due Date</label>
          <input type="date" className="form-input" value={form.due_date} onChange={e => setField('due_date', e.target.value)} />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label">Status</label>
        <select className="form-input" value={form.status} onChange={e => setField('status', e.target.value)}>
          {ACTION_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn-secondary" onClick={onCancel} style={{ fontSize: 12 }}>Cancel</button>
        <button className="btn-primary" onClick={() => onSave(form)} disabled={saving} style={{ fontSize: 12 }}>
          {saving ? 'Saving...' : initial?.id ? 'Save Changes' : 'Add Action'}
        </button>
      </div>
    </div>
  );
}

// ─── MEETING DETAIL VIEW ──────────────────────────────────────────────────────

function MeetingDetail({ meeting, onBack, onEdit, onDelete, documents, onStartHuiMode, autoRead }) {
  const [resolutions, setResolutions] = useState([]);
  const [actions, setActions] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [showResForm, setShowResForm] = useState(false);
  const [showActForm, setShowActForm] = useState(false);
  const [editResId, setEditResId] = useState(null);
  const [editActId, setEditActId] = useState(null);
  const [resForm, setResForm] = useState(null);
  const [actForm, setActForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [resError, setResError] = useState('');
  const [actError, setActError] = useState('');
  const [resMessage, setResMessage] = useState(null); // 'Saved' | null -- failures stay on resError
  const [actMessage, setActMessage] = useState(null); // 'Saved' | null -- failures stay on actError
  const resMsgTimerRef = useRef(null);
  const actMsgTimerRef = useRef(null);
  const actionsSectionRef = useRef(null);

  const [maraeName, setMaraeName] = useState('');
  const [maraeEntityId, setMaraeEntityId] = useState(null);
  const [aiDraftingEnabled, setAiDraftingEnabled] = useState(false);
  const [isAdminTrustee, setIsAdminTrustee] = useState(false);
  const [localMinutes, setLocalMinutes] = useState(meeting.minutes || '');
  const [minutesSaving, setMinutesSaving] = useState(false);
  const [minutesMessage, setMinutesMessage] = useState(null); // { type: 'success'|'error', text } | null
  const minutesMsgTimerRef = useRef(null);
  const [showDraftPanel, setShowDraftPanel] = useState(false);
  const [roughNotes, setRoughNotes] = useState('');
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [aiDraft, setAiDraft] = useState(null); // { minutes, resolutions, actions } | null

  // Voice dictation for roughNotes (English only -- real, honest limitation,
  // not a bilingual solution; see the caveat text rendered near the button).
  // Audio is processed by the browser's own speech-recognition service, not
  // sent to any MaraeHub server -- same as any other page using this API.
  const dictationSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  const [dictating, setDictating] = useState(false);
  const [dictationError, setDictationError] = useState('');
  const recognitionRef = useRef(null);
  const baseNotesRef = useRef('');

  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarSyncing, setCalendarSyncing] = useState(false);
  const [calendarSyncError, setCalendarSyncError] = useState('');
  const [calendarSynced, setCalendarSynced] = useState(false);

  useEffect(() => {
    supabase.from('marae_settings').select('id, marae_name, ai_drafting_enabled').single()
      .then(({ data }) => {
        setMaraeName(data?.marae_name || 'Our Marae');
        setMaraeEntityId(data?.id || null);
        setAiDraftingEnabled(!!data?.ai_drafting_enabled);
      });
  }, []);

  useEffect(() => {
    // Only administrators may save what the minutes reader suggests.
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      supabase.from('profiles').select('trustee_role').eq('id', user.id).maybeSingle()
        .then(({ data }) => setIsAdminTrustee(data?.trustee_role === 'admin'));
    });
  }, []);

  const { ConsentModal, requestConsent } = useAiDrafting(maraeEntityId, aiDraftingEnabled);

  useEffect(() => {
    supabase.functions.invoke('google-calendar-callback?action=status', { method: 'GET' })
      .then(({ data }) => setCalendarConnected(!!data?.connected));
  }, []);

  async function syncToCalendar() {
    setCalendarSyncing(true);
    setCalendarSyncError('');
    const { data, error } = await supabase.functions.invoke('sync-hui-to-calendar', {
      body: { meetingId: meeting.id },
    });
    setCalendarSyncing(false);
    if (error) { setCalendarSyncError(error.message || 'Could not reach the calendar service'); return; }
    if (data?.error) { setCalendarSyncError(data.message || data.error); return; }
    setCalendarSynced(true);
  }

  const fetchDetail = useCallback(async () => {
    setLoadingDetail(true);
    const [resRes, actRes] = await Promise.all([
      supabase.from('resolutions').select('*').eq('meeting_id', meeting.id).order('created_at', { ascending: true }),
      supabase.from('meeting_actions').select('*').eq('meeting_id', meeting.id).order('created_at', { ascending: true }),
    ]);
    setResolutions(resRes.data || []);
    setActions(actRes.data || []);
    setLoadingDetail(false);
  }, [meeting.id]);

  useEffect(() => { fetchDetail(); }, [fetchDetail]);

  async function handleOpenAttachment() {
    if (!meeting.attachment_url) return;
    const r = await openStorageFile(supabase, 'meeting-attachments', meeting.attachment_url);
    if (!r.ok) { alert(r.message); return; }
    logAudit({
      entityId: meeting.entity_id,
      action: 'download',
      resourceType: 'document',
      resourceId: meeting.id,
      resourceName: meeting.attachment_url?.split('/').pop(),
      metadata: { meeting_title: meeting.title },
    });
  }

  async function saveResolution(form) {
    if (!form.description.trim()) { setResError('Description is required'); return; }
    setSaving(true); setResError(''); flashMessage(setResMessage, resMsgTimerRef, null);
    const payload = {
      meeting_id: meeting.id,
      resolution_number: form.resolution_number.trim() || null,
      description: form.description.trim(),
      date_passed: form.date_passed || null,
      status: form.status,
      notes: form.notes.trim() || null,
      linked_document_id: form.linked_document_id || null,
    };
    const { data, error } = editResId
      ? await supabase.from('resolutions').update(payload).eq('id', editResId).select()
      : await supabase.from('resolutions').insert(payload).select();
    if (error) { setResError(`Could not save: ${error.message}`); setSaving(false); return; }
    if (!data || data.length === 0) { setResError('Could not save: you may not have permission'); setSaving(false); return; }
    setShowResForm(false); setEditResId(null); setResForm(null); setSaving(false);
    flashMessage(setResMessage, resMsgTimerRef, 'Saved');
    fetchDetail();
  }

  async function deleteResolution(id) {
    if (!window.confirm('Remove this resolution?')) return;
    await supabase.from('resolutions').delete().eq('id', id);
    fetchDetail();
  }

  async function saveAction(form) {
    if (!form.description.trim()) { setActError('Description is required'); return; }
    setSaving(true); setActError(''); flashMessage(setActMessage, actMsgTimerRef, null);
    const payload = {
      meeting_id: meeting.id,
      description: form.description.trim(),
      assigned_to: form.assigned_to.trim() || null,
      due_date: form.due_date || null,
      status: form.status,
      resolution_id: form.resolution_id || null,
    };
    let data, error;
    if (editActId) {
      ({ data, error } = await supabase.from('meeting_actions').update(payload).eq('id', editActId).select());
    } else {
      ({ data, error } = await supabase.from('meeting_actions').insert(payload).select());
    }
    if (error) { setActError(`Could not save: ${error.message}`); setSaving(false); return; }
    if (!data || data.length === 0) { setActError('Could not save: you may not have permission'); setSaving(false); return; }
    const savedAction = data[0];

    // Close the linked overdue task if this action was marked Completed from
    // its own screen -- matches the same real behavior already proven when
    // completing the task from the Task Board (ClickUp 86d44k63x).
    if (editActId && payload.status === 'Completed') {
      await closeLinkedTask(editActId);
    }

    // Notify the assignee — fire and forget (new actions only, not edits)
    // Actions that came from the AI draft only email the person if the trustee ticked the box.
    if (!editActId && form.assigned_to.trim() && (!form.fromAi || form.sendEmail)) {
      const action  = { description: payload.description, assigned_to: payload.assigned_to, due_date: payload.due_date };
      getEmailByName(payload.assigned_to).then(email => {
        if (email) sendNotification(email, `Action assigned to you — ${meeting.title}`, meetingActionBody(action, meeting));
      });
    }

    // Sync new actions to the Task Board via the same ensureTask + [source_id:]
    // convention createOverdueTasks() already uses -- so if this action later
    // goes overdue, ensureTask's title-dedup finds this same task instead of
    // creating a second, differently-tagged row (ClickUp 86d45fub4, F.1).
    if (!editActId && savedAction) {
      await ensureTask({
        title: actionTitle(payload.description),
        description: `Meeting action assigned. Hui: ${meeting.title}${meeting.meeting_date ? ' (' + meeting.meeting_date + ')' : ''}. Due: ${payload.due_date || 'no due date'}.${fullActionNote(payload.description)} [source_id:${savedAction.id}]`,
        assigned_to: payload.assigned_to,
        due_date: payload.due_date,
        priority: 'Medium',
      });
    }

    setShowActForm(false); setEditActId(null); setActForm(null); setSaving(false);
    flashMessage(setActMessage, actMsgTimerRef, 'Saved');
    fetchDetail();
  }

  async function deleteAction(id) {
    if (!window.confirm('Remove this action?')) return;
    await supabase.from('meeting_actions').delete().eq('id', id);
    fetchDetail();
  }

  function startDictation() {
    const SpeechRecognitionImpl = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionImpl) return;
    setDictationError('');
    baseNotesRef.current = roughNotes;
    const recognition = new SpeechRecognitionImpl();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let finalTranscript = '';
      let interimTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += transcript;
        else interimTranscript += transcript;
      }
      if (finalTranscript) baseNotesRef.current = baseNotesRef.current + finalTranscript;
      setRoughNotes(baseNotesRef.current + interimTranscript);
    };
    recognition.onerror = (event) => {
      setDictationError(
        event.error === 'not-allowed' || event.error === 'permission-denied'
          ? "Couldn't access your microphone — check your browser's permission settings."
          : 'Voice input stopped unexpectedly — try again, or type your notes directly.'
      );
      setDictating(false);
    };
    const releaseHold = holdUpdates('dictation');
    recognition.onend = () => { releaseHold(); setDictating(false); };

    recognitionRef.current = recognition;
    recognition.start();
    setDictating(true);
  }

  function stopDictation() {
    recognitionRef.current?.stop();
  }

  useEffect(() => {
    return () => { recognitionRef.current?.stop(); };
  }, []);

  async function generateDraft() {
    if (!roughNotes.trim()) return;
    const consented = await requestConsent();
    if (!consented) return;
    setDraftLoading(true);
    setDraftError('');
    setAiDraft(null);
    const { data, error } = await supabase.functions.invoke('draft-minutes', {
      body: { maraeName, roughNotes },
    });
    setDraftLoading(false);
    if (error) {
      const msg = await functionErrorMessage(error, 'Could not reach AI service');
      setDraftError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setDraftError(data.error); return; }
    setAiDraft(data.draft);
    setLocalMinutes(data.draft.minutes);
  }

  async function saveDraftMinutes() {
    setMinutesSaving(true);
    flashMessage(setMinutesMessage, minutesMsgTimerRef, null);
    const { data, error } = await supabase.from('meetings').update({ minutes: localMinutes }).eq('id', meeting.id).select();
    setMinutesSaving(false);
    if (error) { flashMessage(setMinutesMessage, minutesMsgTimerRef, { type: 'error', text: `Could not save: ${error.message}` }); return; }
    if (!data || data.length === 0) { flashMessage(setMinutesMessage, minutesMsgTimerRef, { type: 'error', text: 'Could not save: you may not have permission' }); return; }
    meeting.minutes = localMinutes; // keep in sync if the trustee navigates away and back within this session
    flashMessage(setMinutesMessage, minutesMsgTimerRef, { type: 'success', text: 'Saved' });
  }

  function addSuggestedResolution(r) {
    setResForm({ ...EMPTY_RESOLUTION, description: r.description });
    setEditResId(null);
    setResError('');
    setShowResForm(true);
  }

  function addSuggestedAction(a) {
    setActForm({ ...EMPTY_ACTION, description: a.description, assigned_to: a.assigned_to || '', due_date: a.due_date || '', fromAi: true, sendEmail: false });
    setEditActId(null);
    setActError('');
    setShowActForm(true);
  }

  function openEditRes(r) {
    setResForm({ ...r, date_passed: r.date_passed || '', notes: r.notes || '' });
    setEditResId(r.id);
    setResError('');
    setShowResForm(true);
  }

  function openEditAct(a) {
    setActForm({ ...a, due_date: a.due_date || '' });
    setEditActId(a.id);
    setActError('');
    setShowActForm(true);
  }

  function openActionFromResolution(r) {
    setActForm({ resolution_id: r.id });
    setEditActId(null);
    setActError('');
    setShowActForm(true);
    requestAnimationFrame(() => {
      actionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const mtc = MEETING_TYPE_COLORS[meeting.meeting_type] || { bg: '#f5f5f5', color: '#333' };
  const openRes = resolutions.filter(r => r.status !== 'Completed' && r.status !== 'Cancelled').length;
  const openActs = actions.filter(a => a.status !== 'Completed').length;

  return (
    <div>
      <ConsentModal />
      {/* BACK + HEADER */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <button
            onClick={onBack}
            style={{ fontSize: 12, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 8px', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            ← Back to Meetings
          </button>
          <h2 style={{ fontSize: 22, marginBottom: 4 }}>{meeting.title}</h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, borderRadius: 20, padding: '2px 10px', fontWeight: 600, background: mtc.bg, color: mtc.color }}>
              {meeting.meeting_type}
            </span>
            <span style={{ fontSize: 12, color: 'var(--text2)' }}>{fmt(meeting.meeting_date)}</span>
            {meeting.chairperson && <span style={{ fontSize: 12, color: 'var(--text2)' }}>Chair: {meeting.chairperson}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {calendarConnected && (
              <button
                onClick={syncToCalendar}
                disabled={calendarSyncing}
                style={{ fontSize: 12, color: calendarSynced ? 'var(--brand)' : 'var(--text2)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 12px', cursor: calendarSyncing ? 'default' : 'pointer' }}
              >
                {calendarSyncing ? 'Syncing…' : calendarSynced ? '✅ Synced — Update' : '📅 Add to my Google Calendar'}
              </button>
            )}
            <button onClick={() => onStartHuiMode(meeting.id)} style={{ fontSize: 12, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>🎯 Hui Mode</button>
            <button onClick={onEdit} style={{ fontSize: 12, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>Edit</button>
            <button onClick={onDelete} style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>Delete</button>
          </div>
          {calendarSyncError && <div style={{ fontSize: 11, color: 'var(--danger)', maxWidth: 260, textAlign: 'right' }}>{calendarSyncError}</div>}
        </div>
      </div>

      {/* SUMMARY TILES */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
        <SummaryTile icon="📋" iconBg="#e8eef8" value={resolutions.length} label="Resolutions" valueColor="var(--info)" sub={openRes > 0 ? `${openRes} open` : null} />
        <SummaryTile icon="✅" iconBg="#e8f4ef" value={actions.length} label="Actions" valueColor="var(--brand)" sub={openActs > 0 ? `${openActs} open` : null} />
        <SummaryTile icon="👥" iconBg="#f0ecf8" value={meeting.attendees ? meeting.attendees.split(',').filter(Boolean).length : '—'} label="Attendees" valueColor="#6b42a8" />
      </div>

      {/* MEETING DETAILS PANEL */}
      <div className="panel" style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 15, fontWeight: 600, marginBottom: 12 }}>Meeting Details</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 24px', fontSize: 13 }}>
          {[
            { label: 'Date', val: fmt(meeting.meeting_date) },
            { label: 'Type', val: meeting.meeting_type },
            { label: 'Chairperson', val: meeting.chairperson || '—' },
            { label: 'Secretary', val: meeting.secretary || '—' },
            { label: 'Recorded by', val: meeting.created_by || '—' },
          ].map(({ label, val }) => (
            <div key={label}>
              <span style={{ color: 'var(--text3)', fontWeight: 500 }}>{label}: </span>
              <span>{val}</span>
            </div>
          ))}
        </div>
        {meeting.attendees && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text3)', fontWeight: 500, marginBottom: 4 }}>Attendees</div>
            <div style={{ fontSize: 13 }}>{meeting.attendees}</div>
          </div>
        )}
        {meeting.apologies && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text3)', fontWeight: 500, marginBottom: 4 }}>Apologies</div>
            <div style={{ fontSize: 13 }}>{meeting.apologies}</div>
          </div>
        )}
        {meeting.attachment_name && (
          <div style={{ marginTop: 12 }}>
            <button type="button" onClick={handleOpenAttachment}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 14px', fontSize: 14, fontWeight: 600, color: '#fff', background: 'var(--brand)', border: 'none', borderRadius: 8, cursor: 'pointer', textAlign: 'left' }}>
              📎 Open attached minutes
            </button>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{meeting.attachment_name}{/\.docx?$/i.test(meeting.attachment_name) ? ' — Word files download to your device.' : ''}</div>
          </div>
        )}
      </div>

      {loadingDetail ? <div className="loading">Loading...</div> : (
        <>
          {/* ── DRAFT FROM HUI NOTES (AI) ── */}
          <div style={{ marginBottom: 24 }}>
            <button
              onClick={() => setShowDraftPanel(s => !s)}
              style={{ fontSize: 13, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', color: 'var(--text2)', fontWeight: 600 }}
            >
              🪄 {showDraftPanel ? 'Hide' : 'Draft from Hui Notes'}
            </button>

            {showDraftPanel && (
              <div className="panel" style={{ marginTop: 12 }}>
                <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10 }}>
                  Paste or type your notes from the hui below. A full written transcript is fine. MaraeHub will draft a minutes summary and suggest any resolutions and actions it clearly finds in your notes — you review and confirm everything before it's saved. Nothing here is saved automatically.
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={dictating ? stopDictation : startDictation}
                    disabled={!dictationSupported}
                    style={{ fontSize: 12, flexShrink: 0 }}
                  >
                    {!dictationSupported
                      ? '🎤 Dictate (not available in this browser)'
                      : dictating ? '🔴 Stop Dictating' : '🎤 Dictate'}
                  </button>
                </div>
                <p style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 10 }}>
                  {dictationSupported
                    ? "Voice input is English only. It will get te reo Māori wrong. If your hui was in te reo, paste a written transcript or type a short summary. Available in Chrome, Edge, and Safari. Your voice is processed by your browser, not sent to MaraeHub's servers."
                    : 'Voice input isn\'t available in this browser — try Chrome, Edge, or Safari, or type your notes directly.'}
                </p>
                {dictationError && <div className="alert alert-error" style={{ marginBottom: 10 }}>{dictationError}</div>}
                <textarea
                  className="form-input"
                  rows={12}
                  value={roughNotes}
                  onChange={e => setRoughNotes(e.target.value)}
                  placeholder="e.g. Discussed the roof leak, agreed to get 2 quotes. Jane to follow up with the plumber by next Friday..."
                  style={{ resize: 'vertical', marginBottom: 10 }}
                />
                {notesTooLong(roughNotes) && (
                  <div className="alert alert-error" style={{ marginBottom: 10 }}>
                    That is too long for one go ({roughNotes.length.toLocaleString()} of {MAX_NOTES_CHARS.toLocaleString()} letters). Split it in two and draft each part.
                  </div>
                )}
                {draftError && <div className="alert alert-error" style={{ marginBottom: 10 }}>{draftError}</div>}
                <button className="btn-primary" onClick={generateDraft} disabled={draftLoading || !roughNotes.trim() || notesTooLong(roughNotes)} style={{ fontSize: 13 }}>
                  {draftLoading ? '⏳ Drafting…' : '✨ Draft with AI'}
                </button>

                {aiDraft && (
                  <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Draft minutes (edit freely, then save)</div>
                    <textarea
                      className="form-input"
                      rows={6}
                      value={localMinutes}
                      onChange={e => setLocalMinutes(e.target.value)}
                      style={{ resize: 'vertical', marginBottom: 8 }}
                    />
                    <button className="btn-secondary" onClick={saveDraftMinutes} disabled={minutesSaving} style={{ fontSize: 12, marginBottom: 8 }}>
                      {minutesSaving ? 'Saving…' : 'Save as Minutes'}
                    </button>
                    {minutesMessage && (
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10, color: minutesMessage.type === 'success' ? 'var(--success)' : 'var(--danger)' }}>
                        {minutesMessage.text}
                      </div>
                    )}

                    {aiDraft.resolutions.length > 0 && (
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Suggested resolutions</div>
                        {aiDraft.resolutions.map((r, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 12px', background: 'var(--surface2)', borderRadius: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 13 }}>{r.description}</span>
                            <button className="btn-secondary" onClick={() => addSuggestedResolution(r)} style={{ fontSize: 12, flexShrink: 0 }}>+ Add as Resolution</button>
                          </div>
                        ))}
                      </div>
                    )}

                    {aiDraft.actions.length > 0 && (
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Suggested actions</div>
                        {aiDraft.actions.map((a, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 12px', background: 'var(--surface2)', borderRadius: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 13 }}>{a.description}{a.assigned_to ? ` — ${a.assigned_to}` : ''}{a.due_date ? ` (due ${a.due_date})` : ''}</span>
                            <button className="btn-secondary" onClick={() => addSuggestedAction(a)} style={{ fontSize: 12, flexShrink: 0 }}>+ Add as Action</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Minutes reader: switched on per app with REACT_APP_MINUTES_READER=on (test app first) */}
          {process.env.REACT_APP_MINUTES_READER === 'on' && localMinutes && localMinutes.trim() && (
            <MinutesReader
              meeting={meeting}
              minutes={localMinutes}
              maraeName={maraeName}
              requestConsent={requestConsent}
              canSave={isAdminTrustee}
              onSaved={fetchDetail}
              autoRun={autoRead}
            />
          )}

          {/* ── SECTION 1: MEETING MINUTES ── */}
          <div style={{ marginBottom: 32 }}>
            <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 17, fontWeight: 600, marginBottom: 12, paddingBottom: 8, borderBottom: '2px solid var(--border)' }}>
              Meeting Minutes
            </div>
            {localMinutes ? (
              <div className="panel">
                <div style={{ fontSize: 13, lineHeight: 1.7, whiteSpace: 'pre-wrap', color: 'var(--text2)' }}>{localMinutes}</div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text3)', fontStyle: 'italic', padding: '12px 0' }}>No minutes recorded. Use the Edit button above, or "Draft from Hui Notes" below, to add minutes.</div>
            )}
          </div>

          {/* ── SECTION 2: RESOLUTIONS ── */}
          <div style={{ marginBottom: 32 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingBottom: 8, borderBottom: '2px solid var(--border)' }}>
              <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 17, fontWeight: 600 }}>
                Resolutions{resolutions.length > 0 ? ` (${resolutions.length})` : ''}
              </div>
              <button className="btn-primary" style={{ fontSize: 12 }} onClick={() => { setResForm(null); setEditResId(null); setResError(''); setShowResForm(true); }}>+ Add Resolution</button>
            </div>
            {resMessage && <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10, color: 'var(--success)' }}>{resMessage}</div>}

            {showResForm && (
              <ResolutionForm
                initial={resForm}
                onSave={saveResolution}
                onCancel={() => { setShowResForm(false); setEditResId(null); setResForm(null); }}
                saving={saving}
                error={resError}
                documents={documents}
              />
            )}

            {resolutions.length === 0 ? (
              <div className="empty-state"><div className="emoji">📜</div><div>No resolutions yet</div></div>
            ) : (
              resolutions.map(r => (
                <div key={r.id} className="panel" onClick={openOnClick(() => openEditRes(r))} style={{ marginBottom: 10, ...clickable }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ flex: 1 }}>
                      {r.resolution_number && (
                        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          {r.resolution_number}
                        </div>
                      )}
                      <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4 }}>{r.description}</div>
                      <div style={{ fontSize: 12, color: 'var(--text2)' }}>
                        {r.date_passed && <span>Passed {fmt(r.date_passed)}</span>}
                        {r.notes && <span>{r.date_passed ? ' · ' : ''}{r.notes}</span>}
                      </div>
                      {r.linked_document_id && documents && (() => {
                        const linkedDoc = documents.find(d => d.id === r.linked_document_id);
                        return linkedDoc ? (
                          <div style={{ fontSize: 12, marginTop: 4 }}>
                            <span style={{ background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>
                              📄 Evidence: {linkedDoc.title}
                            </span>
                          </div>
                        ) : null;
                      })()}
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                      <StatusBadge status={r.status} colors={RESOLUTION_STATUS_COLORS} />
                      <button onClick={() => openActionFromResolution(r)} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>+ Add Action from this decision</button>
                      <button onClick={() => openEditRes(r)} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Edit</button>
                      <button onClick={() => deleteResolution(r.id)} style={{ fontSize: 11, color: 'var(--danger)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Remove</button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* ── SECTION 3: ACTIONS ── */}
          <div ref={actionsSectionRef} style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingBottom: 8, borderBottom: '2px solid var(--border)' }}>
              <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 17, fontWeight: 600 }}>
                Actions{actions.length > 0 ? ` (${actions.length})` : ''}
              </div>
              <button className="btn-primary" style={{ fontSize: 12 }} onClick={() => { setActForm(null); setEditActId(null); setActError(''); setShowActForm(true); }}>+ Add Action</button>
            </div>
            {actMessage && <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10, color: 'var(--success)' }}>{actMessage}</div>}

            {showActForm && (
              <ActionForm
                initial={actForm}
                onSave={saveAction}
                onCancel={() => { setShowActForm(false); setEditActId(null); setActForm(null); }}
                saving={saving}
                error={actError}
              />
            )}

            {actions.length === 0 ? (
              <div className="empty-state"><div className="emoji">✅</div><div>No actions yet</div></div>
            ) : (
              actions.map(a => {
                const days = daysUntil(a.due_date);
                const overdue = days !== null && days < 0 && a.status !== 'Completed';
                return (
                  <div key={a.id} className="panel" onClick={openOnClick(() => openEditAct(a))} style={{ marginBottom: 10, borderLeft: overdue ? '3px solid var(--danger)' : '3px solid transparent', ...clickable }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4 }}>{a.description}</div>
                        <div style={{ fontSize: 11, color: 'var(--success)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span>📋</span> Added to Task Board
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text2)', display: 'flex', gap: 12 }}>
                          {a.assigned_to && <span>👤 {a.assigned_to}</span>}
                          {a.due_date && (
                            <span style={{ color: overdue ? 'var(--danger)' : 'inherit' }}>
                              📅 Due {fmt(a.due_date)}{overdue && ` (${Math.abs(days)}d overdue)`}
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                        <StatusBadge status={a.status} colors={ACTION_STATUS_COLORS} />
                        <button onClick={() => openEditAct(a)} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Edit</button>
                        <button onClick={() => deleteAction(a.id)} style={{ fontSize: 11, color: 'var(--danger)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Remove</button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ─── INTEREST FORM ───────────────────────────────────────────────────────────

function InterestForm({ initial, onSave, onCancel, saving, error }) {
  const profiles = useProfiles();
  const entities = useEntities();
  const [form, setForm] = useState(() =>
    initial
      ? {
          ...EMPTY_INTEREST,
          ...initial,
          trustee_name:        initial.trustee_name || '',
          nature_of_interest:  initial.nature_of_interest || '',
          related_matter:      initial.related_matter || '',
        }
      : EMPTY_INTEREST
  );
  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }

  return (
    <div className="panel" style={{ marginBottom: 20 }}>
      <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
        {initial?.id ? 'Edit Declaration' : 'New Interest Declaration'}
      </div>
      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="grid-2">
        <div className="form-group">
          <label className="form-label">Trustee Name *</label>
          <select className="form-input" value={form.trustee_name} onChange={e => setField('trustee_name', e.target.value)}>
            <option value="">— Select trustee —</option>
            {profiles.map(p => (
              <option key={p.full_name} value={p.full_name}>
                {p.full_name} ({p.role === 'trustee' ? 'Trustee' : 'Community'})
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Date Declared *</label>
          <input type="date" className="form-input" value={form.date_declared} onChange={e => setField('date_declared', e.target.value)} />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label">Nature of Interest *</label>
        <textarea className="form-input" rows={3} value={form.nature_of_interest} onChange={e => setField('nature_of_interest', e.target.value)} placeholder="Describe the nature of the conflict of interest..." style={{ resize: 'vertical' }} />
      </div>
      <div className="form-group">
        <label className="form-label">Related Decision or Matter</label>
        <input className="form-input" value={form.related_matter} onChange={e => setField('related_matter', e.target.value)} placeholder="e.g. Property purchase at 12 Main St" />
      </div>
      <div className="form-group">
        <label className="form-label">Status</label>
        <select className="form-input" value={form.status} onChange={e => setField('status', e.target.value)}>
          {INTEREST_REGISTER_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {entities.length > 0 && (
        <div className="form-group">
          <label className="form-label">Entity</label>
          <select className="form-input" value={form.entity_id} onChange={e => setField('entity_id', e.target.value)}>
            <option value="">— Shared (all entities) —</option>
            {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        </div>
      )}
      <div className="modal-actions">
        <button className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="btn-primary" onClick={() => onSave(form)} disabled={saving}>
          {saving ? 'Saving...' : initial?.id ? 'Save Changes' : 'Add Declaration'}
        </button>
      </div>
    </div>
  );
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export default function CommitteeMinutes({ onStartHuiMode, focusMeetingId, onFocusHandled }) {
  const entities = useEntities();
  const [view, setView] = useState('list'); // 'list' | 'form' | 'detail'
  const [meetings, setMeetings] = useState([]);
  const [allResolutions, setAllResolutions] = useState([]);
  const [allActions, setAllActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedMeeting, setSelectedMeeting] = useState(null);
  const [editMeeting, setEditMeeting] = useState(null);

  // Drop in minutes: switched on per app with REACT_APP_MINUTES_READER=on (test app first).
  const dropInOn = process.env.REACT_APP_MINUTES_READER === 'on';
  const [showDropIn, setShowDropIn] = useState(false);
  // Draft agenda: switched on per app with REACT_APP_HUI_AGENDA=on (test app first).
  const agendaOn = process.env.REACT_APP_HUI_AGENDA === 'on';
  const [showAgenda, setShowAgenda] = useState(false);
  const agmOn = process.env.REACT_APP_AGM_PACK === 'on';
  const [showAgm, setShowAgm] = useState(false);
  const [dropInHelpOpen, toggleDropInHelp] = usePersistedOpen('dropin_howto', false);
  const [dropInNote, setDropInNote] = useState(null); // set while a dropped-in meeting is being checked
  const [autoReadId, setAutoReadId] = useState(null); // a dropped-in meeting whose minutes are read on opening
  const [diMaraeName, setDiMaraeName] = useState('');
  const [diEntityId, setDiEntityId] = useState(null);
  const [diAiEnabled, setDiAiEnabled] = useState(false);
  const { ConsentModal: DropInConsent, requestConsent: dropInConsent } = useAiDrafting(diEntityId, diAiEnabled);
  // If a dropped-in file is not used after all, take the stored copy away again.
  function discardDropIn() {
    if (dropInNote && editMeeting && !editMeeting.id && editMeeting.attachment_url) {
      supabase.storage.from('meeting-attachments').remove([editMeeting.attachment_url]);
    }
    setDropInNote(null);
  }
  useEffect(() => {
    if (!dropInOn) return;
    supabase.from('marae_settings').select('id, marae_name, ai_drafting_enabled').single()
      .then(({ data }) => {
        setDiMaraeName(data?.marae_name || 'Our Marae');
        setDiEntityId(data?.id || null);
        setDiAiEnabled(!!data?.ai_drafting_enabled);
      });
  }, [dropInOn]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [mainTab, setMainTab] = useState('meetings');
  const [actionSearch, setActionSearch] = useState('');
  const [actionStatusFilter, setActionStatusFilter] = useState('open');
  const [decisionSearch, setDecisionSearch] = useState('');
  const [decisionStatusFilter, setDecisionStatusFilter] = useState('all');
  const [selectedResolution, setSelectedResolution] = useState(null);
  const [interests, setInterests] = useState([]);
  const [interestSearch, setInterestSearch] = useState('');
  const [interestStatusFilter, setInterestStatusFilter] = useState('all');
  const [showInterestForm, setShowInterestForm] = useState(false);
  const [editInterest, setEditInterest] = useState(null);
  const [interestSaving, setInterestSaving] = useState(false);
  const [interestError, setInterestError] = useState('');
  const [documents, setDocuments] = useState([]);

  useEffect(() => { fetchAll(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Deep link: the Board View can ask Minutes to open one specific hui directly.
  useEffect(() => {
    if (!focusMeetingId || loading) return;
    const target = meetings.find(m => m.id === focusMeetingId);
    if (target) { setSelectedMeeting(target); setView('detail'); }
    if (onFocusHandled) onFocusHandled();
  }, [focusMeetingId, loading, meetings]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchAll() {
    setLoading(true);
    const [meetRes, resRes, actRes, intRes, docsRes] = await Promise.all([
      supabase.from('meetings').select('*').order('meeting_date', { ascending: false }),
      supabase.from('resolutions').select('*, meetings(id, title, meeting_date, meeting_type)').order('date_passed', { ascending: false }),
      supabase.from('meeting_actions').select('id, description, assigned_to, due_date, status, meeting_id, meetings(id, title, meeting_date, meeting_type)').order('due_date', { ascending: true }),
      supabase.from('interest_register').select('*').order('created_at', { ascending: false }),
      supabase.from('documents').select('id, title, category').is('deleted_at', null).order('title'),
    ]);
    setMeetings(meetRes.data || []);
    setAllResolutions(resRes.data || []);
    setAllActions(actRes.data || []);
    setInterests(intRes.data || []);
    setDocuments(docsRes.data || []);
    setLoading(false);
    createOverdueTasks();
  }

  async function createOverdueTasks() {
    const todayStr = new Date().toISOString().split('T')[0];
    const { data: overdueActions } = await supabase
      .from('meeting_actions')
      .select('id, description, assigned_to, due_date, meetings(title, meeting_date)')
      .in('status', ['Open', 'In Progress'])
      .lt('due_date', todayStr);
    if (!overdueActions || !overdueActions.length) return;
    for (const a of overdueActions) {
      await ensureTask({
        title: actionTitle(a.description),
        description: `Meeting action overdue.${a.meetings?.title ? ` Hui: ${a.meetings.title}${a.meetings.meeting_date ? ' (' + a.meetings.meeting_date + ')' : ''}.` : ''} Due: ${a.due_date}.${fullActionNote(a.description)} Follow up immediately. [source_id:${a.id}]`,
        assigned_to: a.assigned_to || null,
        due_date: todayStr,
        priority: 'High',
      });
    }
  }

  async function handleSaveMeeting(form, attachmentFile) {
    if (!form.title.trim()) { setError('Meeting title is required'); return; }
    if (!form.meeting_date) { setError('Meeting date is required'); return; }
    setSaving(true); setError('');

    let attachment_url = editMeeting?.attachment_url || null;
    let attachment_name = editMeeting?.attachment_name || null;
    if (attachmentFile) {
      const path = `attachments/${Date.now()}-${attachmentFile.name.replace(/\s+/g, '_')}`;
      const { error: upErr } = await supabase.storage.from('meeting-attachments').upload(path, attachmentFile);
      if (!upErr) {
        attachment_url = path;
        attachment_name = attachmentFile.name;
      }
    }

    const payload = {
      title: form.title.trim(),
      meeting_type: form.meeting_type,
      meeting_date: form.meeting_date,
      chairperson: form.chairperson.trim() || null,
      secretary: form.secretary.trim() || null,
      attendees: form.attendees.trim() || null,
      apologies: form.apologies.trim() || null,
      minutes: form.minutes.trim() || null,
      created_by: form.created_by.trim() || null,
      attachment_url,
      attachment_name,
      entity_id: form.entity_id || null,
    };

    if (editMeeting?.id) {
      const { error } = await supabase.from('meetings').update(payload).eq('id', editMeeting.id);
      if (error) { setError(error.message); setSaving(false); return; }
      // refresh selectedMeeting if we're coming back to detail
      setSelectedMeeting({ ...editMeeting, ...payload });
    } else {
      let rows = [payload];
      if (REPEAT_ON && form.repeat && form.repeat !== 'none') {
        const dates = buildRepeatDates(form.meeting_date, form.repeat, clampCount(form.repeat_count));
        // The first meeting is the one just entered. The rest are empty dates: no minutes, attendees, apologies or attachment.
        // A date that already has a meeting of the same title and type is skipped, so nothing is doubled.
        const taken = new Set(meetings.map(m => `${m.title}|${m.meeting_type}|${String(m.meeting_date).slice(0, 10)}`));
        rows = dates.map((d, i) => i === 0 ? payload : {
          ...payload, meeting_date: d, minutes: null, attendees: null, apologies: null, attachment_url: null, attachment_name: null,
        }).filter((r, i) => i === 0 || !taken.has(`${r.title}|${r.meeting_type}|${r.meeting_date}`));
      }
      const { data: inserted, error } = await supabase.from('meetings').insert(rows).select();
      if (error) { setError(error.message); setSaving(false); return; }
      if (dropInNote && inserted && inserted[0]) {
        // Dropped-in minutes: go straight to the meeting so the reader can suggest the rest.
        setSaving(false); setEditMeeting(null); setDropInNote(null);
        setAutoReadId(inserted[0].id); setSelectedMeeting(inserted[0]); setView('detail');
        fetchAll();
        return;
      }
    }

    setSaving(false);
    setView('list');
    setEditMeeting(null);
    fetchAll();
  }

  async function handleDeleteMeeting(meeting) {
    if (!window.confirm(`Delete "${meeting.title}" and all its resolutions and actions?`)) return;
    await Promise.all([
      supabase.from('resolutions').delete().eq('meeting_id', meeting.id),
      supabase.from('meeting_actions').delete().eq('meeting_id', meeting.id),
    ]);
    await supabase.from('meetings').delete().eq('id', meeting.id);
    setView('list');
    setSelectedMeeting(null);
    fetchAll();
  }

  async function handleSaveInterest(form) {
    if (!form.trustee_name.trim()) { setInterestError('Trustee name is required'); return; }
    if (!form.nature_of_interest.trim()) { setInterestError('Nature of interest is required'); return; }
    setInterestSaving(true); setInterestError('');
    const payload = {
      trustee_name: form.trustee_name.trim(),
      nature_of_interest: form.nature_of_interest.trim(),
      related_matter: form.related_matter.trim() || null,
      date_declared: form.date_declared || null,
      status: form.status,
      entity_id: form.entity_id || null,
    };
    const { error } = editInterest?.id
      ? await supabase.from('interest_register').update(payload).eq('id', editInterest.id)
      : await supabase.from('interest_register').insert(payload);
    if (error) { setInterestError(error.message); setInterestSaving(false); return; }
    setShowInterestForm(false); setEditInterest(null); setInterestSaving(false);
    fetchAll();
  }

  async function handleResolveInterest(id) {
    await supabase.from('interest_register').update({ status: 'Resolved' }).eq('id', id);
    fetchAll();
  }

  async function handleDeleteInterest(id) {
    if (!window.confirm('Remove this interest declaration?')) return;
    await supabase.from('interest_register').delete().eq('id', id);
    fetchAll();
  }

  // Summary stats
  const openResolutions = allResolutions.filter(r => isResolutionOpen(r.status)).length;

  // Decision Register filtered list
  const filteredDecisions = allResolutions.filter(r => {
    const matchStatus = decisionStatusFilter === 'all' || r.status === decisionStatusFilter;
    const term = decisionSearch.toLowerCase();
    const matchSearch = !decisionSearch ||
      (r.resolution_number || '').toLowerCase().includes(term) ||
      (r.description || '').toLowerCase().includes(term) ||
      (r.meetings?.title || '').toLowerCase().includes(term);
    return matchStatus && matchSearch;
  });
  const openActions = allActions.filter(a => a.status !== 'Completed').length;

  const filteredInterests = interests.filter(i => {
    const matchStatus = interestStatusFilter === 'all' || i.status === interestStatusFilter;
    const term = interestSearch.toLowerCase();
    const matchSearch = !interestSearch ||
      (i.trustee_name || '').toLowerCase().includes(term) ||
      (i.nature_of_interest || '').toLowerCase().includes(term) ||
      (i.related_matter || '').toLowerCase().includes(term);
    return matchStatus && matchSearch;
  });

  // Filtered list
  const filtered = meetings.filter(m => {
    const matchSearch = !search || m.title.toLowerCase().includes(search.toLowerCase());
    const matchType = filterType === 'all' || m.meeting_type === filterType;
    const matchEntity = entityFilter === 'all' || m.entity_id === entityFilter || m.entity_id === null;
    return matchSearch && matchType && matchEntity;
  });

  if (view === 'form') {
    return (
      <div>
        <button
          onClick={() => { setView(selectedMeeting ? 'detail' : 'list'); discardDropIn(); setEditMeeting(null); setError(''); }}
          style={{ fontSize: 12, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 16px', display: 'flex', alignItems: 'center', gap: 4 }}
        >
          ← {selectedMeeting ? 'Back to Meeting' : 'Back to Meetings'}
        </button>
        <MeetingForm
          initial={editMeeting}
          onSave={handleSaveMeeting}
          onCancel={() => { setView(selectedMeeting ? 'detail' : 'list'); discardDropIn(); setEditMeeting(null); setError(''); }}
          saving={saving}
          error={error}
          note={dropInNote}
          openActions={allActions.filter(a => a.status !== 'Completed')}
          openResolutions={allResolutions.filter(r => isResolutionOpen(r.status))}
        />
      </div>
    );
  }

  if (view === 'detail' && selectedMeeting) {
    return (
      <MeetingDetail
        meeting={selectedMeeting}
        onBack={() => { setSelectedMeeting(null); setAutoReadId(null); setView('list'); }}
        autoRead={autoReadId === selectedMeeting.id}
        onEdit={() => { setEditMeeting(selectedMeeting); setError(''); setView('form'); }}
        onDelete={() => handleDeleteMeeting(selectedMeeting)}
        documents={documents}
        onStartHuiMode={onStartHuiMode}
      />
    );
  }

  // LIST VIEW
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h2 style={{ fontSize: 22 }}>Committee Minutes</h2>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Meeting records, resolutions and actions</p>
        </div>
        {mainTab === 'meetings' && (
          <div style={{ display: 'flex', gap: 8 }}>
            {dropInOn && (
              <button className="btn-secondary" onClick={() => setShowDropIn(v => !v)}>📥 Drop in minutes</button>
            )}
            {agendaOn && <button className="btn-secondary" onClick={() => setShowAgenda(v => !v)}>📝 Draft agenda</button>}
            {agmOn && <button className="btn-secondary" onClick={() => setShowAgm(v => !v)}>📋 AGM pack</button>}
            <button className="btn-primary" onClick={() => { setEditMeeting(null); setDropInNote(null); setError(''); setView('form'); }}>+ Add Meeting</button>
          </div>
        )}
        {mainTab === 'interests' && (
          <button className="btn-primary" onClick={() => { setEditInterest(null); setInterestError(''); setShowInterestForm(true); }}>+ Add Declaration</button>
        )}
      </div>

      {dropInOn && mainTab === 'meetings' && <DropInHelp open={dropInHelpOpen} onToggle={toggleDropInHelp} />}
      {mainTab === 'meetings' && <MinutesNote />}
      {dropInOn && <DropInConsent />}
      {agendaOn && showAgenda && mainTab === 'meetings' && (
        <HuiAgenda meetings={meetings} actions={allActions} resolutions={allResolutions} onClose={() => setShowAgenda(false)} />
      )}
      {agmOn && showAgm && mainTab === 'meetings' && (
        <AgmPack meetings={meetings} actions={allActions} resolutions={allResolutions} onClose={() => setShowAgm(false)} />
      )}
      {dropInOn && showDropIn && mainTab === 'meetings' && (
        <DropInMinutes
          maraeName={diMaraeName}
          requestConsent={dropInConsent}
          onClose={() => setShowDropIn(false)}
          onRead={(minutes, details, attachment) => {
            const form = headerToForm(minutes, details, EMPTY_MEETING);
            if (attachment) { form.attachment_url = attachment.path; form.attachment_name = attachment.name; }
            setEditMeeting(form);
            setDropInNote(foundSummary(details));
            setShowDropIn(false); setError(''); setView('form');
          }}
        />
      )}

      {/* SUMMARY TILES */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 }}>
        <SummaryTile icon="📋" iconBg="#e8eef8" value={meetings.length} label="Total Meetings" valueColor="var(--info)" />
        <SummaryTile icon="📜" iconBg="#fdf0dc" value={openResolutions} label="Open Resolutions" valueColor={openResolutions > 0 ? 'var(--warning)' : 'var(--text3)'} />
        <SummaryTile icon="✅" iconBg="#e8f4ef" value={openActions} label="Open Actions" valueColor={openActions > 0 ? 'var(--brand)' : 'var(--text3)'} />
      </div>

      {/* MAIN TABS */}
      <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid var(--border)', marginBottom: 20 }}>
        {[
          { key: 'meetings', label: 'Meetings' },
          { key: 'actions', label: `Actions${openActions ? ` (${openActions} open)` : ''}` },
          { key: 'decisions', label: `Decision Register${allResolutions.length ? ` (${allResolutions.length})` : ''}` },
          { key: 'interests', label: `Interest Register${interests.length ? ` (${interests.length})` : ''}` },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setMainTab(t.key)}
            style={{
              fontSize: 13, fontWeight: mainTab === t.key ? 600 : 400,
              padding: '8px 16px', background: 'none', border: 'none', cursor: 'pointer',
              borderBottom: mainTab === t.key ? '2px solid var(--brand)' : '2px solid transparent',
              color: mainTab === t.key ? 'var(--brand)' : 'var(--text2)',
              marginBottom: -2,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* MEETINGS TAB */}
      {mainTab === 'meetings' && (
        <>
          {/* SEARCH + FILTER */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <input
              className="form-input"
              style={{ flex: 1, minWidth: 200, maxWidth: 320 }}
              placeholder="Search meetings..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['all', ...MEETING_TYPES].map(t => (
                <button
                  key={t}
                  onClick={() => setFilterType(t)}
                  style={{
                    fontSize: 11, borderRadius: 20, padding: '5px 12px', cursor: 'pointer', fontWeight: 500,
                    background: filterType === t ? 'var(--brand)' : 'var(--surface2)',
                    color: filterType === t ? '#fff' : 'var(--text2)',
                    border: filterType === t ? '1px solid var(--brand)' : '1px solid var(--border)',
                  }}
                >
                  {t === 'all' ? 'All Types' : t}
                </button>
              ))}
            </div>
            {entities.length > 0 && (
              <select className="form-input" style={{ width: 'auto', fontSize: 12, padding: '6px 12px', borderRadius: 20 }} value={entityFilter} onChange={e => setEntityFilter(e.target.value)}>
                <option value="all">All Entities</option>
                {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
              </select>
            )}
          </div>

          {/* MEETINGS LIST */}
          {loading ? (
            <div className="loading">Loading meetings...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              <div className="emoji">📋</div>
              <div>{meetings.length === 0 ? 'No meetings yet — add your first one above' : 'No meetings match your search'}</div>
            </div>
          ) : (
            filtered.map(m => {
              const mtc = MEETING_TYPE_COLORS[m.meeting_type] || { bg: '#f5f5f5', color: '#333' };
              const entityName = m.entity_id ? entities.find(e => e.id === m.entity_id)?.name : null;
              return (
                <div
                  key={m.id}
                  className="panel"
                  style={{ marginBottom: 10, cursor: 'pointer' }}
                  onClick={() => { setSelectedMeeting(m); setView('detail'); }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 10, background: mtc.bg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <div style={{ fontSize: 9, fontWeight: 700, color: mtc.color, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        {m.meeting_date ? new Date(m.meeting_date).toLocaleDateString('en-NZ', { month: 'short' }) : '—'}
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: mtc.color, lineHeight: 1 }}>
                        {m.meeting_date ? new Date(m.meeting_date).getDate() : '—'}
                      </div>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{m.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2, display: 'flex', gap: 10 }}>
                        {m.chairperson && <span>Chair: {m.chairperson}</span>}
                        {m.created_by && <span>Recorded by: {m.created_by}</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      {entityName && (
                        <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 10px', fontWeight: 600, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                          {entityName}
                        </span>
                      )}
                      <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 10px', fontWeight: 600, background: mtc.bg, color: mtc.color }}>
                        {m.meeting_type}
                      </span>
                      <span style={{ fontSize: 18, color: 'var(--text3)' }}>›</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </>
      )}

      {/* INTEREST REGISTER TAB */}
      {mainTab === 'interests' && (
        <>
          {/* SEARCH + STATUS FILTER */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <input
              className="form-input"
              style={{ flex: 1, minWidth: 200, maxWidth: 320 }}
              placeholder="Search declarations..."
              value={interestSearch}
              onChange={e => setInterestSearch(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['all', ...INTEREST_REGISTER_STATUSES].map(s => (
                <button
                  key={s}
                  onClick={() => setInterestStatusFilter(s)}
                  style={{
                    fontSize: 11, borderRadius: 20, padding: '5px 12px', cursor: 'pointer', fontWeight: 500,
                    background: interestStatusFilter === s ? 'var(--brand)' : 'var(--surface2)',
                    color: interestStatusFilter === s ? '#fff' : 'var(--text2)',
                    border: interestStatusFilter === s ? '1px solid var(--brand)' : '1px solid var(--border)',
                  }}
                >
                  {s === 'all' ? 'All Statuses' : s}
                </button>
              ))}
            </div>
          </div>

          {showInterestForm && (
            <InterestForm
              initial={editInterest}
              onSave={handleSaveInterest}
              onCancel={() => { setShowInterestForm(false); setEditInterest(null); }}
              saving={interestSaving}
              error={interestError}
            />
          )}

          {/* INTEREST LIST */}
          {loading ? (
            <div className="loading">Loading...</div>
          ) : filteredInterests.length === 0 ? (
            <div className="empty-state">
              <div className="emoji">🤝</div>
              <div>{interests.length === 0 ? 'No interest declarations recorded yet' : 'No declarations match your search'}</div>
            </div>
          ) : (
            filteredInterests.map(i => {
              const ic = INTEREST_STATUS_COLORS[i.status] || { bg: '#f5f5f5', color: '#666' };
              const isActive = i.status === 'Active';
              const entityName = i.entity_id ? entities.find(e => e.id === i.entity_id)?.name : null;
              return (
                <div key={i.id} className="panel" onClick={openOnClick(() => { setEditInterest(i); setInterestError(''); setShowInterestForm(true); })} style={{ marginBottom: 10, borderLeft: isActive ? '3px solid var(--info)' : '3px solid var(--border)', ...clickable }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 10, background: ic.bg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <div style={{ fontSize: 9, fontWeight: 700, color: ic.color, textTransform: 'uppercase', letterSpacing: '0.02em', textAlign: 'center', lineHeight: 1.2 }}>
                        {i.date_declared ? new Date(i.date_declared).toLocaleDateString('en-NZ', { month: 'short' }) : '—'}
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: ic.color, lineHeight: 1 }}>
                        {i.date_declared ? new Date(i.date_declared).getDate() : '—'}
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>{i.trustee_name}</div>
                      <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 4 }}>{i.nature_of_interest}</div>
                      {i.related_matter && (
                        <div style={{ fontSize: 12, color: 'var(--text3)' }}>Related: {i.related_matter}</div>
                      )}
                      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Declared {fmt(i.date_declared)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {entityName && (
                        <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 10px', fontWeight: 600, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                          {entityName}
                        </span>
                      )}
                      <StatusBadge status={i.status} colors={INTEREST_STATUS_COLORS} />
                      {isActive && (
                        <button onClick={() => handleResolveInterest(i.id)} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Resolve</button>
                      )}
                      <button onClick={() => { setEditInterest(i); setInterestError(''); setShowInterestForm(true); }} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Edit</button>
                      <button onClick={() => handleDeleteInterest(i.id)} style={{ fontSize: 11, color: 'var(--danger)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>Remove</button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </>
      )}

      {/* DECISION REGISTER TAB */}
      {/* ACTIONS TAB: every action from every hui in one list */}
      {mainTab === 'actions' && (() => {
        const term = actionSearch.toLowerCase();
        const shownActions = allActions.filter(a => {
          const isDone = a.status === 'Completed';
          const matchStatus = actionStatusFilter === 'all' || (actionStatusFilter === 'open' ? !isDone : isDone);
          const matchSearch = !term ||
            (a.description || '').toLowerCase().includes(term) ||
            (a.assigned_to || '').toLowerCase().includes(term) ||
            (a.meetings?.title || '').toLowerCase().includes(term);
          return matchStatus && matchSearch;
        });
        const todayIso = new Date().toISOString().split('T')[0];
        return (
          <>
            <ActionGaps
              actions={allActions}
              meetings={meetings}
              onSaved={u => setAllActions(list => list.map(x => (x.id === u.id ? { ...x, ...u } : x)))}
            />
            <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
              <input
                className="form-input"
                style={{ flex: 1, minWidth: 200, maxWidth: 320 }}
                placeholder="Search by action, person or hui..."
                value={actionSearch}
                onChange={e => setActionSearch(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 6 }}>
                {[['open', 'Open'], ['done', 'Completed'], ['all', 'All']].map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setActionStatusFilter(k)}
                    style={{
                      fontSize: 12, padding: '6px 12px', borderRadius: 20, cursor: 'pointer',
                      border: '1px solid var(--border)',
                      background: actionStatusFilter === k ? 'var(--brand)' : '#fff',
                      color: actionStatusFilter === k ? '#fff' : 'var(--text2)',
                    }}
                  >{label}</button>
                ))}
              </div>
            </div>
            {shownActions.length === 0 ? (
              <div className="panel" style={{ textAlign: 'center', color: 'var(--text3)', fontSize: 14 }}>No actions match.</div>
            ) : shownActions.map(a => {
              const overdue = a.status !== 'Completed' && a.due_date && a.due_date < todayIso;
              return (
                <div key={a.id} className="panel" style={{ marginBottom: 10, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4 }}>{a.description}</div>
                    <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                      {a.assigned_to || 'Unassigned'} · Due {fmt(a.due_date)}{overdue ? ' · overdue' : ''}
                    </div>
                    {a.meetings && (
                      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
                        From: {a.meetings.title} · {fmt(a.meetings.meeting_date)}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                    <StatusBadge status={a.status} colors={ACTION_STATUS_COLORS} />
                    {a.meetings && (
                      <button
                        onClick={() => {
                          const full = meetings.find(m => m.id === a.meeting_id);
                          if (full) { setSelectedMeeting(full); setView('detail'); }
                        }}
                        style={{ fontSize: 12, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}
                      >Open hui →</button>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        );
      })()}

      {mainTab === 'decisions' && (
        <>
          {/* SEARCH + STATUS FILTER */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <input
              className="form-input"
              style={{ flex: 1, minWidth: 200, maxWidth: 320 }}
              placeholder="Search resolutions..."
              value={decisionSearch}
              onChange={e => setDecisionSearch(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['all', ...DECISION_REGISTER_STATUSES].map(s => (
                <button
                  key={s}
                  onClick={() => setDecisionStatusFilter(s)}
                  style={{
                    fontSize: 11, borderRadius: 20, padding: '5px 12px', cursor: 'pointer', fontWeight: 500,
                    background: decisionStatusFilter === s ? 'var(--brand)' : 'var(--surface2)',
                    color: decisionStatusFilter === s ? '#fff' : 'var(--text2)',
                    border: decisionStatusFilter === s ? '1px solid var(--brand)' : '1px solid var(--border)',
                  }}
                >
                  {s === 'all' ? 'All Statuses' : s}
                </button>
              ))}
            </div>
          </div>

          {/* DECISION LIST */}
          {loading ? (
            <div className="loading">Loading decisions...</div>
          ) : filteredDecisions.length === 0 ? (
            <div className="empty-state">
              <div className="emoji">📜</div>
              <div>{allResolutions.length === 0 ? 'No resolutions recorded yet' : 'No resolutions match your search'}</div>
            </div>
          ) : (
            filteredDecisions.map(r => {
              const isSelected = selectedResolution?.id === r.id;
              const mtg = r.meetings;
              const mtc = mtg ? (MEETING_TYPE_COLORS[mtg.meeting_type] || { bg: '#f5f5f5', color: '#333' }) : { bg: '#f5f5f5', color: '#333' };
              const sc = RESOLUTION_STATUS_COLORS[r.status] || { bg: '#f5f5f5', color: '#666' };
              return (
                <div key={r.id} className="panel" style={{ marginBottom: 10 }}>
                  <div
                    style={{ display: 'flex', alignItems: 'flex-start', gap: 12, cursor: 'pointer' }}
                    onClick={() => setSelectedResolution(isSelected ? null : r)}
                  >
                    <div style={{ width: 44, height: 44, borderRadius: 10, background: sc.bg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <div style={{ fontSize: 9, fontWeight: 700, color: sc.color, textTransform: 'uppercase', letterSpacing: '0.02em', textAlign: 'center', lineHeight: 1.2 }}>
                        {r.date_passed ? new Date(r.date_passed).toLocaleDateString('en-NZ', { month: 'short' }) : '—'}
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: sc.color, lineHeight: 1 }}>
                        {r.date_passed ? new Date(r.date_passed).getDate() : '—'}
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {r.resolution_number && (
                        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          {r.resolution_number}
                        </div>
                      )}
                      <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4 }}>{r.description}</div>
                      {mtg && (
                        <div style={{ fontSize: 12, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 10, borderRadius: 20, padding: '1px 8px', fontWeight: 600, background: mtc.bg, color: mtc.color }}>{mtg.meeting_type}</span>
                          <span>{mtg.title} · {fmt(mtg.meeting_date)}</span>
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                      <StatusBadge status={r.status} colors={RESOLUTION_STATUS_COLORS} />
                      <span style={{ fontSize: 18, color: 'var(--text3)', display: 'inline-block', transform: isSelected ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}>›</span>
                    </div>
                  </div>

                  {isSelected && (
                    <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 24px', fontSize: 13, marginBottom: 14 }}>
                        {r.resolution_number && (
                          <div><span style={{ color: 'var(--text3)', fontWeight: 500 }}>Resolution No.: </span>{r.resolution_number}</div>
                        )}
                        <div><span style={{ color: 'var(--text3)', fontWeight: 500 }}>Date Passed: </span>{fmt(r.date_passed)}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ color: 'var(--text3)', fontWeight: 500 }}>Status: </span>
                          <StatusBadge status={r.status} colors={RESOLUTION_STATUS_COLORS} />
                        </div>
                        {mtg && (
                          <div><span style={{ color: 'var(--text3)', fontWeight: 500 }}>Meeting: </span>{mtg.title}</div>
                        )}
                        {r.linked_document_id && (() => {
                          const linkedDoc = documents.find(d => d.id === r.linked_document_id);
                          return linkedDoc ? (
                            <div><span style={{ color: 'var(--text3)', fontWeight: 500 }}>Evidence: </span>📄 {linkedDoc.title}</div>
                          ) : null;
                        })()}
                      </div>
                      <div style={{ fontSize: 13, marginBottom: 12 }}>
                        <div style={{ color: 'var(--text3)', fontWeight: 500, marginBottom: 4 }}>Description</div>
                        <div style={{ lineHeight: 1.6 }}>{r.description}</div>
                      </div>
                      {r.notes && (
                        <div style={{ fontSize: 13, marginBottom: 12 }}>
                          <div style={{ color: 'var(--text3)', fontWeight: 500, marginBottom: 4 }}>Notes</div>
                          <div style={{ lineHeight: 1.6 }}>{r.notes}</div>
                        </div>
                      )}
                      {mtg && (
                        <button
                          onClick={() => {
                            const fullMeeting = meetings.find(m => m.id === mtg.id);
                            if (fullMeeting) { setSelectedMeeting(fullMeeting); setView('detail'); }
                          }}
                          style={{ fontSize: 12, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}
                        >
                          View Full Meeting →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </>
      )}
    </div>
  );
}
