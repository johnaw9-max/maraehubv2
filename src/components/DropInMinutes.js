import React, { useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { safeFileName } from '../lib/minutesHeader';
import { usePersistedOpen } from '../lib/usePersistedOpen';

// "Drop in minutes": paste the minutes and the app reads the heading to suggest the title,
// date and who was there. The trustee then checks them on the normal meeting form; nothing
// is saved until they press Add Meeting. Not for financial documents.
export default function DropInMinutes({ maraeName, requestConsent, onRead, onClose }) {
  const [minutes, setMinutes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef();
  const [helpOpen, toggleHelp] = usePersistedOpen('dropin_help', true);

  // A dropped or chosen file is stored with the meeting, then read on the server.
  async function readFile(file) {
    if (!file) return;
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) { setError('Only PDF, Word (.docx) and text files can be read. You can paste the minutes instead.'); return; }
    const consented = await requestConsent();
    if (!consented) return;
    setLoading(true); setError('');
    const path = `attachments/${Date.now()}-${safeFileName(file.name)}`;
    const { error: upErr } = await supabase.storage.from('meeting-attachments').upload(path, file);
    if (upErr) { setLoading(false); setError(`The file could not be uploaded${upErr.message ? ' (' + upErr.message + ')' : ''}. Please try again.`); return; }
    const { data, error: err } = await supabase.functions.invoke('read-minutes-header', {
      body: { maraeName, path, fileName: file.name },
    });
    setLoading(false);
    const fail = async (msg) => {
      await supabase.storage.from('meeting-attachments').remove([path]);
      setError(msg);
    };
    if (err) {
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      await fail(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { await fail(data.error); return; }
    onRead(data.minutes || '', data.details || {}, { path, name: file.name });
  }

  async function read() {
    if (!minutes.trim()) { setError('Paste the minutes first.'); return; }
    const consented = await requestConsent();
    if (!consented) return;
    setLoading(true); setError('');
    const { data, error: err } = await supabase.functions.invoke('read-minutes-header', {
      body: { maraeName, minutes },
    });
    setLoading(false);
    if (err) {
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setError(data.error); return; }
    onRead(minutes, data.details || {}, null);
  }

  return (
    <div className="panel" style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600 }}>Drop in minutes</div>
        <button type="button" data-testid="dropin-help-toggle" aria-expanded={helpOpen} aria-label="How Drop in minutes works" title="How this works" onClick={toggleHelp}
          style={{ width: 24, height: 24, borderRadius: '50%', border: '1px solid var(--border)', background: helpOpen ? 'var(--brand)' : 'var(--surface2)', color: helpOpen ? '#fff' : 'inherit', cursor: 'pointer', fontSize: 13, fontWeight: 700, lineHeight: 1, padding: 0 }}>?</button>
      </div>
      {helpOpen && (
        <div data-testid="dropin-help" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 16px', marginBottom: 12, fontSize: 13, lineHeight: 1.55 }}>
          <strong>How this works</strong>
          <ol style={{ margin: '6px 0 6px 18px', padding: 0 }}>
            <li>Drop in the minutes file (PDF, Word or text), or paste the minutes.</li>
            <li>MaraeHub fills in the title, date and who was there. You check them and press Add Meeting.</li>
            <li>Then it reads the minutes and sorts what it finds into jobs, risks, decisions, assets and grants.</li>
            <li>You tick the ones to keep and press Save. Jobs go to the Task Board, risks to the Risk Register and decisions to this meeting's Resolutions.</li>
          </ol>
          It only suggests. Nothing is kept until you tick it and press Save, and only administrator trustees can save.
        </div>
      )}
      <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 0 }}>
        Drop in the minutes file, or paste the minutes. MaraeHub reads the top of them to fill in the title, date and who was there. You check it, then it can suggest the jobs, risks and decisions. Nothing is saved until you press Add Meeting.
      </p>
      <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 0 }}>
        Not for financial documents. The top of the minutes is sent to Anthropic's Claude service to read the details, and only when you drop in a file or press the button.
      </p>
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); readFile(e.dataTransfer.files && e.dataTransfer.files[0]); }}
        onClick={() => !loading && fileRef.current && fileRef.current.click()}
        style={{ border: `2px dashed ${dragOver ? 'var(--brand)' : 'var(--border)'}`, borderRadius: 10, padding: '22px 16px', textAlign: 'center', cursor: loading ? 'default' : 'pointer', marginBottom: 14, background: dragOver ? 'var(--surface2)' : 'transparent' }}
      >
        <div style={{ fontSize: 14, fontWeight: 600 }}>{loading ? '⏳ Reading the file…' : '📄 Drop the minutes file here, or click to choose it'}</div>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>PDF, Word (.docx) or text. A scanned picture can not be read. The file is kept with the meeting.</div>
        <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" style={{ display: 'none' }} onChange={e => { readFile(e.target.files && e.target.files[0]); e.target.value = ''; }} />
      </div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>Or paste the minutes:</div>
      <textarea className="form-input" rows={8} value={minutes} onChange={e => setMinutes(e.target.value)} placeholder="Paste the minutes here" />
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn-primary" style={{ fontSize: 13 }} onClick={read} disabled={loading}>
          {loading ? '⏳ Reading…' : 'Read the details'}
        </button>
        <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onClose} disabled={loading}>Cancel</button>
      </div>
    </div>
  );
}
