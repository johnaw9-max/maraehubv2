import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/functionErrorMessage';

// "Drop in minutes": paste the minutes and the app reads the heading to suggest the title,
// date and who was there. The trustee then checks them on the normal meeting form; nothing
// is saved until they press Add Meeting. Not for financial documents.
export default function DropInMinutes({ maraeName, requestConsent, onRead, onClose }) {
  const [minutes, setMinutes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
    onRead(minutes, data.details || {});
  }

  return (
    <div className="panel" style={{ marginBottom: 20 }}>
      <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Drop in minutes</div>
      <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 0 }}>
        Paste the minutes below. MaraeHub reads the top of them to fill in the title, date and who was there. You check it, then it can suggest the jobs, risks and decisions. Nothing is saved until you press Add Meeting.
      </p>
      <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 0 }}>
        Not for financial documents. The top of the minutes is sent to Anthropic's Claude service to read the details, and only when you press the button.
      </p>
      <textarea className="form-input" rows={10} value={minutes} onChange={e => setMinutes(e.target.value)} placeholder="Paste the minutes here" />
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
