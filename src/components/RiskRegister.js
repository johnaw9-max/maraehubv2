import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import useProfiles from '../lib/useProfiles';
import { ensureTask, closeLinkedTask } from '../lib/taskSync';
import { getUrgencyStatus, compareByUrgency, URGENCY_ORDER } from '../lib/urgencyStatus';
import { useSortPreference } from '../lib/useSortPreference';
import SortSelect from './SortSelect';
import ViewToggle from './ViewToggle';
import ListRow, { LIST_ROW_RESPONSIVE_CSS } from './ListRow';
import { calcRating } from '../lib/riskRating';
import SourceHuiLink from './SourceHuiLink';
import SearchBox from './SearchBox';
import { usePersistedOpen } from '../lib/usePersistedOpen';
import { logAudit } from '../lib/audit';
import { matchesQuery } from '../lib/listSearch';

const CATEGORIES   = ['Health & Safety', 'Financial', 'Governance', 'Environmental', 'Reputational'];
const LIKELIHOODS  = ['Low', 'Medium', 'High'];
const CONSEQUENCES = ['Low', 'Medium', 'High'];
const STATUSES     = ['Open', 'Being Managed', 'Closed'];

const RATING_PILL = {
  High:   { bg: '#faeae7', color: '#a63020', border: '1px solid #f0b8b0' },
  Medium: { bg: '#fdf0dc', color: '#7a4f00', border: '1px solid #e8c880' },
  Low:    { bg: '#e8f4ef', color: '#1a4a3a', border: '1px solid #a8d8c0' },
};

const STATUS_PILL = {
  'Open':          { bg: '#faeae7', color: '#a63020' },
  'Being Managed': { bg: '#fdf0dc', color: '#7a4f00' },
  'Closed':        { bg: '#e8f4ef', color: '#1a4a3a' },
};

const WORKFLOW_PROMPT_COOLDOWN_DAYS = 7;

function daysSince(dateStr) {
  if (!dateStr) return Infinity;
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

function fmt(d) {
  if (!d) return '—';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Consistent Sort (14yhc7kpea4) Step 3 -- review_date was previously unused
// for both classification and sort order (created_at DESC only). Reuses the
// shared urgencyStatus.js helper from Step 2 with a 30-day due-soon window
// (matches Compliance's governance-cadence window, not Tasks' 7-day or
// Grants' 14-day -- risk reviews are a periodic governance item). Missing
// review_date deliberately stays in the low-priority 'no_date' tier rather
// than being promoted to urgent -- matches the explicit, twice-stated
// convention in createOverdueTasks() below and the check-deadlines cron's
// risk-reminder block: a High-rated Open risk with no review_date is a
// known, accepted gap tracked separately, not silently solved here.
const RISK_URGENCY_OPTS = { dateField: 'review_date', dueSoonDays: 30, doneStatuses: ['Closed'] };
const RATING_RANK = { High: 0, Medium: 1, Low: 2 };

// risk_rating isn't a date concept so it can't live inside the generic
// helper's shape -- applied here as a tie-break within each urgency tier
// (same principle as GoalsReporting.js keeping its own status-override
// logic in Step 2) before falling through to compareByUrgency's own
// date/created_at tie-break.
function compareRiskUrgency(a, b) {
  const ua = URGENCY_ORDER[getUrgencyStatus(a, RISK_URGENCY_OPTS)];
  const ub = URGENCY_ORDER[getUrgencyStatus(b, RISK_URGENCY_OPTS)];
  if (ua !== ub) return ua - ub;
  const ra = RATING_RANK[a.risk_rating] ?? 3;
  const rb = RATING_RANK[b.risk_rating] ?? 3;
  if (ra !== rb) return ra - rb;
  return compareByUrgency(a, b, RISK_URGENCY_OPTS);
}

function reviewDateStyle(r) {
  const status = getUrgencyStatus(r, RISK_URGENCY_OPTS);
  if (status === 'overdue') return { color: 'var(--danger)', fontWeight: 700 };
  if (status === 'due_soon') return { color: '#7a4f00', fontWeight: 600 };
  return { color: 'var(--text2)' };
}

// Consistent Sort (14yhc7kpea4) Step 4, Part 2. Risk Register has a real
// rating field (risk_rating), so "Priority" here means sort by rating --
// exactly the fork the original task design anticipated ("Risk Register
// might sort by rating, not due date").
const RISK_SORT_OPTIONS = [
  { value: 'urgency', label: 'Urgency' },
  { value: 'due_date', label: 'Review Date' },
  { value: 'priority', label: 'Rating' },
  { value: 'alpha', label: 'A–Z' },
];

function compareRisksByMode(mode) {
  return (a, b) => {
    if (mode === 'alpha') return (a.risk_description || '').localeCompare(b.risk_description || '');
    if (mode === 'due_date') {
      if (a.review_date && b.review_date) return new Date(a.review_date) - new Date(b.review_date);
      if (a.review_date) return -1;
      if (b.review_date) return 1;
      return compareRiskUrgency(a, b);
    }
    if (mode === 'priority') {
      const ra = RATING_RANK[a.risk_rating] ?? 3;
      const rb = RATING_RANK[b.risk_rating] ?? 3;
      if (ra !== rb) return ra - rb;
      return compareRiskUrgency(a, b);
    }
    return compareRiskUrgency(a, b);
  };
}

const EMPTY = {
  risk_description: '',
  category:    'Health & Safety',
  likelihood:  'Low',
  consequence: 'Low',
  controls:    '',
  owner:       '',
  review_date: '',
  status:      'Open',
  notes:       '',
  entity_id:   '',
  asset_id:    '',
  compliance_item_id: '',
};

export default function RiskRegister({ pendingRisk, onPendingConsumed, onStartWorkflow }) {
  const [risks, setRisks]         = useState([]);
  const [entities, setEntities]   = useState([]);
  const [assets, setAssets]       = useState([]);
  const [loading, setLoading]     = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editRisk, setEditRisk]   = useState(null);
  const [form, setForm]           = useState(EMPTY);
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [riskSearch, setRiskSearch] = useState('');
  const [sortMode, setSortMode] = useSortPreference('risks', 'urgency');
  // Compact/Detailed view, same shared ViewToggle Compliance uses.
  // Default 'detailed' -- the existing table is unchanged for anyone
  // who never touches the toggle.
  const [itemsViewMode, setItemsViewMode] = useSortPreference('risk_view', 'compact');
  const [linkedItemName, setLinkedItemName] = useState('');
  const [remediationTemplate, setRemediationTemplate] = useState(null);
  const [activeWorkflowRiskIds, setActiveWorkflowRiskIds] = useState(new Set());

  const allProfiles = useProfiles();
  const trustees = allProfiles.filter(p => p.role === 'trustee');

  const load = useCallback(async () => {
    setLoading(true);
    const [risksRes, entRes, assetsRes, tplRes, wfRes] = await Promise.all([
      supabase.from('risk_register').select('*').order('created_at', { ascending: false }),
      supabase.from('entities').select('id, name').order('name'),
      supabase.from('assets').select('id, name').order('name'),
      supabase.from('workflow_templates').select('id, name').eq('name', 'Risk Remediation Plan').maybeSingle(),
      supabase.from('workflow_instances').select('entity_id').eq('entity_type', 'risk').eq('status', 'active'),
    ]);
    const riskRows = risksRes.data || [];
    riskRows.sort(compareRisksByMode(sortMode));
    setRisks(riskRows);
    setEntities(entRes.data || []);
    setAssets(assetsRes.data || []);
    setRemediationTemplate(tplRes.data || null);
    setActiveWorkflowRiskIds(new Set((wfRes.data || []).map(w => w.entity_id)));
    setLoading(false);
    await createOverdueTasks(riskRows);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setRisks(prev => [...prev].sort(compareRisksByMode(sortMode))); }, [sortMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Task-sync engine (14yhc7kq5ga) -- same on-tab-load convention as
  // ComplianceTracker.js's createOverdueTasks(), but its own "RISK: " prefix
  // (not "OVERDUE: ") -- that prefix belongs to Compliance in TASK_SOURCES /
  // onTaskCompleted, and reusing it made completed risk tasks silently
  // no-op against compliance_items instead of the risk (14yhc7kv4t3).
  // Deliberately review_date-only for this first pass: a High-rated Open
  // risk with no review_date set gets no task here, same blind spot
  // Compliance already accepts for items with no due_date -- logged
  // separately as its own follow-up, not silently solved by inventing a
  // broader heuristic here.
  //
  // status === 'Open' only, not 'Being Managed' -- a risk actively being
  // managed already has a real, human-chosen response in progress and
  // shouldn't also get an automated nag, same reasoning 'in-progress' tasks
  // are excluded from overdue sweeps elsewhere.
  async function createOverdueTasks(currentRisks) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = new Date().toISOString().split('T')[0];
    const overdueRisks = currentRisks.filter(
      r => r.status === 'Open' && r.review_date && new Date(r.review_date + 'T12:00:00') < today
    );
    const snoozeCutoff = new Date(); snoozeCutoff.setDate(snoozeCutoff.getDate() - 7);
    for (const r of overdueRisks) {
      const title = `RISK: ${r.risk_description}`;
      // 7-day snooze -- don't immediately recreate a task the trustee just
      // ticked off (acknowledgment-only completion, see onTaskCompleted's
      // RISK: branch in taskSync.js). Same shape as ensureUpcomingTask's
      // own recentDone check, just inlined here rather than added to the
      // shared ensureTask() since no other caller needs it.
      const { data: recentDone } = await supabase
        .from('tasks')
        .select('id')
        .eq('title', title)
        .eq('status', 'completed')
        .gte('completed_at', snoozeCutoff.toISOString())
        .limit(1);
      if (recentDone && recentDone.length > 0) continue;

      await ensureTask({
        title,
        description: `Risk review overdue. Category: ${r.category}. Rating: ${r.risk_rating}. Review and update controls. [source_id:${r.id}]`,
        assigned_to: r.owner || null,
        due_date: todayStr,
        priority: 'High',
      });
    }
  }

  // Compliance -> Risk suggestion prompt (86d44k66b). Same shape as
  // WorkflowEngine's pendingWorkflow effect (TrusteeDashboard.js) --
  // prefill from a sibling-tab handoff, then tell the parent it's been
  // consumed so it doesn't re-fire on the next render. Category is
  // deliberately left at EMPTY's own default, not mapped from the
  // compliance item's category -- no clean mapping exists between the
  // two taxonomies (confirmed during design), so the trustee chooses it.
  useEffect(() => {
    if (!pendingRisk) return;
    setEditRisk(null);
    setForm({
      ...EMPTY,
      risk_description: pendingRisk.riskDescription || '',
      entity_id: pendingRisk.entityId || '',
      compliance_item_id: pendingRisk.complianceItemId || '',
    });
    setLinkedItemName(pendingRisk.complianceItemName || '');
    setError('');
    setShowModal(true);
    if (onPendingConsumed) onPendingConsumed();
  }, [pendingRisk]); // eslint-disable-line react-hooks/exhaustive-deps

  function openAdd() {
    setEditRisk(null);
    setForm(EMPTY);
    setLinkedItemName('');
    setError('');
    setShowModal(true);
  }

  function openEdit(r) {
    setEditRisk(r);
    setForm({
      risk_description: r.risk_description || '',
      category:    r.category    || 'Health & Safety',
      likelihood:  r.likelihood  || 'Low',
      consequence: r.consequence || 'Low',
      controls:    r.controls    || '',
      owner:       r.owner       || '',
      review_date: r.review_date || '',
      status:      r.status      || 'Open',
      notes:       r.notes       || '',
      entity_id:   r.entity_id   || '',
      asset_id:    r.asset_id    || '',
      compliance_item_id: r.compliance_item_id || '',
    });
    setLinkedItemName('');
    setError('');
    setShowModal(true);
  }

  async function save() {
    if (!form.risk_description.trim()) { setError('Risk description is required'); return; }
    setSaving(true); setError('');

    const payload = {
      risk_description: form.risk_description.trim(),
      category:    form.category,
      likelihood:  form.likelihood,
      consequence: form.consequence,
      risk_rating: calcRating(form.likelihood, form.consequence),
      controls:    form.controls.trim() || null,
      owner:       form.owner || null,
      review_date: form.review_date || null,
      status:      form.status,
      notes:       form.notes.trim() || null,
      entity_id:   form.entity_id || null,
      asset_id:    form.asset_id || null,
      compliance_item_id: form.compliance_item_id || null,
    };

    if (editRisk) {
      const { error: err } = await supabase.from('risk_register').update(payload).eq('id', editRisk.id);
      if (err) { setError(err.message); setSaving(false); return; }
    } else {
      const { error: err } = await supabase.from('risk_register').insert(payload);
      if (err) { setError(err.message); setSaving(false); return; }
    }

    // Task-sync engine (14yhc7kq5ga) -- same shape as CommitteeMinutes.js's
    // meeting-action save: hooked into the general edit-save, not a separate
    // "mark done" button. closeLinkedTask is idempotent (no-ops if no open
    // task exists), so calling it on every save where status is Closed,
    // not just on the transition into it, is safe.
    if (editRisk && payload.status === 'Closed') {
      await closeLinkedTask(editRisk.id);
    }

    await load();
    setShowModal(false);
    setSaving(false);
  }

  async function deleteRisk(id) {
    if (!window.confirm('Delete this risk? This cannot be undone.')) return;
    await supabase.from('risk_register').delete().eq('id', id);
    setRisks(prev => prev.filter(r => r.id !== id));
  }

  // Risk -> Task -> Workflow automation (86d44k67n). Unlike the
  // Compliance -> Risk link, suppression here checks status === 'active'
  // on the linked workflow_instances row, not "any workflow ever
  // linked" -- if a plan was already completed and the risk is still
  // High/Open, that's real evidence it didn't resolve the risk, so it's
  // honest to allow suggesting a fresh one again after the cooldown.
  function handleStartRemediation(risk) {
    if (!remediationTemplate || !onStartWorkflow) return;
    onStartWorkflow({
      templateId: remediationTemplate.id,
      workflowName: `Risk Remediation Plan — ${risk.risk_description}`,
      sourceName: risk.risk_description,
      triggerType: 'risk',
      entityType: 'risk',
      entityId: risk.id,
    });
  }

  async function handleDismissWorkflowPrompt(risk) {
    const updates = { workflow_prompt_dismissed_at: new Date().toISOString() };
    const { error: err } = await supabase.from('risk_register').update(updates).eq('id', risk.id);
    if (!err) setRisks(prev => prev.map(r => r.id === risk.id ? { ...r, ...updates } : r));
  }

  function field(key, val) { setForm(f => ({ ...f, [key]: val })); }

  // Typing in the search box looks across every category and status, so a risk is never hidden behind a filter.
  const searchingRisks = riskSearch.trim().length > 0;
  const filtered = risks.filter(r =>
    (catFilter    === 'all' || searchingRisks || r.category === catFilter) &&
    (statusFilter === 'all' || searchingRisks || r.status   === statusFilter) &&
    (entityFilter === 'all' || r.entity_id === entityFilter || r.entity_id === null) &&
    matchesQuery([r.risk_description, r.category, r.controls, r.owner, r.notes], riskSearch)
  );

  const [restOpen, toggleRest] = usePersistedOpen('risk_rest', false);
  const [ownerError, setOwnerError] = useState(null);

  async function handleSetOwner(r, name) {
    if (!name) return;
    const { error: err } = await supabase.from('risk_register').update({ owner: name }).eq('id', r.id);
    if (err) { setOwnerError(r.id); return; }
    setOwnerError(null);
    setRisks(prev => prev.map(x => x.id === r.id ? { ...x, owner: name } : x));
    logAudit({ entityId: r.entity_id, action: 'update', resourceType: 'risk', resourceId: r.id, resourceName: r.risk_description, metadata: { owner: name } });
  }

  // Needs action: open risks that are High-rated, or whose review is overdue or due soon.
  const isNeeds = r => r.status !== 'Closed' && (r.risk_rating === 'High' ||
    ['overdue', 'due_soon'].includes(getUrgencyStatus(r, RISK_URGENCY_OPTS)));
  const needsRisks = filtered.filter(isNeeds);
  const restRisks = filtered.filter(r => !isNeeds(r));

  const highOpen = risks.filter(r => r.risk_rating === 'High' && r.status !== 'Closed').length;

  const renderRiskRow = r => {
            const rp = RATING_PILL[r.risk_rating] || RATING_PILL.Low;
            const sp = STATUS_PILL[r.status]      || STATUS_PILL['Open'];
            const entityName = r.entity_id ? entities.find(e => e.id === r.entity_id)?.name : null;
    return (
              <div key={r.id} className="panel" style={{ padding: 0, overflow: 'visible' }}>
                <ListRow
                  onClick={() => openEdit(r)}
                  chip={
                    <span style={{ ...rp, padding: '2px 9px', borderRadius: 20, fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                      {r.risk_rating || '—'}
                    </span>
                  }
                  leading={r.risk_rating === 'High' && r.status !== 'Closed' ? <span style={{ flexShrink: 0 }}>⚠️</span> : null}
                  title={r.risk_description}
                  meta={[
                    <span key="cat" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>
                      {r.category}{entityName ? ` · ${entityName}` : ''}
                    </span>,
                    r.owner ? (
                      <span key="owner" title={r.owner} style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>👤 {r.owner}</span>
                    ) : (
                      <span key="owner" style={{ flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                        <select aria-label={`Choose an owner for ${r.risk_description}`} data-testid="risk-owner-select" defaultValue="" onChange={e => handleSetOwner(r, e.target.value)}
                          style={{ fontSize: 13, padding: '4px 6px', borderRadius: 8, border: '1px solid var(--text3)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', maxWidth: 140 }}>
                          <option value="">Choose an owner</option>
                          {Array.from(new Set(trustees.map(t => t.full_name).filter(Boolean))).map(n => <option key={n} value={n}>{n}</option>)}
                        </select>
                        {ownerError === r.id && <span style={{ fontSize: 12, color: 'var(--danger)', marginLeft: 6 }}>Could not save</span>}
                      </span>
                    ),
                    <span key="review" style={{ fontSize: 13, whiteSpace: 'nowrap', color: 'var(--text2)', ...reviewDateStyle(r) }}>
                      {r.review_date ? fmt(r.review_date) : 'No date'}
                    </span>,
                    <span key="status" style={{ ...sp, padding: '2px 9px', borderRadius: 20, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {r.status}
                    </span>,
                  ]}
                  menu={
                    <span style={{ display: 'flex', gap: 6, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                      <button className="btn-secondary" style={{ fontSize: 13, padding: '4px 10px' }} onClick={() => openEdit(r)}>Edit</button>
                      <button onClick={() => deleteRisk(r.id)} style={{ fontSize: 13, padding: '4px 10px', background: 'none', border: '1px solid var(--danger)', color: 'var(--danger)', borderRadius: 6, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}>Delete</button>
                    </span>
                  }
                />
              </div>
            );
  };

  if (loading) return <div className="loading">Loading risk register…</div>;

  return (
    <div>
      {/* ── HEADER ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, color: 'var(--brand)', margin: 0 }}>
            Risk Register
          </h2>
          {highOpen > 0 && (
            <div style={{ marginTop: 4, fontSize: 14, color: '#a63020', fontWeight: 600 }}>
              ⚠️ {highOpen} high-rated open risk{highOpen !== 1 ? 's' : ''} — review required
            </div>
          )}
        </div>
        <button className="btn-primary" onClick={openAdd}>+ Add Risk</button>
      </div>

      <SearchBox value={riskSearch} onChange={setRiskSearch} placeholder="🔍 Search risks by description, controls or owner"
        label="Search risks" shown={filtered.length} total={risks.length} />

      {/* ── FILTERS ── */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
        <select className="form-input" style={{ width: 'auto', fontSize: 14 }} value={catFilter} onChange={e => setCatFilter(e.target.value)}>
          <option value="all">All Categories</option>
          {CATEGORIES.map(c => <option key={c}>{c}</option>)}
        </select>
        <select className="form-input" style={{ width: 'auto', fontSize: 14 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="all">All Statuses</option>
          {STATUSES.map(s => <option key={s}>{s}</option>)}
        </select>
        {entities.length > 0 && (
          <select className="form-input" style={{ width: 'auto', fontSize: 14 }} value={entityFilter} onChange={e => setEntityFilter(e.target.value)}>
            <option value="all">All Entities</option>
            {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        )}
        <SortSelect value={sortMode} onChange={setSortMode} options={RISK_SORT_OPTIONS} />
        <ViewToggle mode={itemsViewMode} onChange={setItemsViewMode} />
      </div>

      {itemsViewMode === 'compact' && <style>{LIST_ROW_RESPONSIVE_CSS}</style>}

      {/* ── LIST (COMPACT) / TABLE (DETAILED) ── */}
      {filtered.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text3)' }}>
          <div style={{ fontSize: 32, marginBottom: 10 }}>🛡️</div>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>{searchingRisks ? `No risk matches “${riskSearch.trim()}”` : 'No risks recorded'}</div>
          <div style={{ fontSize: 14 }}>{searchingRisks ? 'Try a shorter word, or clear the search.' : 'Click "+ Add Risk" to start building your register'}</div>
        </div>
      ) : itemsViewMode === 'compact' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 14, color: 'var(--text2)' }}>Pick an owner here. Tap Edit to change a date.</div>
          <div data-testid="risk-needs-heading" style={{ fontSize: 14, fontWeight: 700, color: 'var(--text2)' }}>
            {needsRisks.length > 0 ? `High, overdue or due soon (${needsRisks.length})` : 'Nothing high, overdue or due soon here'}
          </div>
          {needsRisks.map(renderRiskRow)}
          {restRisks.length > 0 && (
            <>
              <button type="button" data-testid="risk-rest-toggle" className="btn-secondary" onClick={toggleRest}
                style={{ alignSelf: 'flex-start', minHeight: 40 }}>
                {(restOpen || searchingRisks) ? '▲' : '▼'} Everything else ({restRisks.length})
              </button>
              {(restOpen || searchingRisks) && restRisks.map(renderRiskRow)}
            </>
          )}
        </div>
      ) : (
        <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
          <table style={{ width: '100%', minWidth: 980, borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: 'var(--surface2)', borderBottom: '2px solid var(--border)' }}>
                {['Risk', 'Category', 'Likelihood', 'Consequence', 'Rating', 'Owner', 'Review Date', 'Status', ''].map(h => (
                  <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 600, color: 'var(--text2)', fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => {
                const rp = RATING_PILL[r.risk_rating] || RATING_PILL.Low;
                const sp = STATUS_PILL[r.status]      || STATUS_PILL['Open'];
                const entityName = r.entity_id ? entities.find(e => e.id === r.entity_id)?.name : null;
                const assetName = r.asset_id ? assets.find(a => a.id === r.asset_id)?.name : null;
                return (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'var(--surface)' : 'var(--surface2)' }}>
                    <td style={{ padding: '12px 14px', width: '40%', minWidth: 340 }}>
                      <div style={{ fontWeight: 500, color: 'var(--text1)', lineHeight: 1.4 }}>
                        {r.risk_rating === 'High' && r.status !== 'Closed' && <span style={{ marginRight: 5 }}>⚠️</span>}
                        {r.risk_description}
                      </div>
                      {r.controls && <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 3 }}>Controls: {r.controls}</div>}
                      {r.source_meeting_id && <div style={{ marginTop: 3 }}><SourceHuiLink meetingId={r.source_meeting_id} /></div>}
                      {entityName && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}><span style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>{entityName}</span></div>}
                      {assetName && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}><span style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>🔧 {assetName}</span></div>}
                      {r.risk_rating === 'High' &&
                        r.status === 'Open' &&
                        (r.category === 'Health & Safety' || r.asset_id) &&
                        !activeWorkflowRiskIds.has(r.id) &&
                        daysSince(r.workflow_prompt_dismissed_at) >= WORKFLOW_PROMPT_COOLDOWN_DAYS &&
                        remediationTemplate && onStartWorkflow && (
                        <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 12, color: '#8b0000', fontWeight: 600 }}>⚠️ No response plan started</span>
                          <button onClick={() => handleStartRemediation(r)} style={{ fontSize: 12, fontWeight: 700, color: '#fff', background: '#8b0000', border: 'none', borderRadius: 6, padding: '2px 8px', cursor: 'pointer' }}>Start Plan</button>
                          <button onClick={() => handleDismissWorkflowPrompt(r)} style={{ fontSize: 12, color: '#a63020', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '2px 8px', cursor: 'pointer' }}>Not now</button>
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px', color: 'var(--text2)', whiteSpace: 'nowrap' }}>{r.category}</td>
                    <td style={{ padding: '12px 14px', color: 'var(--text2)' }}>{r.likelihood}</td>
                    <td style={{ padding: '12px 14px', color: 'var(--text2)' }}>{r.consequence}</td>
                    <td style={{ padding: '12px 14px' }}>
                      <span style={{ ...rp, padding: '4px 11px', borderRadius: 20, fontWeight: 700, fontSize: 14, display: 'inline-block' }}>
                        {r.risk_rating || '—'}
                      </span>
                    </td>
                    <td style={{ padding: '12px 14px', color: 'var(--text2)' }}>{r.owner || '—'}</td>
                    <td style={{ padding: '12px 14px', whiteSpace: 'nowrap', ...reviewDateStyle(r) }}>{fmt(r.review_date)}</td>
                    <td style={{ padding: '12px 14px' }}>
                      <span style={{ ...sp, padding: '4px 11px', borderRadius: 20, fontSize: 14, fontWeight: 600 }}>
                        {r.status}
                      </span>
                    </td>
                    <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                      <button className="btn-secondary" style={{ fontSize: 14, padding: '5px 12px', marginRight: 6 }} onClick={() => openEdit(r)}>Edit</button>
                      <button onClick={() => deleteRisk(r.id)} style={{ fontSize: 14, padding: '5px 12px', background: 'none', border: '1px solid var(--danger)', color: 'var(--danger)', borderRadius: 6, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── MODAL ── */}
      {showModal && (
        <div
          onClick={e => e.target === e.currentTarget && setShowModal(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}
        >
          <div style={{ background: 'var(--surface)', borderRadius: 12, width: '100%', maxWidth: 620, padding: 32, position: 'relative', boxShadow: '0 8px 40px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 22 }}>
              <h3 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700, color: 'var(--brand)', margin: 0 }}>
                {editRisk ? 'Edit Risk' : 'Add Risk'}
              </h3>
              <button onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)' }}>✕</button>
            </div>

            {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

            {linkedItemName && (
              <div style={{ marginBottom: 16, padding: '8px 12px', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 14, color: 'var(--text2)' }}>
                🔗 Created from compliance item: <strong>{linkedItemName}</strong>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Risk Description *</label>
              <textarea className="form-input" rows={3} style={{ resize: 'vertical' }}
                value={form.risk_description} onChange={e => field('risk_description', e.target.value)}
                placeholder="Describe the risk clearly and concisely" />
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Category</label>
                <select className="form-input" value={form.category} onChange={e => field('category', e.target.value)}>
                  {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Status</label>
                <select className="form-input" value={form.status} onChange={e => field('status', e.target.value)}>
                  {STATUSES.map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>

            {entities.length > 0 && (
              <div className="form-group">
                <label className="form-label">Entity</label>
                <select className="form-input" value={form.entity_id} onChange={e => field('entity_id', e.target.value)}>
                  <option value="">— Shared (all entities) —</option>
                  {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                </select>
              </div>
            )}

            {assets.length > 0 && (
              <div className="form-group">
                <label className="form-label">Link to Asset (optional)</label>
                <select className="form-input" value={form.asset_id} onChange={e => field('asset_id', e.target.value)}>
                  <option value="">— No linked asset —</option>
                  {assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
            )}

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Likelihood</label>
                <select className="form-input" value={form.likelihood} onChange={e => field('likelihood', e.target.value)}>
                  {LIKELIHOODS.map(l => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Consequence</label>
                <select className="form-input" value={form.consequence} onChange={e => field('consequence', e.target.value)}>
                  {CONSEQUENCES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
            </div>

            {/* Auto-calculated rating preview */}
            <div style={{ marginBottom: 16, padding: '10px 14px', background: 'var(--surface2)', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 14, color: 'var(--text2)' }}>Auto-calculated risk rating:</span>
              {(() => {
                const rating = calcRating(form.likelihood, form.consequence);
                const rp = RATING_PILL[rating];
                return <span style={{ ...rp, padding: '4px 13px', borderRadius: 20, fontWeight: 700, fontSize: 14 }}>{rating}</span>;
              })()}
            </div>

            <div className="form-group">
              <label className="form-label">Controls in Place</label>
              <textarea className="form-input" rows={2} style={{ resize: 'vertical' }}
                value={form.controls} onChange={e => field('controls', e.target.value)}
                placeholder="What is currently in place to manage this risk?" />
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Owner (Responsible Trustee)</label>
                <select className="form-input" value={form.owner} onChange={e => field('owner', e.target.value)}>
                  <option value="">— Select trustee —</option>
                  {trustees.map(t => (
                    <option key={t.full_name} value={t.full_name}>{t.full_name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Review Date</label>
                <input type="date" className="form-input" value={form.review_date} onChange={e => field('review_date', e.target.value)} />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Notes</label>
              <textarea className="form-input" rows={2} style={{ resize: 'vertical' }}
                value={form.notes} onChange={e => field('notes', e.target.value)}
                placeholder="Any additional context or notes" />
            </div>

            <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
              <button className="btn-primary" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : editRisk ? 'Save Changes' : 'Add Risk'}
              </button>
              <button className="btn-secondary" onClick={() => setShowModal(false)} disabled={saving}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
