import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { buildGrantDraftContext, pickGrantByWords } from '../lib/grantDraft';
import { renderReportText } from '../lib/renderReportText';

// Secretary job: draft a grant application. Uses the existing generate-grant-draft function and the same facts
// the Grants screen uses. A trustee must choose the grant AND the goal it is for; the AI never picks either.
// Nothing is saved: the draft is for the trustee to copy, check and fill in.
export default function SecretaryGrant({ maraeName, request, requestConsent, onBack }) {
  const [grants, setGrants] = useState(null);
  const [goals, setGoals] = useState([]);
  const [settings, setSettings] = useState(null);
  const [grantId, setGrantId] = useState('');
  const [goalId, setGoalId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from('grants').select('*').order('created_at', { ascending: false }),
      supabase.from('goals').select('id, name, description, status, focus_area, related_module, target_date'),
      supabase.from('marae_settings').select('id, marae_name, location, iwi, hapu').maybeSingle(),
    ]).then(([g, go, ms]) => {
      const list = g.data || [];
      setGrants(list);
      setGoals((go.data || []).filter((x) => x.status !== 'completed'));
      setSettings(ms.data || null);
      const hit = pickGrantByWords(request, list);
      if (hit) setGrantId(hit.id);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const grant = (grants || []).find((g) => g.id === grantId);
  const goal = goals.find((x) => x.id === goalId);

  async function makeDraft() {
    if (!grant || !goal || loading) return;
    if (!(await requestConsent())) return;
    setLoading(true); setError(''); setDraft('');
    const { data, error: err } = await supabase.functions.invoke('generate-grant-draft', {
      body: { maraeName: settings?.marae_name || maraeName || 'this marae', context: buildGrantDraftContext(grant, goal, settings) },
    });
    setLoading(false);
    if (err) {
      const msg = await functionErrorMessage(err, 'Could not reach AI service');
      setError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setError(data.error); return; }
    setDraft(data?.draft || '');
  }

  function copy() {
    if (navigator.clipboard) navigator.clipboard.writeText(draft).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  }

  return (
    <div data-testid="secretary-grant">
      <div className="alert" style={{ marginBottom: 12, fontSize: 13 }}>
        <strong>Draft a funding application.</strong> Choose the grant, and the goal it is for. The draft only uses what is recorded on them. Nothing is saved: copy it when you are happy.
      </div>
      {grants === null ? <div style={{ fontSize: 13 }}>Loading…</div> : grants.length === 0 ? (
        <div className="alert alert-error" style={{ fontSize: 13 }}>There are no grants on the Grants screen yet. Add the grant first, then ask again.</div>
      ) : (
        <>
          <select className="form-input" aria-label="Which grant" value={grantId} onChange={(e) => setGrantId(e.target.value)} data-testid="secretary-grant-pick">
            <option value="">Choose the grant</option>
            {grants.map((g) => <option key={g.id} value={g.id}>{g.name}{g.funder ? ` · ${g.funder}` : ''}</option>)}
          </select>
          <select className="form-input" style={{ marginTop: 8 }} aria-label="Which goal" value={goalId} onChange={(e) => setGoalId(e.target.value)} data-testid="secretary-goal-pick">
            <option value="">Choose the goal this application is for</option>
            {goals.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </>
      )}
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
      {draft && (
        <div style={{ marginTop: 12 }} data-testid="secretary-grant-draft">
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--warning)', background: '#fdf0dc', borderRadius: 6, padding: '8px 10px', marginBottom: 10 }}>
            ⚠ Unverified AI draft — check every fact and fill every bracketed placeholder before use.
          </div>
          <div style={{ fontSize: 14, lineHeight: 1.7 }}>{renderReportText(draft)}</div>
        </div>
      )}
      <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
        <button className="btn-primary" style={{ fontSize: 13 }} onClick={makeDraft} disabled={!grant || !goal || loading} data-testid="secretary-grant-draft-btn">
          {loading ? '⏳ Drafting…' : (draft ? 'Draft again' : 'Draft the application')}
        </button>
        {draft && <button className="btn-secondary" style={{ fontSize: 13 }} onClick={copy}>{copied ? 'Copied!' : 'Copy'}</button>}
        <button className="btn-secondary" style={{ fontSize: 13 }} onClick={onBack}>Back</button>
      </div>
    </div>
  );
}
