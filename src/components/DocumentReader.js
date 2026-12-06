import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { groupByKind, saveSuggestion, flagExisting, loadExisting, KIND_LABELS, KIND_DEST } from '../lib/documentReader';

// Reads the typed text of one plan or strategy PDF and lists what a trustee may want to add.
// The AI only suggests: each item shows the words and page it came from, and nothing is saved
// until a trustee ticks it and presses Save.

const KIND_ICONS = { goal: '🎯', risk: '⚠️', asset: '🔧', grant: '💰' };

function describe(s) {
  if (s.kind === 'goal') return `${s.name}${s.description ? ': ' + s.description : ''}`;
  if (s.kind === 'risk') return s.description;
  if (s.kind === 'asset') return `${s.name}${s.notes ? ': ' + s.notes : ''}`;
  if (s.kind === 'grant') {
    return `${s.name === s.funder ? s.funder : s.name + ' (' + s.funder + ')'}${s.amount != null ? ', $' + Number(s.amount).toLocaleString('en-NZ') : ''}${s.deadline ? ', deadline ' + s.deadline : ''}`;
  }
  return '';
}

export default function DocumentReader({ doc, maraeName, requestConsent, canSave, onSaved, onClose }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [financeAsk, setFinanceAsk] = useState(false);
  const [result, setResult] = useState(null); // { suggestions, pages, message }
  const [ticked, setTicked] = useState({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState({});
  const [failed, setFailed] = useState({});

  async function run(acceptFinance = false) {
    const consented = await requestConsent();
    if (!consented) return;
    setLoading(true); setError(''); setFinanceAsk(false); setResult(null); setTicked({}); setDone({}); setFailed({});
    const { data, error: err } = await supabase.functions.invoke('extract-from-document', {
      body: { maraeName, documentId: doc.id, acceptFinance },
    });
    if (err) {
      const msg = await functionErrorMessage(err, 'Could not reach the AI service');
      setLoading(false);
      if (msg === 'finance_confirm') { setFinanceAsk(true); return; }
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) {
      setLoading(false);
      if (data.error === 'finance_confirm') { setFinanceAsk(true); return; }
      setError(data.error);
      return;
    }
    let existing = null;
    try { existing = await loadExisting(); } catch (e) { /* flags are a help, not a need */ }
    setLoading(false);
    setResult({
      suggestions: existing ? flagExisting(data.suggestions || [], existing) : (data.suggestions || []),
      pages: data.pages || null,
      message: data.message || '',
    });
  }

  const suggestions = result ? result.suggestions : null;
  const groups = suggestions ? groupByKind(suggestions) : [];
  const tickedItems = suggestions
    ? suggestions.map((s, i) => ({ ...s, _id: i })).filter(s => ticked[s._id] && !done[s._id])
    : [];

  async function saveTicked() {
    setSaving(true);
    const nextDone = { ...done };
    const nextFailed = {};
    for (const item of tickedItems) {
      const r = await saveSuggestion(item, doc);
      if (r.ok) nextDone[item._id] = true; else nextFailed[item._id] = r.message;
    }
    setDone(nextDone); setFailed(nextFailed); setSaving(false);
    setTicked(t => { const n = { ...t }; Object.keys(nextDone).forEach(k => { delete n[k]; }); return n; });
    if (onSaved) onSaved();
  }

  const noText = result && result.pages ? result.pages.total - result.pages.read : 0;

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !saving && onClose()}>
      <div className="modal" style={{ maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-title">🔎 Suggest items from this document</div>
        <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 4 }}>{doc.title}</div>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>
          The AI suggests. You tick what to keep. Nothing is saved until you press Save.
        </div>

        {!result && !financeAsk && (
          <>
            <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 0 }}>
              This sends all the typed text in this PDF to Anthropic's Claude service to find suggestions, so only use it on a document you are happy to send. It only runs when you press the button. Pictures and scanned pages are not read.
            </p>
            <button className="btn-primary" style={{ fontSize: 13 }} onClick={() => run(false)} disabled={loading}>
              {loading ? '⏳ Reading the document…' : '🔎 Read this document'}
            </button>
          </>
        )}

        {financeAsk && (
          <div className="alert" style={{ fontSize: 13 }}>
            This is a Finance document, so it may hold money figures. Reading it sends its text to the AI service. Read it anyway?
            <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
              <button className="btn-primary" style={{ fontSize: 13 }} onClick={() => run(true)}>Yes, read it</button>
              <button className="btn-secondary" style={{ fontSize: 13 }} onClick={() => setFinanceAsk(false)}>No</button>
            </div>
          </div>
        )}

        {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}

        {result && noText > 0 && (
          <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 10 }}>
            {noText} of {result.pages.total} page{result.pages.total === 1 ? '' : 's'} had no typed text (pictures or scans) and {noText === 1 ? 'was' : 'were'} not read.
          </div>
        )}
        {result && result.message && <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 10 }}>{result.message}</div>}

        {suggestions && suggestions.length === 0 && (
          <div style={{ fontSize: 13, color: 'var(--text2)' }}>
            Nothing to suggest from this document. That can mean it has little typed text, or nothing that fits.
          </div>
        )}

        {suggestions && suggestions.length > 0 && (
          <>
            {!canSave && (
              <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
                You can read the suggestions. Only an administrator can save them.
              </div>
            )}
            {groups.map(g => (
              <div key={g.kind} style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                  {KIND_ICONS[g.kind]} {KIND_LABELS[g.kind]} <span style={{ fontWeight: 400, color: 'var(--text3)' }}>→ {KIND_DEST[g.kind]}</span>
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
                      <span style={{ fontSize: 13, display: 'block' }}>{describe(s)}</span>
                      {s.kind === 'goal' && s.timing && (
                        <span style={{ fontSize: 12, color: 'var(--text3)', display: 'block' }}>Timing in the document: {s.timing} (no date is set)</span>
                      )}
                      {s.kind === 'risk' && (
                        <span style={{ fontSize: 12, color: 'var(--text3)', display: 'block' }}>
                          {s.category} · likelihood {s.likelihood}, consequence {s.consequence} (the AI's estimate, check it){s.controls ? ' · Controls: ' + s.controls : ''}
                        </span>
                      )}
                      <span style={{ fontSize: 12, color: 'var(--text3)', display: 'block', fontStyle: 'italic' }}>Page {s.page}: “{s.quote}”</span>
                      {s.exists && !done[s._id] && <span style={{ fontSize: 12, color: 'var(--warning, #a65a00)', fontWeight: 600, display: 'block' }}>May already be recorded</span>}
                      {done[s._id] && <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 600 }}>Saved to {KIND_DEST[s.kind]}</span>}
                      {failed[s._id] && <span style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>Could not save: {failed[s._id]}</span>}
                    </span>
                  </label>
                ))}
              </div>
            ))}
            <button className="btn-primary" style={{ fontSize: 13 }} onClick={saveTicked} disabled={!canSave || saving || tickedItems.length === 0}>
              {saving ? 'Saving…' : `Save ${tickedItems.length} ticked`}
            </button>
          </>
        )}

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={saving}>Close</button>
        </div>
      </div>
    </div>
  );
}
