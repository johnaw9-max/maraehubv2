import React, { useState, useEffect, useRef } from 'react';
import { usePersistedOpen } from '../lib/usePersistedOpen';
import { buildAskContext, buildAskSources } from '../lib/complianceCheck';
import { indexSources } from '../lib/itemSources';
import { AskSources } from './AskCompliance';
import { safeFileName } from '../lib/minutesHeader';
import SecretaryMinutes from './SecretaryMinutes';
import SecretaryGrant from './SecretaryGrant';
import SecretaryDoubles from './SecretaryDoubles';
import { isDoublesRequest } from '../lib/secretaryDoubles';
import { isGrantDraftRequest } from '../lib/grantDraft';
import { nextMeetingSnippet, looksLikeMinutes } from '../lib/secretaryMinutes';
import { supabase } from '../lib/supabase';
import { useAiDrafting } from '../lib/useAiDrafting';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { logAudit } from '../lib/audit';
import { MEETING_TYPES, DEFAULT_TYPE, todayNZ, draftRows, rowsToSave, pastedLines } from '../lib/secretaryDates';
import { resolveWho } from '../lib/secretaryPeople';
import { emailJobsGiven, jobEmailOn } from '../lib/jobEmail';
import { buildRoleList, DEFAULT_ROLES } from '../lib/roleDuties';
import { RECORD_JOBS, SECRETARY_JOB_SENTENCES, draftRecordRows, recordsToSave, nounFor } from '../lib/secretaryRecords';
import { draftTaskRows, taskChangesToSave, describeChange, stillPlainAndOpen, isActionJob, actionSync } from '../lib/secretaryTasks';
import { onTaskCompleted, parseSourceType, parseSourceId } from '../lib/taskSync';
import TaskProofPrompt from './TaskProofPrompt';

// Same switch as the Tasks screen: after a compliance job is closed, offer to add proof.
const TASK_COMPLETE_PROOF = process.env.REACT_APP_TASK_COMPLETE_PROOF === 'on';

// The Secretary is switched on per app with REACT_APP_AI_SECRETARY=on (the test app first).
// Its dates go on the Calendar as events, so the app's Calendar events switch must be on too.
export const AI_SECRETARY_ON = process.env.REACT_APP_AI_SECRETARY === 'on' && process.env.REACT_APP_CALENDAR_EVENTS === 'on';

const fmt = (ds) => {
  const [y, m, d] = ds.split('-').map(Number);
  if (!y || !m || !d) return ds;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// What the Secretary can do today. The screen reads this list, so a new job shows up in the
// "It can" lines and in the "could not tell" message without any other change.
export const SECRETARY_JOBS = SECRETARY_JOB_SENTENCES;

// A short single question ending in ? goes to the compliance answer box, not the paperwork reader.
export function isQuestion(t) {
  const q = String(t || '').trim();
  return q.length > 0 && q.length <= 500 && q.endsWith('?') && !q.includes('\n');
}

// One place for the secretary's work. Paste what you have; the Secretary works out the job, shows a
// draft, and a trustee ticks what is right. Nothing is saved until the trustee presses Add.
// Each job saves ONLY to the module it belongs to (dates to the Calendar, tasks to Tasks, and so on).
// Jobs are added one at a time, each tested first.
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

  const [howOpen, toggleHow] = usePersistedOpen('secretary_howto', true);
  const [text, setText] = useState('');
  const fileRef = useRef();
  const [dragOver, setDragOver] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [memo, setMemo] = useState('');          // the paste the last job came from, so its other jobs can be offered
  const [moreDone, setMoreDone] = useState([]);
  const [asIs, setAsIs] = useState(false);
  const [grantMode, setGrantMode] = useState(false);
  const [doublesMode, setDoublesMode] = useState(false);
  const [minutesMode, setMinutesMode] = useState(false); // rough hui notes -> draft minutes
  const [qa, setQa] = useState(null); // { answer, sources } for a compliance question
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState(null);       // null = nothing read yet
  const [existing, setExisting] = useState([]);
  const [skipped, setSkipped] = useState(0);
  const [unknown, setUnknown] = useState(false);
  const [defaultType, setDefaultType] = useState(DEFAULT_TYPE);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(null);     // { n, noun, where }, once saved
  const [recJob, setRecJob] = useState(null);    // a records job (contacts, grants...) when one is being reviewed
  const [recRows, setRecRows] = useState(null);
  const [recExisting, setRecExisting] = useState([]);
  const [people, setPeople] = useState([]);
  const [emailJobs, setEmailJobs] = useState(false); // off unless the trustee ticks it, same as AI-drafted actions in Minutes
  const [jobsNote, setJobsNote] = useState(''); // what was just added to Tasks, shown while the minutes step follows
  const [taskRows, setTaskRows] = useState(null);   // rows of a close-or-change review
  const [unmatched, setUnmatched] = useState([]);
  const [proofQueue, setProofQueue] = useState([]);

  function startAgain() {
    setText(''); setRows(null); setRecRows(null); setRecJob(null); setTaskRows(null); setUnmatched([]); setSkipped(0); setUnknown(false); setError(''); setAdded(null); setMinutesMode(false); setMemo(''); setMoreDone([]); setAsIs(false); setGrantMode(false); setDoublesMode(false); setJobsNote('');
  }

  // An uploaded PDF, Word or text file: its typed text is read on the server (the same reader the Minutes drop-in uses)
  // and put in the box so the trustee can see and fix it. The file itself is not kept.
  async function readFile(file) {
    if (!file) return;
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) { setError('Only PDF, Word (.docx) and text files can be read. You can paste the text instead.'); return; }
    const consented = await requestConsent();
    if (!consented) return;
    setFileBusy(true); setError(''); setUnknown(false); setQa(null);
    const path = `attachments/secretary-${Date.now()}-${safeFileName(file.name)}`;
    const { error: upErr } = await supabase.storage.from('meeting-attachments').upload(path, file);
    if (upErr) { setFileBusy(false); setError(`The file could not be uploaded${upErr.message ? ' (' + upErr.message + ')' : ''}. Please try again.`); return; }
    const { data, error: err } = await supabase.functions.invoke('read-minutes-header', { body: { maraeName, path, fileName: file.name } });
    await supabase.storage.from('meeting-attachments').remove([path]);
    setFileBusy(false);
    if (err) {
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setError(data.error); return; }
    setText(data?.minutes || '');
  }

  async function read(overrideText, mode) {
    const txt = typeof overrideText === 'string' ? overrideText : text;
    if (!txt.trim()) { setError('Paste something first.'); return; }
    // Finding doubled jobs uses no AI and sends nothing anywhere, so it needs no consent step.
    if (!mode && isDoublesRequest(txt)) { setAdded(null); setDoublesMode(true); return; }
    const consented = await requestConsent();
    if (!consented) return;
    setLoading(true); setError(''); setUnknown(false); setAdded(null); setQa(null);
    if (typeof overrideText !== 'string') { setMemo(txt); setMoreDone([]); }
    if (!mode && isGrantDraftRequest(txt)) { setLoading(false); setGrantMode(true); return; }
    if (!mode && isQuestion(txt)) {
      // A question: answered from the marae's own compliance items and their sources, the same way as the Ask box on Compliance.
      const [itemsRes, srcRes] = await Promise.all([
        supabase.from('compliance_items').select('*'),
        supabase.from('legal_sources').select('key, name, provisions_read, version_and_date_read, status, url, notes, checked_on'),
      ]);
      const items = itemsRes.data || [];
      const sourcesByKey = indexSources(srcRes && !srcRes.error ? srcRes.data : []);
      const { data: qd, error: qerr } = await supabase.functions.invoke('ask-compliance', { body: { question: txt.trim(), context: buildAskContext(items, sourcesByKey) } });
      setLoading(false);
      if (qerr) {
        const msg = await functionErrorMessage(qerr, 'Could not reach the AI service');
        setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
        return;
      }
      if (qd?.error) { setError(qd.error); return; }
      setQa({ answer: qd?.answer || '', sources: buildAskSources(qd?.items, items, sourcesByKey) });
      return;
    }
    const { data, error: err } = await supabase.functions.invoke('secretary-read', { body: { maraeName, text: txt, ...(mode ? { mode } : (looksLikeMinutes(txt) ? { mode: 'minutes_tasks' } : {})) } });
    if (err) {
      setLoading(false);
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setLoading(false); setError(data.error); return; }
    if (data?.job === 'task_changes') {
      setLoading(false);
      setSkipped(data.skipped || 0);
      setUnmatched(data.unmatched || []);
      setTaskRows(draftTaskRows(data.items || []));
      return;
    }
    if (RECORD_JOBS[data?.job]) {
      // A records job: what is already in that job's own table is read so nothing is added twice.
      const spec = RECORD_JOBS[data.job];
      const { data: have } = await supabase.from(spec.table).select(spec.existingSelect);
      setLoading(false);
      setRecExisting(have || []);
      setSkipped(data.skipped || 0);
      setRecJob(data.job);
      let drafted = draftRecordRows(data.job, data.items || [], have || []);
      if (data.job === 'tasks') {
        // Who is matched to a real person only when exactly one fits; otherwise the trustee picks.
        const ppl = await loadPeople();
        setPeople(ppl);
        drafted = resolveWho(drafted, ppl, await loadRoles());
      }
      setRecRows(drafted);
      return;
    }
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

  // Trustees and community contacts, with the notes line that can list short names ("Also known as: CM").
  // The marae's roles (Role Setup). If they cannot be read, the three office roles are used.
  async function loadRoles() {
    try {
      const { data, error } = await supabase.from('role_configs').select('role_key, label, is_active');
      if (error || !data) return DEFAULT_ROLES;
      return buildRoleList(data.filter((r) => r.is_active));
    } catch (_e) { return DEFAULT_ROLES; }
  }

  async function loadPeople() {
    try {
      const [{ data: a, error: ea }, { data: b, error: eb }] = await Promise.all([
        supabase.from('profiles').select('full_name, role, notes'),
        supabase.from('contacts').select('full_name, role, notes'),
      ]);
      const all = [...(ea ? [] : a || []), ...(eb ? [] : b || [])].filter((x) => x && x.full_name);
      // The title says which role a trustee holds. Best effort: if it cannot be read, names still match.
      let titles = [];
      try {
        const t = await supabase.from('profiles').select('full_name, title').eq('role', 'trustee');
        titles = t.error ? [] : t.data || [];
      } catch (_e) { titles = []; }
      return all.map((x) => { const t = titles.find((y) => y.full_name === x.full_name); return t && t.title ? { ...x, title: t.title } : x; });
    } catch (_e) { return []; }
  }

  const setRow = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const setRec = (id, key, value) => setRecRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...(key === 'tick' ? { tick: value } : { fields: { ...r.fields, [key]: value } }) } : r)));
  const toSave = rows ? rowsToSave(rows, defaultType, existing) : [];
  const recToSave = recRows ? recordsToSave(recJob, recRows, recExisting) : [];
  const taskToSave = taskRows ? taskChangesToSave(taskRows) : [];
  const setTaskTick = (id, tick) => setTaskRows((rs) => rs.map((r) => (r.id === id ? { ...r, tick } : r)));

  // Each change is checked again just before it is saved, so a job that was closed or changed
  // since it was read is left alone. Finishing a job uses the same hook as the Tasks screen.
  async function changeTasks() {
    if (!taskToSave.length) return;
    setSaving(true); setError('');
    let done = 0; let left = 0; const proofs = [];
    for (const c of taskToSave) {
      const { data: fresh } = await supabase.from('tasks').select('*').eq('id', c.taskId).single();
      if (!stillPlainAndOpen(fresh, c.update.status === 'completed', c.update)) { left++; continue; }
      // A minutes job has a minutes action behind it: that is changed first, so the two always agree.
      let update = c.update;
      const sourceId = parseSourceId(fresh.description);
      if (c.update.status !== 'completed' && isActionJob(fresh) && sourceId) {
        const sync = actionSync(fresh, c.update);
        update = sync.patch;
        if (Object.keys(sync.action).length) {
          const { error: aErr } = await supabase.from('meeting_actions').update(sync.action).eq('id', sourceId);
          if (aErr) { left++; continue; }
        }
      }
      const { error: err } = await supabase.from('tasks').update(update).eq('id', c.taskId).in('status', ['open', 'in-progress']);
      if (err) { left++; continue; }
      if (c.update.status === 'completed') {
        await onTaskCompleted({ ...fresh, ...c.update });
        if (TASK_COMPLETE_PROOF && parseSourceType(fresh.description) === 'compliance' && parseSourceId(fresh.description)) {
          proofs.push({ itemId: parseSourceId(fresh.description), itemName: String(fresh.title || '').replace(/^(OVERDUE|UPCOMING): /, '') });
        }
      }
      logAudit({
        entityId, action: 'update', resourceType: 'task', resourceId: c.taskId,
        resourceName: `${c.update.status === 'completed' ? 'Closed' : 'Changed'} by the Secretary: ${c.title}`,
        metadata: { source: 'secretary', job: 'task_changes', before: { status: fresh.status, assigned_to: fresh.assigned_to, due_date: fresh.due_date, priority: fresh.priority }, changes: c.changes },
      });
      done++;
    }
    setSaving(false);
    if (proofs.length) setProofQueue(proofs);
    if (done === 0) { setError('Nothing was changed. Those jobs may have been closed or changed already.'); return; }
    setAdded({ text: `Changed ${done} ${done === 1 ? 'job' : 'jobs'} on Tasks.${left ? ` ${left} could not be changed because they had already changed.` : ''}` });
    setTaskRows(null);
  }

  async function addRecords() {
    if (!recToSave.length) return;
    const spec = RECORD_JOBS[recJob];
    setSaving(true); setError('');
    const { error: err } = await supabase.from(spec.table).insert(recToSave);
    if (err) { setSaving(false); setError(err.message || 'Could not add them.'); return; }
    if (recJob === 'tasks' && emailJobs && jobEmailOn()) emailJobsGiven(recToSave.filter((j) => j.assigned_to));
    logAudit({
      entityId, action: 'create', resourceType: spec.resourceType,
      resourceName: `${recToSave.length} ${nounFor(recJob, recToSave.length)} added by the Secretary`,
      metadata: { source: 'secretary', job: recJob, count: recToSave.length },
    });
    setSaving(false); setRecRows(null);
    const done = { n: recToSave.length, noun: nounFor(recJob, recToSave.length), where: spec.where };
    // Jobs from pasted minutes: go straight on to saving the minutes (the hui is picked by the date written).
    if (recJob === 'tasks' && looksLikeMinutes(memo) && !moreDone.includes('minutes')) {
      setJobsNote(`Added ${done.n} ${done.noun} to ${done.where}.`);
      setMoreDone((d) => [...d, 'minutes']); setAsIs(true); setText(memo); setAdded(null); setMinutesMode(true);
      return;
    }
    setAdded(done);
  }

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
    setSaving(false); setAdded({ n: toSave.length, noun: toSave.length === 1 ? 'date' : 'dates', where: 'the Calendar' }); setRows(null);
  }

  return (
    <div>
      <ConsentModal />
      {proofQueue[0] && <TaskProofPrompt itemId={proofQueue[0].itemId} itemName={proofQueue[0].itemName} onClose={() => setProofQueue((q) => q.slice(1))} />}
      <div className="panel" style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Secretary</div>

        {doublesMode ? (
          <SecretaryDoubles entityId={entityId} onBack={() => setDoublesMode(false)} onDone={(a) => { setDoublesMode(false); setAdded(a); }} />
        ) : grantMode ? (
          <SecretaryGrant maraeName={maraeName} request={text} requestConsent={requestConsent} onBack={() => setGrantMode(false)} />
        ) : minutesMode && added === null ? (
          <>
            {jobsNote && <div className="alert alert-success" data-testid="secretary-jobs-note">{jobsNote} Now the minutes.</div>}
            <SecretaryMinutes
              maraeName={maraeName} entityId={entityId} notes={text} requestConsent={requestConsent} asIs={asIs}
              onBack={() => { setMinutesMode(false); setAsIs(false); setAdded(jobsNote ? { text: jobsNote } : null); setJobsNote(''); }}
              onDone={(a) => { setMinutesMode(false); setAsIs(false); setAdded(jobsNote ? { ...a, text: `${jobsNote} ${a.text || `Added ${a.n} ${a.noun} to ${a.where}.`}` } : a); setJobsNote(''); }}
            />
          </>
        ) : added !== null ? (
          <>
            <div className="alert alert-success" data-testid="secretary-done">
              {added.text || `Added ${added.n} ${added.noun} to ${added.where}.`}
            </div>
            {(() => {
              const next = !moreDone.includes('next') ? nextMeetingSnippet(memo) : null;
              const mins = !moreDone.includes('minutes') && looksLikeMinutes(memo);
              if (!next && !mins) return null;
              return (
                <div style={{ marginTop: 12, fontSize: 13 }} data-testid="secretary-more">
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>More in what you pasted</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {next && (
                      <button className="btn-secondary" style={{ fontSize: 13 }} data-testid="secretary-more-next"
                        onClick={() => { setMoreDone((d) => [...d, 'next']); setText(next); read(next); }}>
                        Add the next meeting to the Calendar
                      </button>
                    )}
                    {mins && (
                      <button className="btn-secondary" style={{ fontSize: 13 }} data-testid="secretary-more-minutes"
                        onClick={() => { setMoreDone((d) => [...d, 'minutes']); setAsIs(true); setText(memo); setAdded(null); setMinutesMode(true); }}>
                        Save these as the minutes of a hui
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
            <button className="btn-primary" style={{ fontSize: 13, marginTop: 12 }} onClick={startAgain}>Paste more</button>
          </>
        ) : rows === null && recRows === null && taskRows === null ? (
          <>
            <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 16px', marginBottom: 12 }}>
              <button type="button" data-testid="secretary-howto-toggle" aria-expanded={howOpen} onClick={toggleHow}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0, font: 'inherit', color: 'inherit' }}>
                <strong style={{ fontSize: 14 }}>ℹ️ How this works</strong>
                <span aria-hidden="true" style={{ fontSize: 14, color: 'var(--text3)' }}>{howOpen ? '▲ Hide' : '▼ Show'}</span>
              </button>
              {howOpen && (
                <div style={{ marginTop: 8 }}>
                  <p style={{ fontSize: 13, color: 'var(--text1)', fontWeight: 600, marginTop: 0 }} data-testid="secretary-purpose">
                    This is so you can do many jobs in one place. Paste or type what you need, and the Secretary sets it up for you to check.
                  </p>
                  <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 0 }}>
                    Paste the original document or list. The Secretary only uses what is written there, so nothing is made up. To close or change a job, just type what you want. Nothing is saved until you tick it and press the button.
                  </p>
                  <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 10 }} data-testid="secretary-can">
                    <div><strong>It can:</strong></div>
                    <ul style={{ margin: '2px 0 4px 18px', padding: 0 }}>
                      {SECRETARY_JOBS.map((j) => <li key={j}>{j}</li>)}
                    </ul>
                    <div><strong>It can't yet:</strong> read anything else. More jobs are coming.</div>
                    <div><strong>It never:</strong> deletes anything, sends anything, or changes anything you did not tick.</div>
                  </div>
                </div>
              )}
            </div>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 0 }}>
              What you paste or upload is sent to Anthropic's Claude service. A file is not kept. Do not paste private whānau or money details.
            </p>
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); readFile(e.dataTransfer.files && e.dataTransfer.files[0]); }}
              style={{ outline: dragOver ? '2px dashed var(--brand)' : 'none', borderRadius: 8 }}
            >
              <textarea className="form-input" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste here, or upload a file" data-testid="secretary-text" />
            </div>
            <div style={{ marginTop: 8 }}>
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" style={{ display: 'none' }} data-testid="secretary-file" onChange={(e) => { readFile(e.target.files && e.target.files[0]); e.target.value = ''; }} />
              <button type="button" className="btn-secondary" style={{ fontSize: 13 }} onClick={() => fileRef.current && fileRef.current.click()} disabled={fileBusy} data-testid="secretary-upload">
                {fileBusy ? '⏳ Reading the file…' : '📎 Upload a file'}
              </button>
              <span style={{ fontSize: 12, color: 'var(--text3)', marginLeft: 8 }}>PDF, Word or text. You can also drop a file on the box.</span>
            </div>
            {unknown && (
              <div className="alert alert-error" style={{ marginTop: 10 }} data-testid="secretary-unknown">
                I could not tell what this is. For now, the Secretary can: {SECRETARY_JOBS.join('; ')}.
                <div style={{ marginTop: 8 }}>
                  <button className="btn-secondary" style={{ fontSize: 13 }} onClick={() => { setAsIs(false); setMinutesMode(true); }} data-testid="secretary-minutes-start">These are rough notes from a hui: draft the minutes</button>
                </div>
              </div>
            )}
            {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
            {qa && (
              <div style={{ marginTop: 12 }} data-testid="secretary-answer">
                <div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{qa.answer}</div>
                <AskSources sources={qa.sources} />
                <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text2)' }}>Draft for the trustees to decide. Nothing was saved.</div>
              </div>
            )}
            <div style={{ marginTop: 12 }}>
              <button className="btn-primary" style={{ fontSize: 13 }} onClick={() => read()} disabled={loading} data-testid="secretary-read">
                {loading ? (isQuestion(text) ? '⏳ Asking…' : '⏳ Reading…') : (isQuestion(text) ? 'Ask' : 'Read it')}
              </button>
            </div>
          </>
        ) : taskRows !== null ? (
          <TaskChangesReview
            rows={taskRows} unmatched={unmatched} skipped={skipped} saving={saving} error={error} text={text}
            count={taskToSave.length} onTick={setTaskTick} onApply={changeTasks} onStartAgain={startAgain}
          />
        ) : recRows !== null ? (
          <RecordsReview
            people={people}
            job={recJob} rows={recRows} text={text} skipped={skipped} saving={saving} error={error}
            count={recToSave.length} setRec={setRec} onAdd={addRecords} onStartAgain={startAgain}
            emailJobs={emailJobs} setEmailJobs={setEmailJobs}
          />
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

// Review step for a records job: what was pasted beside the draft, each draft row ticked or not.
function RecordsReview({ job, rows, text, skipped, saving, error, count, setRec, onAdd, onStartAgain, people = [], emailJobs = false, setEmailJobs = () => {} }) {
  const spec = RECORD_JOBS[job];
  return (
    <>
      <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
        <strong>Draft by AI. Check each one.</strong>{' '}
        {rows.length === 0 ? `I found no ${spec.noun[1]}.` : `I found ${rows.length} ${nounFor(job, rows.length)}.`}
        {skipped > 0 && ` ${skipped} could not be read. Add those by hand.`}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start' }}>
        <div data-testid="secretary-original">
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>What you pasted</div>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px', maxHeight: 460, overflowY: 'auto' }}>
            {pastedLines(text, rows).map((l) => (
              <div key={l.id} data-testid="secretary-line" data-picked={l.picked ? 'yes' : 'no'} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13, color: l.picked ? 'inherit' : 'var(--text3)' }}>
                <span aria-hidden="true" style={{ width: 16 }}>{l.picked ? '✓' : '·'}</span>
                <span style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{l.line}</span>
                {!l.picked && <span style={{ fontSize: 11 }}>Nothing picked up</span>}
              </div>
            ))}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Draft by AI</div>
          {rows.map((r) => (
            <div key={r.id} data-testid="secretary-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0', borderTop: '1px solid var(--border)', opacity: r.exists ? 0.6 : 1 }}>
              <input type="checkbox" checked={r.tick} onChange={(e) => setRec(r.id, 'tick', e.target.checked)} aria-label={`Add ${nounFor(job, 1)}`} style={{ marginTop: 10 }} />
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {spec.fields.map((f) => (job === 'tasks' && f.key === 'assigned_to' && people.length > 0 ? (
                    <select key={f.key} className="form-input" style={{ width: 'auto' }} value={r.fields[f.key] || ''} onChange={(e) => setRec(r.id, f.key, e.target.value)} aria-label={f.label}>
                      <option value="">{f.label}</option>
                      {r.fields[f.key] && !people.some((x) => x.full_name === r.fields[f.key]) && <option value={r.fields[f.key]}>{r.fields[f.key]}</option>}
                      {people.map((x) => <option key={x.full_name} value={x.full_name}>{x.full_name}</option>)}
                    </select>
                  ) : f.type === 'select' ? (
                    <select key={f.key} className="form-input" style={{ width: 'auto' }} value={r.fields[f.key] || ''} onChange={(e) => setRec(r.id, f.key, e.target.value)} aria-label={f.label}>
                      <option value="">{f.required ? `Choose: ${f.label}` : f.label}</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input key={f.key} type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'} className="form-input"
                      style={f.type === 'date' || f.type === 'number' ? { width: 'auto' } : { flex: 1, minWidth: 140 }}
                      value={r.fields[f.key] ?? ''} onChange={(e) => setRec(r.id, f.key, e.target.value)}
                      placeholder={f.label} aria-label={f.label} />
                  )))}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
                  {r.quote && <span data-testid="secretary-quote">You wrote: “{r.quote}”</span>}
                  {(r.exists || r.existsLabel) && ` · ${r.existsLabel || 'Already added'}`}
                  {r.notes.map((n) => ` · ${n}`)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
      {job === 'tasks' && jobEmailOn() && rows.length > 0 && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 14 }}>
          <input type="checkbox" checked={emailJobs} onChange={(e) => setEmailJobs(e.target.checked)} data-testid="secretary-email-jobs" />
          Email each person their jobs (one email each)
        </label>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {rows.length > 0 && (
          <button className="btn-primary" style={{ fontSize: 13 }} onClick={onAdd} disabled={saving || count === 0} data-testid="secretary-add">
            {saving ? 'Adding…' : `Add ${count} to ${spec.where}`}
          </button>
        )}
        <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onStartAgain} disabled={saving}>Start again</button>
      </div>
    </>
  );
}

// Review step for closing or changing jobs: the job it found, what it will change, and your own words.
function TaskChangesReview({ rows, unmatched, skipped, saving, error, text, count, onTick, onApply, onStartAgain }) {
  const nowLine = (c) => [c.status === 'in-progress' ? 'In progress' : 'Open', c.due_date ? `by ${fmt(c.due_date)}` : null, c.assigned_to || null, c.priority || null].filter(Boolean).join(' · ');
  return (
    <>
      <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
        <strong>Draft by AI. Check each one.</strong>{' '}
        {rows.length === 0 ? 'I found no job to change.' : `I found ${rows.length} ${rows.length === 1 ? 'job' : 'jobs'} to change.`}
        {skipped > 0 && ` ${skipped} could not be used.`}
      </div>
      <div style={{ fontSize: 13, marginBottom: 10 }} data-testid="secretary-original">
        <div style={{ fontWeight: 600, marginBottom: 4 }}>What you wrote</div>
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }}>{text}</div>
      </div>
      {rows.map((r) => (
        <div key={r.id} data-testid="secretary-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0', borderTop: '1px solid var(--border)', opacity: r.linked ? 0.6 : 1 }}>
          <input type="checkbox" checked={r.tick} disabled={r.linked} onChange={(e) => onTick(r.id, e.target.checked)} aria-label={`Change ${r.title}`} style={{ marginTop: 4 }} />
          <div style={{ flex: 1, fontSize: 13 }}>
            <div style={{ fontWeight: 600 }}>{r.title}</div>
            <div style={{ color: 'var(--text3)' }}>Now: {nowLine(r.current)}</div>
            <div data-testid="secretary-change">{r.linked ? 'Not changed here.' : <>Change: <strong>{describeChange(r.changes, fmt)}</strong></>}</div>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
              {r.quote && <span data-testid="secretary-quote">You wrote: “{r.quote}”</span>}
              {r.linked && ' · This job comes from another part of the app. Here you can close it or change its priority. Change its date or person where it comes from.'}
              {r.notes.map((n) => ` · ${n}`)}
            </div>
          </div>
        </div>
      ))}
      {unmatched.map((u, i) => (
        <div key={i} data-testid="secretary-unmatched" style={{ fontSize: 13, padding: '8px 0', borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
          {u.why === 'several' ? 'More than one job fits' : 'I could not find that job'}: “{u.quote}”. Change it on the Tasks screen.
        </div>
      ))}
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {rows.length > 0 && (
          <button className="btn-primary" style={{ fontSize: 13 }} onClick={onApply} disabled={saving || count === 0} data-testid="secretary-add">
            {saving ? 'Changing…' : `Change ${count} on Tasks`}
          </button>
        )}
        <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onStartAgain} disabled={saving}>Start again</button>
      </div>
    </>
  );
}
