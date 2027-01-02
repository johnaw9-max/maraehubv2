import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { fetchXeroFinancials, minsAgo } from '../lib/xero';
import { matchWorkflowTemplate } from '../lib/workflowEngine';
import { getComplianceStatus, getWeightedCompliancePct, getItemComplianceStatus } from '../lib/complianceStatus';
import { upcomingCompliance } from '../lib/upcomingCompliance';
import { noRecordChecks, describeNoRecord } from '../lib/complianceEvidence';
import { copyReminderText } from '../lib/recordsExport';
import { getRiskStatus } from '../lib/riskStatus';
import { CHECK_VIEW_COLUMNS, buildCheckBlock, buildSourceInfo, buildSourceList, sourceListText } from '../lib/complianceCheck';
import { buildFocusItems } from '../lib/focusItems';
import { normalizeItems, aggregateByAssignee, countUnowned } from '../lib/trusteeWorkload';
import { renderReportText } from '../lib/renderReportText';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import { useAiDrafting } from '../lib/useAiDrafting';
import { usePersistedOpen } from '../lib/usePersistedOpen';
import { isResolutionOpen } from '../lib/resolutionStatus';

// Name of the recurring-items screen. Default 'Compliance'; set REACT_APP_COMPLIANCE_LABEL (e.g. 'Maintenance Schedule') per app.
const COMPLIANCE_LABEL = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';

// Board View "Coming up" list and history link. Switched on per app with REACT_APP_BOARD_COMPLIANCE_NEXT_DUE=on.
const BOARD_NEXT_DUE = process.env.REACT_APP_BOARD_COMPLIANCE_NEXT_DUE === 'on';

// ─── HELPERS ─────────────────────────────────────────────────────────────────

function fmt(d) {
  if (!d) return '—';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtMoney(n) {
  if (!n) return '$0';
  if (n >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000)    return `$${(n / 1000).toFixed(0)}k`;
  return `$${n}`;
}

const URL_RE = /(https?:\/\/[^\s]+)/gi;

function stripUrls(text) {
  if (!text) return text;
  const stripped = text.replace(URL_RE, '').replace(/\s{2,}/g, ' ').trim();
  return stripped || '(link — view for details)';
}

function truncate(text, len = 70) {
  if (!text) return text;
  return text.length > len ? text.slice(0, len).trimEnd() + '…' : text;
}

function getPeriodStart(p) {
  const now = new Date();
  if (p === 'month')   return new Date(now.getFullYear(), now.getMonth(), 1);
  if (p === 'quarter') return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  if (p === 'year')    return new Date(now.getFullYear(), 0, 1);
  return null; // 'all' — no start boundary
}

const PERIODS = [
  { key: 'month',   label: 'This Month' },
  { key: 'quarter', label: 'This Quarter' },
  { key: 'year',    label: 'This Year' },
  { key: 'all',     label: 'All Time' },
];

const PERIOD_LABEL = { month: 'This Month', quarter: 'This Quarter', year: 'This Year', all: 'All Time' };

// Mirrors emergency_plan_hazards' hazard_type check constraint (schema.sql)
// and EmergencyPlanManager.js's HAZARD_ORDER — used only to compute AI
// Compliance Report's (14yhc7knp9n, Report #2) hazard-guidance coverage
// count, so kept local rather than exported/shared across files.
const TOTAL_HAZARD_TYPES = 12; // 12 since Heat / Hot weather was added (26 Nov 2026)

const NAV_LABELS = {
  minutes:    'View Minutes →',
  compliance: `View ${COMPLIANCE_LABEL} →`,
  goals:      'View Goals →',
  tasks:      'View Tasks →',
  grants:     'View Grants →',
  assets:     'View Assets →',
  risks:      'View Risks →',
  bookings:   'View Bookings →',
  projects:   'View Projects →',
  finance:    'View Finance →',
  workflows:  'View Workflows →',
  settings:   'Open Settings →',
};

function Stars({ rating }) {
  if (!rating) return <span style={{ color: 'var(--text3)' }}>—</span>;
  const r = Math.round(rating);
  return <span style={{ color: '#f4a400', letterSpacing: 1 }}>{'★'.repeat(r)}{'☆'.repeat(5 - r)}</span>;
}

function SectionTitle({ icon, title, count, note, rightContent }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14, paddingBottom: 8, borderBottom: '2px solid var(--brand)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 18 }}>{icon}</span>
        <span style={{ fontFamily: 'Playfair Display, serif', fontSize: 17, fontWeight: 600, color: 'var(--brand)' }}>{title}</span>
        {count !== undefined && (
          <span style={{ fontSize: 14, background: 'var(--brand)', color: '#fff', borderRadius: 20, padding: '1px 9px', fontWeight: 600, marginLeft: 4 }}>{count}</span>
        )}
        {note && <span style={{ fontSize: 14, color: 'var(--text3)', marginLeft: 4 }}>{note}</span>}
      </div>
      {rightContent}
    </div>
  );
}

function GroupHeading({ title, open, onToggle }) {
  const foldable = typeof onToggle === 'function';
  return (
    <div
      onClick={foldable ? onToggle : undefined}
      role={foldable ? 'button' : undefined}
      aria-expanded={foldable ? !!open : undefined}
      data-testid={foldable ? `group-toggle-${title}` : undefined}
      style={{ display: 'flex', alignItems: 'center', fontSize: 14, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '32px 0 14px', paddingBottom: 6, borderBottom: '1px solid var(--border)', cursor: foldable ? 'pointer' : 'default' }}>
      <span>{title}</span>
      {foldable && <span style={{ marginLeft: 'auto', textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>{open ? '▲ Hide' : '▼ Show'}</span>}
    </div>
  );
}

// Stage 2 (86d41pc93) — unified status card. 4-state, not the task's literal
// 3-color spec: 'grey' represents genuine no-data (never assessed / not set
// up), kept distinct from red/amber so a real problem is never confused with
// an unfilled setup step. red > amber > grey > green.
const LEVEL_STYLES = {
  red:   { dot: '#d9534f', bg: '#faeae7', color: '#a63020' },
  amber: { dot: '#c8902a', bg: '#fdf0dc', color: '#7a4f00' },
  grey:  { dot: '#7a7268', bg: '#f5f0e8', color: 'var(--text3)' },
  green: { dot: '#2e7d52', bg: '#e8f4ef', color: '#1a4a3a' },
};
const LEVEL_EMOJI = { red: '🔴', amber: '🟡', grey: '⚪', green: '🟢' };

// Shared header shape for all 6 Board View status sections: ICON → NAME →
// traffic light → NUMBER → short message. Body content (stat grids, flagged
// item lists) stays per-section as children -- their shapes differ too much
// (due dates vs. deadlines vs. budget categories) to force into one generic
// row format.
function StatusCard({ icon, title, level, number, message, rightContent, trend, children }) {
  const s = LEVEL_STYLES[level];
  return (
    <div className="panel" style={{ marginBottom: 20, borderTop: `3px solid ${s.dot}` }}>
      <SectionTitle
        icon={icon}
        title={title}
        rightContent={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {rightContent}
            <span style={{ fontSize: 18 }} title={level}>{LEVEL_EMOJI[level]}</span>
          </div>
        }
      />
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: children ? 14 : 0 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 30, fontWeight: 700, color: s.color, lineHeight: 1 }}>{number}</div>
        <TrendArrow trend={trend} />
        <div style={{ fontSize: 14, color: 'var(--text3)' }}>{message}</div>
      </div>
      {children}
    </div>
  );
}

// Owner line — now shared by InsightRow (14yhc7kp7xg Step 1) for any Top
// Priorities item carrying a real owner concept.
function OwnerLine({ owner, color, navTo, onNavigate }) {
  return (
    <div style={{ fontSize: 14, color, marginTop: 2 }}>
      {owner ? `👤 ${owner}` : (
        <>
          No owner assigned{navTo && onNavigate && (
            <>
              {' '}· <span onClick={() => onNavigate(navTo)} style={{ cursor: 'pointer', fontWeight: 700, textDecoration: 'underline' }}>Assign →</span>
            </>
          )}
        </>
      )}
    </div>
  );
}

// Stage 4 (86d41pc93) -- cap+view-all for single-tab flagged-item lists.
// Only for sections that map to exactly one real tab; the cross-section
// Top Priorities aggregator (14yhc7kp7xg Step 1: now also covers what was
// "Focus This Week") uses plain "+N more" text instead, since there is no
// single destination to link to.
function ViewAllLink({ shown, total, navTo, onNavigate }) {
  if (total <= shown || !onNavigate) return null;
  return (
    <button
      onClick={() => onNavigate(navTo)}
      style={{ fontSize: 14, background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', fontWeight: 700, textDecoration: 'underline', padding: '4px 0', fontFamily: 'DM Sans, sans-serif', textAlign: 'center', width: '100%' }}
    >
      +{total - shown} more — {NAV_LABELS[navTo] || 'View All'} →
    </button>
  );
}

// Stage 5 (86d41pc93) -- single locked-month-over-month trend arrow. Purely
// historical (module_kpi_snapshots), independent of the live number shown
// on the card -- comparing a live count against a locked percentage would
// be comparing different units. Higher is always better for these 4
// metrics (% compliant/clear/serviced/on-track).
const TREND_CFG = {
  up:   { arrow: '↑', color: '#2e7d52' },
  down: { arrow: '↓', color: 'var(--danger)' },
  flat: { arrow: '→', color: 'var(--text3)' },
};

function getTrend(pair, key) {
  if (!pair) return null;
  const [prev, latest] = pair;
  // Either side can now be null (compliance_pct/risk_pct, since the
  // 2026-08-30 nullable-columns fix) -- no real basis for a direction
  // when one endpoint has no data, same reasoning as the null percentage
  // itself rather than treating it as 0 and showing a false trend.
  if (latest[key] == null || prev[key] == null) return null;
  const diff = latest[key] - prev[key];
  return { dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat', diff };
}

function TrendArrow({ trend }) {
  if (!trend) return null;
  const cfg = TREND_CFG[trend.dir];
  return (
    <span
      style={{ fontSize: 14, color: cfg.color, fontWeight: 700, marginLeft: 8 }}
      title={`${trend.diff > 0 ? '+' : ''}${trend.diff}pt vs last month`}
    >
      {cfg.arrow}
    </span>
  );
}

function InsightRow({ ins, onNavigate }) {
  const s = {
    red:   { background: '#faeae7', border: '1px solid #f0b8b0', borderLeft: '4px solid var(--danger)',  color: 'var(--danger)' },
    amber: { background: '#fdf0dc', border: '1px solid #e8c880', borderLeft: '4px solid var(--warning)', color: '#7a4f00' },
    green: { background: '#e8f4ef', border: '1px solid #a8d8c0', borderLeft: '4px solid var(--brand)',   color: '#1a4a3a' },
  }[ins.level];
  const icon = ins.level === 'red' ? '🔴' : ins.level === 'amber' ? '🟡' : '🟢';
  // 14yhc7kp7xg Step 1: items merged in from buildFocusItems carry a real
  // `owner` key (string, or null for genuinely unowned) — plain Top
  // Priorities insights never set this key at all, so `!== undefined` is
  // the right test, not a falsy check.
  const hasOwner = ins.owner !== undefined;
  return (
    <div className="insight-row" style={{ borderRadius: 7, padding: '9px 14px', fontSize: 14, fontWeight: 500, lineHeight: 1.5, display: 'flex', alignItems: hasOwner ? 'flex-start' : 'center', gap: 8, ...s }}>
      <span style={{ flexShrink: 0 }}>{icon}</span>
      <div style={{ flex: 1 }}>
        <span>{stripUrls(ins.text)}</span>
        {hasOwner && <OwnerLine owner={ins.owner} color={s.color} navTo={ins.navTo} onNavigate={onNavigate} />}
      </div>
      {ins.navTo && onNavigate && (
        <button
          onClick={() => onNavigate(ins.navTo)}
          style={{ fontSize: 14, background: 'rgba(255,255,255,0.6)', color: '#7a4f00', border: '1px solid #c8a050', borderRadius: 6, padding: '3px 10px', fontWeight: 700, cursor: 'pointer', flexShrink: 0, fontFamily: 'DM Sans, sans-serif' }}
        >
          {NAV_LABELS[ins.navTo] || 'View →'}
        </button>
      )}
    </div>
  );
}

const STATUS_STYLES = {
  researching:   { bg: '#f0ecf8', color: '#6b42a8' },
  'in-progress': { bg: '#e8eef8', color: '#1a4a8a' },
  submitted:     { bg: '#fdf0dc', color: '#7a4f00' },
  approved:      { bg: '#e8f4ef', color: '#1a4a3a' },
  declined:      { bg: '#fdecea', color: '#7a1a1a' },
  reporting:     { bg: '#e8f8f4', color: '#0a5a48' },
};

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export default function BoardDashboard({ onNavigate, onStartWorkflow, isAdmin, myName = '' }) {
  const [statusOpen, toggleStatus] = usePersistedOpen('board_status', false);
  const [comingOpen, toggleComing] = usePersistedOpen('board_coming', false);
  const [healthOpen, toggleHealth] = usePersistedOpen('board_health', false);
  const [d, setD]             = useState(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod]   = useState('month');
  // eslint-disable-next-line no-unused-vars
  const [aiLoading, setAiLoading] = useState(false);
  // AI consent (D-09): all four AI report buttons are gated by the same per-marae opt-in as Minutes and Grants.
  const [aiSettings, setAiSettings] = useState({ id: null, enabled: false });
  useEffect(() => {
    supabase.from('marae_settings').select('id, ai_drafting_enabled').maybeSingle()
      .then(({ data }) => { if (data) setAiSettings({ id: data.id, enabled: !!data.ai_drafting_enabled }); });
  }, []);
  const { ConsentModal, requestConsent } = useAiDrafting(aiSettings.id, aiSettings.enabled);
  const [aiReport, setAiReport]   = useState('');
  const [aiError, setAiError]     = useState('');
  const [showReport, setShowReport] = useState(false);
  const [finAiLoading, setFinAiLoading] = useState(false);
  const [finAiReport, setFinAiReport]   = useState('');
  const [finAiError, setFinAiError]     = useState('');
  const [showFinReport, setShowFinReport] = useState(false);
  const [compAiLoading, setCompAiLoading] = useState(false);
  const [compAiReport, setCompAiReport]   = useState('');
  const [compAiError, setCompAiError]     = useState('');
  const [showCompReport, setShowCompReport] = useState(false);
  const [compSourceList, setCompSourceList] = useState(null);
  const [tasksAiLoading, setTasksAiLoading] = useState(false);
  const [tasksAiReport, setTasksAiReport]   = useState('');
  const [tasksAiError, setTasksAiError]     = useState('');
  const [showTasksReport, setShowTasksReport] = useState(false);
  const [showKpiHistory, setShowKpiHistory] = useState(false);
  const [financeEntityFilter, setFinanceEntityFilter] = useState('all');
  const [complianceEntityFilter, setComplianceEntityFilter] = useState('all');
  const [riskEntityFilter, setRiskEntityFilter] = useState('all');
  const [reportEntityFilter, setReportEntityFilter] = useState('all');
  const [showNeverAssessedDetail, setShowNeverAssessedDetail] = useState(false);
  const [showMorePriorities, setShowMorePriorities] = useState(false);
  const [showMoreWorkflows, setShowMoreWorkflows] = useState(false);
  const [showAllWorkload, setShowAllWorkload] = useState(false);
  const [showWorkload, setShowWorkload] = useState(false);
  // Open by default: a volunteer should see what is theirs without a tap. Top three first, the rest one tap away.
  const [showMine, setShowMine] = useState(true);
  const [showAllMine, setShowAllMine] = useState(false);
  const [copied, setCopied]       = useState(false);
  const [expandedComments, setExpandedComments] = useState(new Set());
  const [showAllFull, setShowAllFull] = useState(false);
  const [showFullActions, setShowFullActions] = useState(false);
  const [showPassedRes, setShowPassedRes] = useState(false);
  const [showFullRisks, setShowFullRisks] = useState(false);

  useEffect(() => { fetchAll(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchAll() {
    setLoading(true);
    const now = new Date();
    const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const fyFrom = `${fyYear}-04-01`;
    const fyTo   = `${fyYear + 1}-03-31`;

    const [bookRes, projRes, actRes, resRes, grantRes, remRes, assetRes, taskRes, feedRes, settingsRes, compRes, goalsRes, finIncRes, finExpRes, finBudRes, finBalRes, finHealthRes, tplRes, wfInstRes, wfTaskRes, pendIncRes, irRes, riskRes, kpiRes, entitiesRes, xeroRes, hazRes] = await Promise.all([
      supabase.from('bookings').select('id, occasion, start_date, end_date, guests, status').order('start_date'),
      supabase.from('projects').select('id, name, status, progress, lead, due_date, created_at'),
      supabase.from('meeting_actions').select('id, description, assigned_to, due_date, status, meeting_id, meetings(title, meeting_date)').neq('status', 'Completed'),
      supabase.from('resolutions').select('id, resolution_number, description, date_passed, status').order('date_passed'),
      supabase.from('grants').select('id, name, funder, amount, status, deadline, owner').order('deadline'),
      supabase.from('service_reminders').select('id, type, due_date, asset_id, owner').order('due_date'),
      supabase.from('assets').select('*'),
      supabase.from('tasks').select('id, title, due_date, status, priority, assigned_to').neq('status', 'cancelled').neq('status', 'completed'),
      supabase.from('booking_feedback').select('rating_overall, experience, created_at').order('created_at', { ascending: false }),
      supabase.from('marae_settings').select('marae_name').single(),
      supabase.from('compliance_items').select('id, name, category, due_date, last_checked_date, entity_id, responsible_name, stage, renewal_months, not_applicable_at').order('due_date'),
      supabase.from('goals').select('id, name, status, target_date, responsible_name').order('target_date'),
      // Finance queries are admin-only (86d3uy01x) -- a standard trustee's
      // browser never even requests these tables, not just doesn't render
      // them; get_finance_health_score() below is the admin-independent
      // substitute that keeps the overall Health Score consistent across
      // roles without shipping any raw transaction data.
      isAdmin ? supabase.from('finance_income').select('date, description, amount, category, status, source_type, entity_id').gte('date', fyFrom).lte('date', fyTo) : Promise.resolve({ data: [] }),
      isAdmin ? supabase.from('finance_expenses').select('date, description, amount, category, status, payee, entity_id').gte('date', fyFrom).lte('date', fyTo) : Promise.resolve({ data: [] }),
      isAdmin ? supabase.from('finance_budgets').select('category, amount').eq('financial_year', fyYear) : Promise.resolve({ data: [] }),
      isAdmin ? supabase.from('finance_balance_sheet').select('cash_balance, loans, other_assets, outstanding_payments').maybeSingle() : Promise.resolve({ data: null }),
      isAdmin ? Promise.resolve({ data: null }) : supabase.rpc('get_finance_health_score').maybeSingle(),
      supabase.from('workflow_templates').select('id, name').order('name'),
      supabase.from('workflow_instances').select('id, name, status, started_at, completed_at, entity_name, trigger_type').order('started_at', { ascending: false }),
      supabase.from('tasks').select('id, workflow_instance_id, status').not('workflow_instance_id', 'is', null),
      supabase.from('finance_income').select('id').eq('source_type', 'booking').eq('amount', 0).eq('status', 'Pending'),
      supabase.from('interest_register').select('id').eq('status', 'Active'),
      supabase.from('risk_register').select('id, risk_description, risk_rating, category, status, controls, entity_id, owner, review_date').order('created_at', { ascending: false }),
      supabase.from('module_kpi_snapshots').select('snapshot_month, compliance_pct, risk_pct, assets_pct, goals_pct, health_score, net_assets, total_assets, total_liabilities').gte('snapshot_month', `${now.getFullYear()}-01-01`).lte('snapshot_month', `${now.getFullYear()}-12-31`).order('snapshot_month'),
      supabase.from('entities').select('id, name').order('name'),
      fetchXeroFinancials(),
      // Not fetched anywhere in Board View before Report #2 (14yhc7knp9n) --
      // only EmergencyPlanManager.js queried this table previously.
      supabase.from('emergency_plan_hazards').select('id, hazard_type, likely_impact, what_to_do, entity_id'),
    ]);
    // Completion history may not exist on every marae yet. If the table is missing the
    // 'no record yet' line is simply left out (never guessed), so the Board View keeps working.
    const compHistRes = await supabase.from('compliance_completions').select('compliance_item_id, done_on');
    // When an admin trustee last downloaded a copy of the records (null = never; undefined = unknown).
    let lastCopyAt;
    if (isAdmin) {
      const copyRes = await supabase.from('audit_log').select('created_at').eq('resource_type', 'records_export').order('created_at', { ascending: false }).limit(1);
      if (!copyRes.error) lastCopyAt = copyRes.data?.[0]?.created_at || null;
    }
    setD({
      lastCopyAt,
      completions:       compHistRes.error ? null : (compHistRes.data || []),
      bookings:          bookRes.data   || [],
      projects:          projRes.data   || [],
      actions:           actRes.data    || [],
      resolutions:       resRes.data    || [],
      grants:            grantRes.data  || [],
      reminders:         remRes.data    || [],
      assets:            assetRes.data  || [],
      tasks:             taskRes.data   || [],
      feedback:          feedRes.data   || [],
      maraeName:         settingsRes.data?.marae_name || 'Our Marae',
      compliance:        (compRes.data || []).filter(c => !c.not_applicable_at),
      goals:             goalsRes.data  || [],
      kpiSnapshots:      kpiRes.data    || [],
      entities:          entitiesRes.data || [],
      finIncome:         finIncRes.data  || [],
      finExpenses:       finExpRes.data  || [],
      finBudgets:        finBudRes.data  || [],
      finBalanceSheet:   finBalRes.data  || null,
      finHealthScore:    finHealthRes.data || null,
      xero:              xeroRes, // { status: 'connected'|'not_connected'|'error', totalIncome?, totalExpenses?, netProfit?, lastSyncedAt? }
      templates:         tplRes.data    || [],
      workflowInstances: wfInstRes.data  || [],
      workflowTasks:        wfTaskRes.data  || [],
      pendingIncome:        pendIncRes.data  || [],
      activeInterestCount:  (irRes.data || []).length,
      risks:                riskRes.data || [],
      emergencyHazards:     hazRes.data || [],
      fyYear,
    });
    setLoading(false);
  }

  if (loading) return <div className="loading">Loading board overview...</div>;
  if (!d) return null;

  // ─── BASE DATES ────────────────────────────────────────────────────────────

  const today    = new Date(); today.setHours(0, 0, 0, 0);
  const todayStr = new Date().toISOString().split('T')[0];
  const in7      = new Date(today); in7.setDate(in7.getDate() + 7);
  const in14     = new Date(today); in14.setDate(in14.getDate() + 14);
  const in30     = new Date(today); in30.setDate(in30.getDate() + 30);
  const in60     = new Date(today); in60.setDate(in60.getDate() + 60);

  // ─── PERIOD FILTER ─────────────────────────────────────────────────────────

  const periodStart = getPeriodStart(period);

  function inPeriod(val) {
    if (!periodStart) return true;
    if (!val) return false;
    const str = typeof val === 'string' ? (val.includes('T') ? val : val + 'T12:00:00') : val.toISOString();
    return new Date(str) >= periodStart;
  }

  // Period-scoped data
  const periodBookings      = d.bookings.filter(b => b.status === 'approved' && inPeriod(b.start_date));
  const periodFeedback      = d.feedback.filter(f => inPeriod(f.created_at));
  const periodFeedbackScores = periodFeedback.filter(f => f.rating_overall);
  const periodApprovedGrants = d.grants.filter(g => g.status === 'approved' && inPeriod(g.deadline));
  const periodProjects      = d.projects.filter(p => p.status === 'active');
  const periodUpcoming      = periodBookings.filter(b => b.start_date >= todayStr).slice(0, 5);
  // Not actually period-scoped, despite living in this block: an open
  // application is a current-state fact, not a period-bound activity, so
  // Period only applies to periodApprovedGrants (money secured in a
  // period) above. Period-filtering this list hid genuinely open grants
  // whose deadline had already passed.
  const periodPipeline      = d.grants.filter(g => !['approved','declined'].includes(g.status));

  // Stage 2 (86d41pc93) StatusCard. New section-level logic -- Grants Pipeline
  // previously had no aggregate red/amber/green status at all, only per-item
  // deadline badges. Reuses the same urgent (<=14d) threshold already used
  // per-item below; 30d is a new amber threshold, not previously present.
  const grantsDaysLeftArr  = periodPipeline.map(g => g.deadline ? Math.ceil((new Date(g.deadline + 'T12:00:00') - today) / 86400000) : null);
  const grantsUrgentCount  = grantsDaysLeftArr.filter(dl => dl !== null && dl >= 0 && dl <= 14).length;
  const grantsWatchCount   = grantsDaysLeftArr.filter(dl => dl !== null && dl > 14 && dl <= 30).length;
  const grantsLevel =
    periodPipeline.length === 0 ? 'grey' :
    grantsUrgentCount > 0 ? 'red' :
    grantsWatchCount > 0 ? 'amber' :
    'green';
  const grantsNumber =
    grantsLevel === 'grey' ? '—' :
    grantsLevel === 'red' ? grantsUrgentCount :
    grantsLevel === 'amber' ? grantsWatchCount :
    periodPipeline.length;
  const grantsMessage =
    grantsLevel === 'grey' ? 'No active grant applications' :
    grantsLevel === 'red' ? `deadline${grantsUrgentCount !== 1 ? 's' : ''} within 14 days` :
    grantsLevel === 'amber' ? `deadline${grantsWatchCount !== 1 ? 's' : ''} within 30 days` :
    `application${periodPipeline.length !== 1 ? 's' : ''} in pipeline, nothing urgent`;
  const periodComments      = periodFeedback.filter(f => f.experience).slice(0, 3);

  // ─── PERIOD-INDEPENDENT (always current-state) ─────────────────────────────

  const assetMap = {};
  d.assets.forEach(a => { assetMap[a.id] = a.name; });

  // ─── FINANCIAL HEALTH ──────────────────────────────────────────────────────
  const xeroConnected    = d.xero?.status === 'connected';
  const finTotalIncome   = xeroConnected ? d.xero.profitAndLoss.totalIncome   : (d.finIncome   || []).reduce((s, r) => s + parseFloat(r.amount || 0), 0);
  const finTotalExpenses = xeroConnected ? d.xero.profitAndLoss.totalExpenses : (d.finExpenses || []).reduce((s, r) => s + parseFloat(r.amount || 0), 0);
  const finNet           = xeroConnected ? d.xero.profitAndLoss.netProfit     : finTotalIncome - finTotalExpenses;
  const finBudgetMap     = {};
  (d.finBudgets || []).forEach(b => { finBudgetMap[b.category] = parseFloat(b.amount || 0); });
  const finSpentMap = {};
  (d.finExpenses || []).forEach(e => { finSpentMap[e.category] = (finSpentMap[e.category] || 0) + parseFloat(e.amount || 0); });
  const finOverBudgetCats = Object.entries(finBudgetMap)
    .filter(([cat, bud]) => bud > 0 && (finSpentMap[cat] || 0) > bud)
    .map(([cat]) => cat);

  // Panel-scoped: only the Financial Health panel's income/expense/net tiles respect
  // financeEntityFilter. When Xero is connected, totals come from Xero's P&L and can't be
  // decomposed by entity_id - the filter dropdown is hidden entirely in that case (see
  // rightContent below), so this branch is unreachable but kept honest rather than assumed.
  // finOverBudgetCats stays unfiltered either way - budgets aren't entity-specific in the schema.
  const financeForPanel = xeroConnected
    ? null
    : (financeEntityFilter === 'all'
        ? { income: d.finIncome || [], expenses: d.finExpenses || [] }
        : {
            income:   (d.finIncome   || []).filter(r => r.entity_id === financeEntityFilter || r.entity_id === null),
            expenses: (d.finExpenses || []).filter(r => r.entity_id === financeEntityFilter || r.entity_id === null),
          });
  const panelFinTotalIncome   = xeroConnected ? finTotalIncome   : financeForPanel.income.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
  const panelFinTotalExpenses = xeroConnected ? finTotalExpenses : financeForPanel.expenses.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
  const panelFinNet           = xeroConnected ? finNet : panelFinTotalIncome - panelFinTotalExpenses;

  // Stage 2 (86d41pc93) StatusCard. No amber -- budget status is binary
  // (within/over) in the current data, no medium-risk threshold exists.
  const financeLevel =
    (panelFinTotalIncome === 0 && panelFinTotalExpenses === 0) ? 'grey' :
    (finOverBudgetCats.length > 0 || panelFinNet < 0) ? 'red' :
    'green';
  const financeNumber =
    financeLevel === 'grey' ? '—' :
    `${panelFinNet >= 0 ? '+' : '-'}$${(Math.abs(panelFinNet) / 1000).toFixed(1)}k`;
  const financeMessage =
    financeLevel === 'grey' ? 'No finance data recorded' :
    financeLevel === 'red' ? (finOverBudgetCats.length > 0 ? `${finOverBudgetCats.length} categor${finOverBudgetCats.length !== 1 ? 'ies' : 'y'} over budget` : 'net deficit') :
    'net surplus, within budget';
  const fyLabelStr = `${d.fyYear}/${String(d.fyYear + 1).slice(2)}`;

  const zeroStockItems     = d.assets.filter(a => a.category === 'Inventory' && a.quantity != null && a.quantity === 0);
  const { overdue: overdueCompliance, dueSoon: dueSoonCompliance, neverAssessed: neverAssessedCompliance, compliancePct } = getComplianceStatus(d.compliance);

  // Panel-scoped: only the Compliance Tracker panel itself respects complianceEntityFilter.
  // Health Score and insight banners deliberately keep reading the unfiltered variables
  // above - a panel-local dropdown shouldn't silently change numbers the user isn't looking at.
  const complianceForPanel = complianceEntityFilter === 'all'
    ? d.compliance
    : d.compliance.filter(c => c.entity_id === complianceEntityFilter || c.entity_id === null);
  const {
    overdue: panelOverdueCompliance,
    dueSoon: panelDueSoonCompliance,
    neverAssessed: panelNeverAssessedCompliance,
    compliant: panelCompliantComplianceArr,
    compliancePct: panelCompliancePct,
  } = getComplianceStatus(complianceForPanel);

  // Stage 2 (86d41pc93) unified StatusCard — red > amber > grey > green, first match wins.
  // Amber-on-due-soon-only is a deliberate behavior change from the old collapsed view,
  // which silently folded due-soon-only into the all-clear state.
  const complianceLevel =
    complianceForPanel.length === 0 ? 'grey' :
    panelOverdueCompliance.length > 0 ? 'red' :
    panelDueSoonCompliance.length > 0 ? 'amber' :
    panelNeverAssessedCompliance.length > 0 ? 'grey' :
    'green';
  const complianceNumber =
    complianceForPanel.length === 0 ? '—' :
    complianceLevel === 'red' ? panelOverdueCompliance.length :
    complianceLevel === 'amber' ? panelDueSoonCompliance.length :
    complianceLevel === 'grey' ? panelNeverAssessedCompliance.length :
    `${panelCompliancePct}%`;
  const complianceMessage =
    complianceForPanel.length === 0 ? 'No compliance items set up' :
    complianceLevel === 'red' ? `item${panelOverdueCompliance.length !== 1 ? 's' : ''} overdue` :
    complianceLevel === 'amber' ? `item${panelDueSoonCompliance.length !== 1 ? 's' : ''} due within 30 days` :
    complianceLevel === 'grey' ? `item${panelNeverAssessedCompliance.length !== 1 ? 's' : ''} not yet assessed` :
    `${complianceForPanel.length} item${complianceForPanel.length !== 1 ? 's' : ''} tracked, all clear`;

  // Emergency Preparedness — high-priority check (overdue OR no due_date set)
  const epCompliance      = d.compliance.filter(c => c.category === 'emergency_preparedness');
  const epOverdue         = epCompliance.filter(c => c.due_date && new Date(c.due_date + 'T12:00:00') < today);
  const epNotScheduled    = epCompliance.filter(c => !c.due_date);
  const epUrgentCount     = epOverdue.length + epNotScheduled.length;

  // Goals traffic light (matches GoalsReporting.js logic)
  function goalLight(g) {
    const t = g.target_date ? new Date(g.target_date + 'T12:00:00') : null;
    if (g.status === 'completed') return 'green';
    if (g.status === 'at_risk') return 'orange';
    if (g.status === 'not_started') return (t && t < today) ? 'red' : 'green';
    if (t && t < today) return 'red';
    if (t && t <= in14) return 'orange';
    return 'green';
  }
  const goalsBehind   = d.goals.filter(g => goalLight(g) === 'red');
  const goalsAtRisk   = d.goals.filter(g => goalLight(g) === 'orange');
  const goalsOnTrack  = d.goals.filter(g => goalLight(g) === 'green');
  const goalsComplete = d.goals.filter(g => g.status === 'completed');
  const activeGoals             = d.goals.filter(g => g.status !== 'not_started');
  const goalsOnTrackOrComplete   = activeGoals.filter(g => goalLight(g) === 'green' || g.status === 'completed');
  // null (not 100) when there are no active goals -- same fix as
  // compliancePct/riskPct (flagged 2026-09-13, was showing a fake 100 in
  // Performance History while Opeke genuinely had zero goals).
  const goalsPct                 = activeGoals.length ? Math.round((goalsOnTrackOrComplete.length / activeGoals.length) * 100) : null;

  // Stage 2 (86d41pc93) StatusCard.
  const goalsLevel =
    d.goals.length === 0 ? 'grey' :
    goalsBehind.length > 0 ? 'red' :
    goalsAtRisk.length > 0 ? 'amber' :
    'green';
  const goalsNumber =
    d.goals.length === 0 ? '—' :
    goalsLevel === 'red' ? goalsBehind.length :
    goalsLevel === 'amber' ? goalsAtRisk.length :
    goalsPct === null ? '—' :
    `${goalsPct}%`;
  const goalsMessage =
    d.goals.length === 0 ? 'No strategic goals set' :
    goalsLevel === 'red' ? `goal${goalsBehind.length !== 1 ? 's' : ''} behind` :
    goalsLevel === 'amber' ? `goal${goalsAtRisk.length !== 1 ? 's' : ''} at risk` :
    'on track or completed';
  const overdueReminders  = d.reminders.filter(r => r.due_date && new Date(r.due_date + 'T12:00:00') < today);
  const assetsWithOverdue = new Set(overdueReminders.map(r => r.asset_id));
  // null (not 100) when there are no assets -- same fix as
  // compliancePct/riskPct (flagged 2026-09-13, was showing a fake 100 in
  // Performance History while Opeke genuinely had zero assets).
  const compliantPct      = d.assets.length ? Math.round(((d.assets.length - assetsWithOverdue.size) / d.assets.length) * 100) : null;
  const upcomingReminders = d.reminders.filter(r => r.due_date && new Date(r.due_date + 'T12:00:00') <= in60).sort((a, b) => new Date(a.due_date) - new Date(b.due_date));

  // Stage 2 (86d41pc93) StatusCard. New section-level logic -- Service
  // Reminders previously had no aggregate red/amber/green status, only
  // per-item Overdue/Due Soon badges.
  const srOverdueCount = upcomingReminders.filter(r => new Date(r.due_date + 'T12:00:00') < today).length;
  const srDueSoonCount = upcomingReminders.length - srOverdueCount;
  const serviceLevel =
    d.assets.length === 0 ? 'grey' :
    srOverdueCount > 0 ? 'red' :
    srDueSoonCount > 0 ? 'amber' :
    'green';
  const serviceNumber =
    serviceLevel === 'grey' ? '—' :
    serviceLevel === 'red' ? srOverdueCount :
    serviceLevel === 'amber' ? srDueSoonCount :
    `${compliantPct}%`;
  const serviceMessage =
    serviceLevel === 'grey' ? 'No assets tracked' :
    serviceLevel === 'red' ? `reminder${srOverdueCount !== 1 ? 's' : ''} overdue` :
    serviceLevel === 'amber' ? `reminder${srDueSoonCount !== 1 ? 's' : ''} due within 60 days` :
    'assets compliant, no overdue reminders';
  const actionsSorted     = [...d.actions].sort((a, b) => {
    const ao = a.due_date && new Date(a.due_date + 'T12:00:00') < today;
    const bo = b.due_date && new Date(b.due_date + 'T12:00:00') < today;
    return ao === bo ? 0 : ao ? -1 : 1;
  });

  // ─── ALERTS (always current — not period-filtered) ─────────────────────────

  // Separate UPCOMING tasks (Medium / amber) from true OVERDUE tasks (High / red)
  const upcomingAutoTasks = d.tasks.filter(t => t.title.startsWith('UPCOMING: '));
  const overdueTasks      = d.tasks.filter(t => !t.title.startsWith('UPCOMING: ') && t.due_date && new Date(t.due_date + 'T12:00:00') < today);
  const overdueProjects   = d.projects.filter(p => p.status !== 'completed' && p.due_date && new Date(p.due_date + 'T12:00:00') < today);
  const urgentGrants      = d.grants.filter(g => g.deadline && !['approved','declined'].includes(g.status) && new Date(g.deadline + 'T12:00:00') >= today && new Date(g.deadline + 'T12:00:00') <= in14);
  const pendingBookings   = d.bookings.filter(b => b.status === 'pending');

  const highOpenRisks = (d.risks || []).filter(r => r.risk_rating === 'High' && r.status !== 'Closed');
  const { riskPct } = getRiskStatus(d.risks || []);

  // Panel-scoped: only the Risk Register panel itself respects riskEntityFilter.
  // The outer d.risks.length > 0 gate that decides whether the panel (and its
  // dropdown) renders at all stays unfiltered - filtering to zero shouldn't hide
  // the only control that lets the trustee switch back to "All Entities".
  const risksForPanel = riskEntityFilter === 'all'
    ? (d.risks || [])
    : (d.risks || []).filter(r => r.entity_id === riskEntityFilter || r.entity_id === null);
  const panelHighOpenRisks = risksForPanel.filter(r => r.risk_rating === 'High' && r.status !== 'Closed');
  const panelOpenRisks = risksForPanel.filter(r => r.status !== 'Closed');
  const panelOpenRisksWithControls = panelOpenRisks.filter(r => r.controls);
  const panelRiskControlsPct = panelOpenRisks.length ? Math.round((panelOpenRisksWithControls.length / panelOpenRisks.length) * 100) : 100;
  const { riskPct: panelRiskPct } = getRiskStatus(risksForPanel);

  // Stage 2 (86d41pc93) StatusCard. Behavior change: an empty risk register
  // now renders a grey card instead of not rendering at all, for consistency
  // with Compliance's empty-state handling. Amber added (86d3taxdw) for open
  // risks with low documented-controls coverage -- previously the calm green
  // state was gated purely on risk_rating, blind to riskControlsPct entirely.
  const LOW_CONTROLS_THRESHOLD = 50; // % of open risks with controls, below which amber fires
  const riskLevel =
    risksForPanel.length === 0 ? 'grey' :
    panelHighOpenRisks.length > 0 ? 'red' :
    (panelOpenRisks.length > 0 && panelRiskControlsPct < LOW_CONTROLS_THRESHOLD) ? 'amber' :
    'green';
  const riskNumber =
    risksForPanel.length === 0 ? '—' :
    riskLevel === 'red' ? panelHighOpenRisks.length :
    riskLevel === 'amber' ? `${panelRiskControlsPct}%` :
    `${panelRiskPct}%`;
  const riskMessage =
    risksForPanel.length === 0 ? 'No risks set up' :
    riskLevel === 'red' ? `high-rated risk${panelHighOpenRisks.length !== 1 ? 's' : ''} open` :
    riskLevel === 'amber' ? 'open risks lack documented controls' :
    'clear of high-rated risks';

  // ─── ENTITY REPORT (deliberately independent of the 3 panel filters above —
  // those are separate per-panel view state and can genuinely disagree; the
  // report needs one unambiguous answer, so it gets its own selector and its
  // own full-register data, not the panels' curated-exceptions subsets) ──────
  const reportCompliance = reportEntityFilter === 'all'
    ? d.compliance
    : d.compliance.filter(c => c.entity_id === reportEntityFilter || c.entity_id === null);
  const reportRisks = reportEntityFilter === 'all'
    ? (d.risks || [])
    : (d.risks || []).filter(r => r.entity_id === reportEntityFilter || r.entity_id === null);
  const reportHazards = reportEntityFilter === 'all'
    ? (d.emergencyHazards || [])
    : (d.emergencyHazards || []).filter(h => h.entity_id === reportEntityFilter || h.entity_id === null);
  const reportFinance = xeroConnected
    ? null
    : (reportEntityFilter === 'all'
        ? { income: d.finIncome || [], expenses: d.finExpenses || [] }
        : {
            income:   (d.finIncome   || []).filter(r => r.entity_id === reportEntityFilter || r.entity_id === null),
            expenses: (d.finExpenses || []).filter(r => r.entity_id === reportEntityFilter || r.entity_id === null),
          });
  // Physical assets only - Inventory already has its own dedicated, entity-aware
  // print feature (Stocktake), kept separate rather than duplicated here.
  const reportPhysicalAssets = d.assets.filter(a => a.category !== 'Inventory');
  const reportAssets = reportEntityFilter === 'all'
    ? reportPhysicalAssets
    : reportPhysicalAssets.filter(a => a.entity_id === reportEntityFilter || a.entity_id === null);

  // ─── HEALTH SCORE ──────────────────────────────────────────────────────────
  const scorableTasks  = d.tasks.filter(t => !t.title?.startsWith('UPCOMING: '));
  // Only rows with a genuine nonzero amount count as real financial
  // activity -- a raw row count let zero-amount rows silently pass the
  // gate and score a perfect 20/20 off no real data (flagged 2026-08-23).
  const hsRealFinRecords = [...(d.finIncome || []), ...(d.finExpenses || [])].filter(r => parseFloat(r.amount || 0) !== 0);

  const hsCategories = [];

  // Gate on assessed items, not raw row count -- a register that's 100%
  // never-assessed has no real basis for a Compliance score, same
  // discipline as the Finance/Goals fix above (flagged 2026-08-23).
  const hsAssessedCompliance = d.compliance.length - neverAssessedCompliance.length;

  if (hsAssessedCompliance >= 3) {
    hsCategories.push({
      name: 'Compliance',
      score: Math.round(25 * (getWeightedCompliancePct(d.compliance) ?? compliancePct) / 100),
      max: 25,
      detail: [
        overdueCompliance.length > 0 && `${overdueCompliance.length} overdue`,
        neverAssessedCompliance.length > 0 && `${neverAssessedCompliance.length} not yet assessed`,
      ].filter(Boolean).join(', ') || 'All compliance items up to date',
    });
  }

  if ((d.risks || []).length >= 1) {
    hsCategories.push({
      name: 'Risk',
      score: Math.round(20 * riskPct / 100),
      max: 20,
      detail: highOpenRisks.length > 0 ? `${highOpenRisks.length} high-rated risk${highOpenRisks.length !== 1 ? 's' : ''} still open` : 'No open high-rated risks',
    });
  }

  // Tasks and Finance: unchanged from TrusteeDashboard.js's current logic -
  // not yet reconciled with Board View (Parts 3-4, pending), moved as-is.
  if (scorableTasks.length >= 3) {
    hsCategories.push({
      name: 'Tasks',
      score: Math.round(20 * ((scorableTasks.length - overdueTasks.length) / scorableTasks.length)),
      max: 20,
      detail: overdueTasks.length > 0 ? `${overdueTasks.length} task${overdueTasks.length !== 1 ? 's' : ''} overdue` : 'No overdue tasks',
    });
  }

  // Admin trustees compute this from real fetched rows (exact dollar detail).
  // Standard trustees never fetch those rows at all (86d3uy01x) -- their
  // score comes from get_finance_health_score() instead, same 0/10/20 scale
  // so the overall Health Score stays consistent across roles, but the
  // detail text stays dollar-free -- exposing the real deficit amount here
  // would just reopen the same leak the RLS restriction closes.
  if (isAdmin) {
    if (hsRealFinRecords.length >= 3) {
      let finScore = 0;
      if (finNet >= 0) finScore = 20;
      else if (finTotalIncome > 0 && Math.abs(finNet) < finTotalIncome * 0.1) finScore = 10;
      hsCategories.push({
        name: 'Finance',
        score: finScore,
        max: 20,
        detail: finNet >= 0 ? 'Finances in surplus' : `Running a deficit of $${Math.abs(Math.round(finNet)).toLocaleString()}`,
      });
    }
  } else if (d.finHealthScore?.has_enough_data) {
    const finDetail = {
      surplus: 'Finances in surplus',
      near_breakeven_deficit: 'Running a small deficit',
      deficit: 'Running a deficit',
    }[d.finHealthScore.status] || 'Finances in surplus';
    hsCategories.push({
      name: 'Finance',
      score: d.finHealthScore.score,
      max: 20,
      detail: finDetail,
    });
  }

  // Health-Score-scoped: a goal with no target_date and no real status
  // (not 'completed'/'at_risk') falls through goalLight()'s default and
  // silently scores as "on track" with zero real tracking behind it --
  // excluded here the same way never-assessed compliance items are
  // excluded from compliancePct's denominator (flagged 2026-08-23).
  const hsTrackedGoals   = activeGoals.filter(g => g.target_date || ['completed', 'at_risk'].includes(g.status));
  const hsGoalsOnTrack   = hsTrackedGoals.filter(g => goalLight(g) === 'green' || g.status === 'completed');
  const hsUntrackedGoals = activeGoals.length - hsTrackedGoals.length;

  if (hsTrackedGoals.length >= 1) {
    const goalsBehindCount = hsTrackedGoals.length - hsGoalsOnTrack.length;
    hsCategories.push({
      name: 'Goals',
      score: Math.round(15 * (hsGoalsOnTrack.length / hsTrackedGoals.length)),
      max: 15,
      detail: [
        goalsBehindCount > 0 && `${goalsBehindCount} goal${goalsBehindCount !== 1 ? 's' : ''} not on track`,
        hsUntrackedGoals > 0 && `${hsUntrackedGoals} without a target date`,
      ].filter(Boolean).join(', ') || 'All goals on track',
    });
  }

  // Stage readiness (Start here / Next / Later): shown only when the register
  // has staged items. Display-only -- the headline score above is unchanged.
  const hsStageRows = [1, 2, 3].map(n => {
    const st = getComplianceStatus(d.compliance.filter(i => i.stage === n));
    const assessed = st.total - st.neverAssessed.length;
    return { n, total: st.total, overdue: st.overdue.length, notAssessed: st.neverAssessed.length, compliant: st.compliant.length + st.dueSoon.length, assessed };
  }).filter(r => r.total > 0);
  const HS_STAGE_LABEL = { 1: 'Start here', 2: 'Next', 3: 'Later' };

  // Honest-score line (14 Dec 2026): say what the score leaves out, so a high
  // number never reads as "everything is fine". Display only -- the score
  // maths above is unchanged.
  const hsHas = (name) => hsCategories.some(c => c.name === name);
  const hsLeftOut = [
    !hsHas('Compliance') && d.compliance.length > 0 && `Compliance: ${neverAssessedCompliance.length} of ${d.compliance.length} items not yet assessed`,
    hsHas('Compliance') && neverAssessedCompliance.length > 0 && `Compliance: scored on the ${hsAssessedCompliance} assessed items only; ${neverAssessedCompliance.length} not yet assessed`,
    !hsHas('Finance') && 'Finance: not enough finance data yet',
    !hsHas('Goals') && 'Goals: none with a target date yet',
    !hsHas('Risk') && 'Risk: no risks recorded yet',
    !hsHas('Tasks') && 'Tasks: fewer than 3 tasks recorded',
    epUrgentCount > 0 && `Emergency Preparedness: ${epUrgentCount} item${epUrgentCount !== 1 ? 's' : ''} overdue or not scheduled`,
  ].filter(Boolean);

  const hsInsufficient = hsCategories.length < 2;
  const hsRawTotal    = hsCategories.reduce((s, c) => s + c.score, 0);
  const hsMaxTotal     = hsCategories.reduce((s, c) => s + c.max, 0);
  const hsFinalScore   = hsMaxTotal ? Math.round((hsRawTotal / hsMaxTotal) * 100) : 0;

  // Health Score breakdown dots -- reuses the same 4 levels as the summary
  // strip for Compliance/Risk/Finance/Goals. Tasks has no level anywhere
  // else in this file; this new 2-state threshold mirrors hsCategories'
  // own Tasks scoring above (overdueTasks.length), just expressed as a dot.
  const tasksLevel = overdueTasks.length > 0 ? 'red' : 'green';
  const HS_ICON  = { Compliance: '📋', Risk: '🛡️', Tasks: '📝', Finance: '📊', Goals: '🎯' };
  const HS_LEVEL = { Compliance: complianceLevel, Risk: riskLevel, Tasks: tasksLevel, Finance: financeLevel, Goals: goalsLevel };

  const ALERTS = [
    epUrgentCount              && { label: `🆘 Emergency Preparedness — ${epUrgentCount} item${epUrgentCount !== 1 ? 's' : ''} overdue or not scheduled`, level: 'red', tab: 'compliance' },
    overdueCompliance.length   && { label: `${overdueCompliance.length} compliance item${overdueCompliance.length !== 1 ? 's' : ''} overdue`, level: 'red', tab: 'compliance' },
    highOpenRisks.length       && { label: `⚠️ ${highOpenRisks.length} high-rated risk${highOpenRisks.length !== 1 ? 's' : ''} open — review Risk Register`, level: 'red', tab: 'risks' },
    goalsBehind.length         && { label: `${goalsBehind.length} strategic goal${goalsBehind.length !== 1 ? 's' : ''} behind schedule`, level: 'red', tab: 'goals' },
    overdueTasks.length        && { label: `${overdueTasks.length} overdue task${overdueTasks.length !== 1 ? 's' : ''}`, level: 'red', tab: 'tasks' },
    overdueProjects.length     && { label: `${overdueProjects.length} overdue project${overdueProjects.length !== 1 ? 's' : ''}`, level: 'red', tab: 'projects' },
    overdueReminders.length    && { label: `${overdueReminders.length} overdue service reminder${overdueReminders.length !== 1 ? 's' : ''}`, level: 'red', tab: 'assets' },
    dueSoonCompliance.length   && { label: `${dueSoonCompliance.length} compliance item${dueSoonCompliance.length !== 1 ? 's' : ''} due within 30 days`, level: 'amber', tab: 'compliance' },
    goalsAtRisk.length         && { label: `${goalsAtRisk.length} strategic goal${goalsAtRisk.length !== 1 ? 's' : ''} at risk`, level: 'amber', tab: 'goals' },
    urgentGrants.length        && { label: `${urgentGrants.length} grant deadline${urgentGrants.length !== 1 ? 's' : ''} within 14 days`, level: 'amber', tab: 'grants' },
    upcomingAutoTasks.length   && { label: `${upcomingAutoTasks.length} upcoming deadline${upcomingAutoTasks.length !== 1 ? 's' : ''} flagged — review before they become overdue`, level: 'amber', tab: 'tasks' },
    finOverBudgetCats.length   && { label: `${finOverBudgetCats.length} budget categor${finOverBudgetCats.length !== 1 ? 'ies' : 'y'} over limit — review finance`, level: 'amber', tab: 'finance' },
    pendingBookings.length     && { label: `${pendingBookings.length} booking${pendingBookings.length !== 1 ? 's' : ''} awaiting approval`, level: 'amber', tab: 'bookings' },
    zeroStockItems.length      && { label: `📦 ${zeroStockItems.length} inventory item${zeroStockItems.length !== 1 ? 's' : ''} out of stock — restock before next booking`, level: 'amber', tab: 'assets' },
  ].filter(Boolean);


  // ─── KPI TILES (period-filtered) ───────────────────────────────────────────

  const avgRating        = periodFeedbackScores.length ? (periodFeedbackScores.reduce((s, f) => s + f.rating_overall, 0) / periodFeedbackScores.length) : null;
  const approvedGrantsAmt = periodApprovedGrants.reduce((s, g) => s + (g.amount || 0), 0);
  const pl               = PERIOD_LABEL[period];

  const todayDisplay = new Date().toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  // ─── WORKFLOW INSIGHT CALCULATIONS ────────────────────────────────────────

  const monthStart       = new Date(today.getFullYear(), today.getMonth(), 1);
  const fourteenDaysAgo  = new Date(today); fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);

  const workloadRollup = aggregateByAssignee(normalizeItems({
    compliance_items:  d.compliance,
    tasks:              d.tasks,
    risk_register:       d.risks,
    service_reminders:  d.reminders,
    meeting_actions:     d.actions,
    goals:               d.goals,
  }));
  // "Your open items" line + your row first in the Workload panel (same data, no new screen).
  const unownedCount = countUnowned({
    compliance_items: d.compliance, tasks: d.tasks, risk_register: d.risks,
    service_reminders: d.reminders, meeting_actions: d.actions, goals: d.goals,
  });
  const meKey = (myName || '').trim().toLowerCase();
  const myRow = meKey ? workloadRollup.find(w => (w.name || '').trim().toLowerCase() === meKey) : null;
  const workloadRows = myRow ? [myRow, ...workloadRollup.filter(w => w !== myRow)] : workloadRollup;
  const activeWorkflows             = (d.workflowInstances || []).filter(w => w.status === 'active');
  const completedWorkflowsThisMonth = (d.workflowInstances || []).filter(w =>
    w.status === 'complete' && w.completed_at && new Date(w.completed_at) >= monthStart
  );

  const completedTasksByInstance = {};
  (d.workflowTasks || []).forEach(t => {
    if (t.status === 'completed' && t.workflow_instance_id) {
      if (!completedTasksByInstance[t.workflow_instance_id]) completedTasksByInstance[t.workflow_instance_id] = [];
      completedTasksByInstance[t.workflow_instance_id].push(t);
    }
  });

  const stalledWorkflows = activeWorkflows.filter(w => {
    if (!w.started_at || new Date(w.started_at) > fourteenDaysAgo) return false;
    return (completedTasksByInstance[w.id] || []).length === 0;
  });

  const activeWorkflowsWithSource  = activeWorkflows.filter(w => w.entity_name);
  const pendingBookingIncomeCount   = (d.pendingIncome || []).length;

  // ─── SMART INSIGHTS ────────────────────────────────────────────────────────

  const redInsights   = [];
  const amberInsights = [];
  const greenInsights = [];

  // RED — Emergency Preparedness first (highest priority)
  if (epUrgentCount > 0)
    redInsights.unshift({ text: `🆘 Emergency Preparedness: ${epUrgentCount} item${epUrgentCount !== 1 ? 's' : ''} are overdue or not yet scheduled — marae may not be ready for a civil defence event`, navTo: 'compliance' });

  if (overdueCompliance.length > 0) {
    if (overdueCompliance.length <= 3) {
      const names = overdueCompliance.map(c => c.name);
      const text = overdueCompliance.length === 1
        ? `${names[0]} overdue ${Math.floor((today - new Date(overdueCompliance[0].due_date + 'T12:00:00')) / 86400000)} days`
        : `${overdueCompliance.length} overdue: ${names.join(', ')}`;
      redInsights.push({ text, navTo: 'compliance' });
    } else {
      redInsights.push({ text: `${overdueCompliance.length} compliance obligations are overdue — arrange renewals immediately`, navTo: 'compliance' });
    }
  }

  if (goalsBehind.length > 0) {
    if (goalsBehind.length <= 3) {
      const names = goalsBehind.map(g => g.name);
      const text = goalsBehind.length === 1
        ? `${names[0]} is behind schedule`
        : `${goalsBehind.length} behind schedule: ${names.join(', ')}`;
      redInsights.push({ text, navTo: 'goals' });
    } else {
      redInsights.push({ text: `${goalsBehind.length} strategic goals are behind schedule — review and update plans`, navTo: 'goals' });
    }
  }

  if (overdueTasks.length > 0) {
    if (overdueTasks.length <= 3) {
      const text = overdueTasks.length === 1
        ? `'${overdueTasks[0].title}' overdue${overdueTasks[0].assigned_to ? ` — ${overdueTasks[0].assigned_to}` : ''}`
        : `${overdueTasks.length} overdue: ${overdueTasks.map(t => `'${t.title}'`).join(', ')}`;
      redInsights.push({ text, navTo: 'tasks' });
    } else {
      redInsights.push({ text: `${overdueTasks.length} overdue tasks — follow up with assignees immediately`, navTo: 'tasks' });
    }
  }
const overdueActions = d.actions.filter(a => a.due_date && new Date(a.due_date + 'T12:00:00') < today);
  // overdueActions is surfaced in Decisions Required in full, and separately
  // as a single "worst item" via buildFocusItems (see INSIGHTS_ALL below) —
  // a deliberate duplication kept from the 8/26 Top Priorities/Decisions
  // Required dedup, not reintroduced by the 14yhc7kp7xg merge.
  const grantsUrgent = d.grants.filter(g => g.deadline && !['approved','declined'].includes(g.status) && new Date(g.deadline + 'T12:00:00') >= today && new Date(g.deadline + 'T12:00:00') <= in7);
  // grantsUrgent is surfaced in Decisions Required — not duplicated into Top Priorities
  const openResolutions = d.resolutions.filter(r => !['Completed', 'Cancelled'].includes(r.status));
  // 14 Dec 2026: a resolution that has simply been passed is not a decision still
  // waiting on the board. Keep it listed (nothing hidden) but folded away, and
  // out of the headline count, so real overdue items stand out.
  const passedResolutions  = openResolutions.filter(r => String(r.status || '').toLowerCase() === 'passed');
  const pendingResolutions = openResolutions.filter(r => String(r.status || '').toLowerCase() !== 'passed');
  const shownResolutions   = showPassedRes ? openResolutions : pendingResolutions;
  // openResolutions is surfaced in Decisions Required — not duplicated into Top Priorities

  // overdueReminders' single-worst-item-with-owner insight now comes from
  // buildFocusItems (see INSIGHTS_ALL below) instead of the aggregate-count
  // text this block used to push — the two were the same underlying signal
  // shown twice with no owner info in this version, so this block is removed
  // rather than kept alongside it.

  const criticalAssets = d.assets.filter(a => a.condition === 'critical');
  criticalAssets.forEach(a => {
    redInsights.unshift({ text: `🔴 ${a.name} is in Critical condition — arrange replacement or repair immediately${a.replacement_cost ? ` (Est. replacement cost: $${Number(a.replacement_cost).toLocaleString()})` : ''}`, navTo: 'assets' });
  });

  const in2yr = new Date(today); in2yr.setFullYear(in2yr.getFullYear() + 2);
  const assetsNearReplacement = d.assets.filter(a =>
    a.replacement_date &&
    new Date(a.replacement_date + 'T12:00:00') >= today &&
    new Date(a.replacement_date + 'T12:00:00') <= in2yr
  );
  assetsNearReplacement.forEach(a => {
    const yrs = ((new Date(a.replacement_date + 'T12:00:00') - today) / (1000 * 60 * 60 * 24 * 365)).toFixed(1);
    amberInsights.push({ text: `${a.name} due for replacement in ${yrs} year${yrs === '1.0' ? '' : 's'}${a.replacement_cost ? ` — est. $${Number(a.replacement_cost).toLocaleString()}` : ''}`, navTo: 'assets' });
  });

  if (stalledWorkflows.length === 1)
    redInsights.push({ text: `Workflow "${stalledWorkflows[0].name}" has had no progress in 14+ days — check if it needs attention`, navTo: 'workflows' });
  else if (stalledWorkflows.length > 1)
    redInsights.push({ text: `${stalledWorkflows.length} workflows have had no progress in 14+ days: ${stalledWorkflows.map(w => w.name).join(', ')}`, navTo: 'workflows' });

 // AMBER
  if (zeroStockItems.length > 0)
    amberInsights.push({ text: `📦 ${zeroStockItems.length} out of stock: ${zeroStockItems.map(a => a.name).join(', ')}`, navTo: 'assets' });

  // pendingBookings is surfaced in Decisions Required — not duplicated into Top Priorities
  if (pendingBookingIncomeCount > 0)
    amberInsights.push({ text: `${pendingBookingIncomeCount} booking income record${pendingBookingIncomeCount !== 1 ? 's need' : ' needs'} the hire fee entered — update in Finance`, navTo: 'finance' });

  if (activeWorkflowsWithSource.length === 1)
    amberInsights.push({ text: `Active: ${activeWorkflowsWithSource[0].name} (from ${activeWorkflowsWithSource[0].entity_name})`, navTo: 'workflows' });
  else if (activeWorkflowsWithSource.length > 1)
    amberInsights.push({ text: `${activeWorkflowsWithSource.length} active workflows running — ${activeWorkflowsWithSource.slice(0, 2).map(w => `${w.name} (from ${w.entity_name})`).join(', ')}${activeWorkflowsWithSource.length > 2 ? ` +${activeWorkflowsWithSource.length - 2} more` : ''}`, navTo: 'workflows' });


  const grantsSoon = d.grants.filter(g => g.deadline && !['approved','declined'].includes(g.status) && new Date(g.deadline + 'T12:00:00') > in7 && new Date(g.deadline + 'T12:00:00') <= in14);
  if (grantsSoon.length > 0) {
    const minDays = Math.min(...grantsSoon.map(g => Math.ceil((new Date(g.deadline + 'T12:00:00') - today) / (1000 * 60 * 60 * 24))));
    amberInsights.push({ text: `${grantsSoon.length} grant deadline${grantsSoon.length !== 1 ? 's' : ''} within ${minDays}–14 days — begin preparation`, navTo: 'grants' });
  }

  const soonReminders = d.reminders.filter(r => r.due_date && new Date(r.due_date + 'T12:00:00') >= today && new Date(r.due_date + 'T12:00:00') <= in14);
  if (soonReminders.length > 0)
    amberInsights.push({ text: `${soonReminders.length} service reminder${soonReminders.length !== 1 ? 's' : ''} due within 14 days — schedule maintenance soon`, navTo: 'assets' });

  if (isAdmin && d.lastCopyAt !== undefined) {
    const copyText = copyReminderText(d.lastCopyAt);
    if (copyText) amberInsights.push({ text: copyText, navTo: 'settings' });
  }

  if (d.completions) {
    const noRecordText = describeNoRecord(noRecordChecks(d.compliance, d.completions, getItemComplianceStatus));
    if (noRecordText) amberInsights.push({ text: noRecordText, navTo: 'compliance' });
  }

  if (dueSoonCompliance.length > 0)
    amberInsights.push({ text: `${dueSoonCompliance.length} compliance item${dueSoonCompliance.length !== 1 ? 's' : ''} due within 30 days — schedule renewals soon`, navTo: 'compliance' });

  if (goalsAtRisk.length > 0)
    amberInsights.push({ text: `${goalsAtRisk.length} strategic goal${goalsAtRisk.length !== 1 ? 's are' : ' is'} at risk — review progress and remove blockers`, navTo: 'goals' });

  if (d.actions.length > 3)
    amberInsights.push({ text: `${d.actions.length} open meeting actions outstanding — consider scheduling a follow-up session`, navTo: 'minutes' });

  if (avgRating !== null && avgRating < 4)
    amberInsights.push({ text: `Community rating is ${Number(avgRating).toFixed(1)}/5 — review recent feedback and identify areas for improvement`, navTo: 'bookings' });

  if (periodProjects.length === 0)
    amberInsights.push({ text: `No active projects — consider initiating planned work`, navTo: 'projects' });

  const nextHui = d.bookings.filter(b => b.occasion?.toLowerCase().includes('hui') && b.start_date >= todayStr).sort((a, b) => new Date(a.start_date) - new Date(b.start_date))[0];
  if (nextHui) {
    const daysToHui = Math.ceil((new Date(nextHui.start_date + 'T12:00:00') - today) / (1000 * 60 * 60 * 24));
    if (daysToHui <= 7)
      amberInsights.push({ text: `Your next hui is in ${daysToHui} day${daysToHui !== 1 ? 's' : ''} — ${d.actions.length} open action${d.actions.length !== 1 ? 's' : ''} to resolve beforehand`, navTo: 'minutes' });
  }
  // GREEN (max 2)
  if (d.goals.length > 0 && goalsBehind.length === 0 && goalsAtRisk.length === 0)
    greenInsights.push({ text: `All ${d.goals.length} strategic goal${d.goals.length !== 1 ? 's are' : ' is'} on track — excellent governance progress`, navTo: 'goals' });

  if (goalsComplete.length > 0 && d.goals.length > 0 && goalsComplete.length === d.goals.length)
    greenInsights.push({ text: `All strategic goals completed — outstanding achievement for the committee`, navTo: 'goals' });

  if (avgRating !== null && avgRating >= 4.5)
    greenInsights.push({ text: `Community satisfaction is strong at ${Number(avgRating).toFixed(1)}/5 — great work`, navTo: 'bookings' });

  if (compliantPct === 100)
    greenInsights.push({ text: `All assets are fully service-compliant`, navTo: 'assets' });

  if (d.compliance.length > 0 && overdueCompliance.length === 0 && dueSoonCompliance.length === 0)
    greenInsights.push({ text: `All compliance obligations are up to date`, navTo: 'compliance' });

  if (approvedGrantsAmt > 0)
    greenInsights.push({ text: `${fmtMoney(approvedGrantsAmt)} in grants secured ${pl.toLowerCase()} — excellent funding progress`, navTo: 'grants' });

  const totalPeriodBookings = d.bookings.filter(b => inPeriod(b.start_date)).length;
  if (totalPeriodBookings > 0 && Math.round((periodBookings.length / totalPeriodBookings) * 100) >= 90)
    greenInsights.push({ text: `${Math.round((periodBookings.length / totalPeriodBookings) * 100)}% of bookings this period have been approved`, navTo: 'bookings' });

  const normalizeInsight = (item, level) =>
    typeof item === 'string' ? { text: item, level } : { ...item, level };

  // 14yhc7kp7xg Step 1: Focus This Week merged into Top Priorities rather
  // than kept as a separate card. buildFocusItems() already ranks the one
  // "worst" risk/action/reminder plus a finance-deficit line — risk and
  // finance had no representation anywhere in Top Priorities before this,
  // so folding them in is pure addition. overdueActions is deliberately
  // kept here too even though Decisions Required already shows it in
  // full — that duplication predates this merge and was a deliberate call
  // during the 8/26 Top Priorities/Decisions Required dedup, left as-is.
  // overdueReminders' old aggregate-text entry (further up, "N services
  // overdue: ...") is removed in favour of this richer owner-aware
  // version of the same signal, rather than showing it twice.
  const { all: focusCandidates } = buildFocusItems({
    overdueActions, overdueReminders, finNet, highOpenRisks,
    assets: d.assets, today, truncate, fmtMoney,
  });
  const focusInsights = focusCandidates.map(c => ({ text: c.text, navTo: c.navTo, owner: c.owner }));
  const focusRedInsights   = focusInsights.filter((c, i) => focusCandidates[i].tier === 'urgent');
  const focusAmberInsights = focusInsights.filter((c, i) => focusCandidates[i].tier !== 'urgent');

  const INSIGHTS_ALL = [
    ...redInsights.map(item => normalizeInsight(item, 'red')),
    ...focusRedInsights.map(item => normalizeInsight(item, 'red')),
    ...(d.activeInterestCount > 0 ? [{
      text: `${d.activeInterestCount} active conflict of interest declaration${d.activeInterestCount !== 1 ? 's' : ''} — review before next meeting`,
      level: 'amber',
      navTo: 'minutes',
    }] : []),
    ...amberInsights.map(item => normalizeInsight(item, 'amber')),
    ...focusAmberInsights.map(item => normalizeInsight(item, 'amber')),
    ...greenInsights.slice(0, 1).map(item => normalizeInsight(item, 'green')),
  ];
  // Stage 4 (86d41pc93): real total preserved alongside the cap, dropped
  // from 5 to 3 for consistency with Workflow Activity.
  const INSIGHTS_TOTAL = INSIGHTS_ALL.length;
  const INSIGHTS = INSIGHTS_ALL.slice(0, 3);

  // ─── AI REPORT ─────────────────────────────────────────────────────────────

  async function generateReport() {
    if (!(await requestConsent())) return;
    setAiLoading(true);
    setAiError('');
    setAiReport('');

    const context = [
      `MARAE: ${d.maraeName}`,
      `DATE: ${new Date().toLocaleDateString('en-NZ')}`,
      `PERIOD: ${pl}`,
      ``,
      `ALERTS (${ALERTS.length}):`,
      ALERTS.length ? ALERTS.map(a => `- ${a.label}`).join('\n') : '- None',
      ``,
      `KPI SUMMARY:`,
      `- Bookings (${pl}): ${periodBookings.length}`,
      `- Avg Star Rating: ${avgRating ? Number(avgRating).toFixed(1) + '/5' : 'N/A'} from ${periodFeedbackScores.length} responses`,
      `- Active Projects: ${periodProjects.length}`,
      `- Open Meeting Actions: ${d.actions.length}`,
      `- Grants Secured: ${fmtMoney(approvedGrantsAmt)}`,
      `- Assets Compliant: ${compliantPct === null ? 'N/A' : compliantPct + '%'}`,
      ``,
      `UPCOMING BOOKINGS (${periodUpcoming.length}):`,
      periodUpcoming.length
        ? periodUpcoming.map(b => `- ${b.occasion} on ${fmt(b.start_date)} (${b.guests} guests)`).join('\n')
        : '- None',
      ``,
      `ACTIVE PROJECTS (${periodProjects.length}):`,
      periodProjects.length
        ? periodProjects.map(p => `- ${p.name}: ${p.progress || 0}% complete, lead: ${p.lead || 'unassigned'}, due: ${fmt(p.due_date)}${p.due_date && new Date(p.due_date) < today ? ' [OVERDUE]' : ''}`).join('\n')
        : '- None',
      ``,
      `OPEN MEETING ACTIONS (${d.actions.length}):`,
      d.actions.length
        ? actionsSorted.map(a => `- ${a.description} (assigned: ${a.assigned_to || 'unassigned'}, due: ${fmt(a.due_date)}, status: ${a.status}${a.due_date && new Date(a.due_date + 'T12:00:00') < today ? ' [OVERDUE]' : ''})`).join('\n')
        : '- None',
      ``,
      `GRANTS PIPELINE (${periodPipeline.length}):`,
      periodPipeline.length
        ? periodPipeline.map(g => `- ${g.name} (${g.funder}, ${fmtMoney(g.amount)}, status: ${g.status}, deadline: ${fmt(g.deadline)})`).join('\n')
        : '- None',
      ``,
      `STRATEGIC GOALS (${d.goals.length}):`,
      `- On Track: ${goalsOnTrack.length} | At Risk: ${goalsAtRisk.length} | Behind: ${goalsBehind.length} | Completed: ${goalsComplete.length}`,
      d.goals.length
        ? d.goals.map(g => `- ${g.name} [${g.status.replace('_',' ')}] target: ${fmt(g.target_date)} ${g.responsible_name ? `responsible: ${g.responsible_name}` : ''}`).join('\n')
        : '- No goals set',
      ``,
      `SERVICE REMINDERS DUE (${upcomingReminders.length}):`,
      upcomingReminders.length
        ? upcomingReminders.map(r => `- ${assetMap[r.asset_id] || 'Asset'} — ${r.type}, due: ${fmt(r.due_date)}${new Date(r.due_date + 'T12:00:00') < today ? ' [OVERDUE]' : ''}`).join('\n')
        : '- None',
      ``,
      `COMMUNITY FEEDBACK:`,
      `- ${periodFeedbackScores.length} responses, avg ${avgRating ? Number(avgRating).toFixed(1) + '/5' : 'N/A'}`,
      periodComments.length
        ? periodComments.map(f => `- "${f.experience?.slice(0, 120)}"`).join('\n')
        : '- No comments this period',
    ].join('\n');

    const { data, error } = await supabase.functions.invoke('generate-report', {
      body: { maraeName: d.maraeName, context },
    });

    setAiLoading(false);

    if (error) {
      const msg = await functionErrorMessage(error, 'Could not reach AI service');
      setAiError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setAiError(data.error); return; }

    setAiReport(data?.report || '');
    setShowReport(true);
  }

  function copyReport() {
    navigator.clipboard.writeText(aiReport).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  // ─── AI FINANCIAL REPORT (14yhc7knp9n, Report #3) ───────────────────────────
  // Same shape as generateReport() above. Scoped totals mirror
  // printFinancialReport's own financeSection reduce exactly, not the
  // page-wide finTotalIncome/finTotalExpenses -- the report has to be
  // gated on, and describe, the same numbers (respecting reportEntityFilter
  // and the xeroConnected override), or a trustee viewing one specific
  // empty entity could see a report built from a different entity's data
  // while being told "no data."

  async function generateFinancialReport() {
    if (!(await requestConsent())) return;
    setFinAiLoading(true);
    setFinAiError('');
    setFinAiReport('');

    const scopedIncome   = xeroConnected ? finTotalIncome   : reportFinance.income.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
    const scopedExpenses = xeroConnected ? finTotalExpenses : reportFinance.expenses.reduce((s, r) => s + parseFloat(r.amount || 0), 0);

    if (scopedIncome === 0 && scopedExpenses === 0) {
      setFinAiLoading(false);
      setFinAiReport(`Tēnā koutou\n\nNo financial data has been recorded yet — once income, expenses, or a budget are entered in the Finance module, this report will show a real analysis of ${d.maraeName}'s financial health.`);
      setShowFinReport(true);
      return;
    }

    const entityName = reportEntityName(reportEntityFilter);

    // $0.00 auto-generated booking stubs are real rows but not real income
    // yet -- same distinction Board View's own pendingBookingIncomeCount
    // insight already draws elsewhere in this file. Listed separately so
    // the report doesn't read them as zero-value transactions.
    const realIncomeRows = xeroConnected ? [] : reportFinance.income.filter(r => !(r.source_type === 'booking' && parseFloat(r.amount || 0) === 0 && r.status === 'Pending'));
    const pendingIncomeRows = xeroConnected ? [] : reportFinance.income.filter(r => r.source_type === 'booking' && parseFloat(r.amount || 0) === 0 && r.status === 'Pending');

    const incomeByCategory = {};
    realIncomeRows.forEach(r => { incomeByCategory[r.category] = (incomeByCategory[r.category] || 0) + parseFloat(r.amount || 0); });
    const expensesByCategory = {};
    (xeroConnected ? [] : reportFinance.expenses).forEach(r => { expensesByCategory[r.category] = (expensesByCategory[r.category] || 0) + parseFloat(r.amount || 0); });

    const bs = d.finBalanceSheet;

    const context = [
      `MARAE: ${d.maraeName}`,
      `DATE: ${new Date().toLocaleDateString('en-NZ')}`,
      `PERIOD: FY${d.fyYear} (1 Apr ${d.fyYear} – 31 Mar ${d.fyYear + 1})`,
      `ENTITY SCOPE: ${entityName}`,
      ``,
      `DATA SOURCE: ${xeroConnected ? `Xero (connected, last synced ${d.xero.lastSyncedAt || 'unknown'})` : 'Manual entry (Finance module)'}`,
      ``,
      `INCOME (Total: ${fmtMoney(scopedIncome)}):`,
      xeroConnected
        ? '- Category-level breakdown not available — Xero sync provides only the total.'
        : (Object.keys(incomeByCategory).length
            ? Object.entries(incomeByCategory).map(([c, amt]) => `- ${c}: ${fmtMoney(amt)}`).join('\n')
            : '- No categorised income recorded'),
      ...(xeroConnected ? [] : [
        `Individual entries (${realIncomeRows.length}):`,
        realIncomeRows.length
          ? realIncomeRows.map(r => `- ${fmt(r.date)} — ${r.description} (${fmtMoney(r.amount)}, ${r.category}, status: ${r.status})`).join('\n')
          : '- None',
      ]),
      ``,
      `PENDING BOOKING INCOME NOT YET ENTERED (${pendingIncomeRows.length}):`,
      pendingIncomeRows.length
        ? pendingIncomeRows.map(r => `- ${r.description} — hire fee not yet entered`).join('\n')
        : '- None',
      ``,
      `EXPENSES (Total: ${fmtMoney(scopedExpenses)}):`,
      xeroConnected
        ? '- Category-level breakdown not available — Xero sync provides only the total.'
        : (Object.keys(expensesByCategory).length
            ? Object.entries(expensesByCategory).map(([c, amt]) => `- ${c}: ${fmtMoney(amt)}`).join('\n')
            : '- No categorised expenses recorded'),
      ...(xeroConnected ? [] : [
        `Individual entries (${reportFinance.expenses.length}):`,
        reportFinance.expenses.length
          ? reportFinance.expenses.map(r => `- ${fmt(r.date)} — ${r.description} (${fmtMoney(r.amount)}, ${r.category}, payee: ${r.payee || 'unspecified'}, status: ${r.status})`).join('\n')
          : '- None',
      ]),
      ``,
      `NET POSITION: ${scopedIncome - scopedExpenses >= 0 ? 'Surplus' : 'Deficit'} of ${fmtMoney(Math.abs(scopedIncome - scopedExpenses))}`,
      ``,
      `BUDGET VARIANCE (FY${d.fyYear}):`,
      Object.keys(finBudgetMap).length
        ? Object.entries(finBudgetMap).map(([cat, budget]) => {
            const spent = finSpentMap[cat] || 0;
            const pct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
            return `- ${cat}: budget ${fmtMoney(budget)}, spent ${fmtMoney(spent)} (${pct}%)${budget > 0 && spent > budget ? ' [OVER BUDGET]' : ''}`;
          }).join('\n')
        : '- No budget has been set for this financial year',
      ``,
      `BALANCE SHEET:`,
      bs
        ? [
            `- Cash Balance: ${fmtMoney(bs.cash_balance)}`,
            `- Loans: ${fmtMoney(bs.loans)}`,
            `- Other Assets: ${fmtMoney(bs.other_assets)}`,
            `- Outstanding Payments: ${fmtMoney(bs.outstanding_payments)}`,
          ].join('\n')
        : '- No balance sheet has been recorded yet',
      ``,
      `FINANCIAL TREND (monthly net assets, ${new Date().getFullYear()}):`,
      (d.kpiSnapshots || []).some(s => s.net_assets !== null)
        ? d.kpiSnapshots.filter(s => s.net_assets !== null).map(s => `- ${s.snapshot_month}: Net Assets ${fmtMoney(s.net_assets)}, Total Assets ${fmtMoney(s.total_assets)}, Total Liabilities ${fmtMoney(s.total_liabilities)}`).join('\n')
        : '- Not enough monthly history recorded yet to show a trend',
      ...(reportEntityFilter !== 'all' ? ['', `Note: Budget and Balance Sheet figures above are whole-marae totals and cannot be broken down by entity — only Income/Expenses are scoped to ${entityName}.`] : []),
    ].join('\n');

    const { data, error } = await supabase.functions.invoke('generate-financial-report', {
      body: { maraeName: d.maraeName, context },
    });

    setFinAiLoading(false);

    if (error) {
      const msg = await functionErrorMessage(error, 'Could not reach AI service');
      setFinAiError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setFinAiError(data.error); return; }

    setFinAiReport(data?.report || '');
    setShowFinReport(true);
  }

  function copyFinReport() {
    navigator.clipboard.writeText(finAiReport).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  // ─── AI COMPLIANCE & SAFETY REPORT (14yhc7knp9n, Report #2) ─────────────────
  // Same shape as generateReport()/generateFinancialReport() above. Unlike
  // Report #3, deliberately NO zero-data gate -- "0 items outside the
  // onboarding checklist, 0 risks registered" is itself the safety-relevant
  // fact this report exists to surface, not a null case to hide behind a
  // static message (design decision, 86d3u7790 investigation 2026-08-30).
  //
  // Hazard-guidance coverage is sent to Claude as a count + type names only
  // -- never the actual likely_impact/what_to_do text. This is enforced
  // here, not just via the system prompt's instruction not to quote it: if
  // the boilerplate text is never in the context at all, there's nothing
  // for the model to paraphrase as a marae-specific assessment by mistake.

  async function generateComplianceReport() {
    if (!(await requestConsent())) return;
    setCompAiLoading(true);
    setCompAiError('');
    setCompAiReport('');

    const entityName = reportEntityName(reportEntityFilter);

    const COMPLIANCE_CATEGORIES = ['emergency_preparedness', 'water', 'building', 'insurance', 'trustee', 'health_safety', 'civil_defence', 'other'];
    const categoryLabel = c => c.replace(/_/g, ' ');

    const overallCompliance = getComplianceStatus(reportCompliance);
    const categoryBreakdown = COMPLIANCE_CATEGORIES.map(cat => {
      const items = reportCompliance.filter(c => c.category === cat);
      if (items.length === 0) return `- ${categoryLabel(cat)}: 0 items recorded`;
      const status = getComplianceStatus(items);
      return `- ${categoryLabel(cat)}: ${items.length} item${items.length !== 1 ? 's' : ''} — ${status.overdue.length} overdue, ${status.dueSoon.length} due soon, ${status.neverAssessed.length} not yet assessed, ${status.compliant.length} compliant`;
    }).join('\n');

    // The Check: item statuses come from the database view (plain SQL, not AI). On a
    // project where the view does not exist yet the query errors, checkRows stays null
    // and the report keeps its earlier wording, so nothing breaks for that marae.
    let checkRows = null;
    try {
      const { data: viewRows, error: viewError } = await supabase
        .from('compliance_item_status')
        .select(`${CHECK_VIEW_COLUMNS}, entity_id`);
      if (!viewError && Array.isArray(viewRows)) {
        checkRows = reportEntityFilter === 'all'
          ? viewRows
          : viewRows.filter(r => r.entity_id === reportEntityFilter || r.entity_id === null);
      }
    } catch (e) { checkRows = null; }

    // Sources behind each item (names, links, check dates) from the source register.
    // If this read fails the report still runs, with no source lines.
    let sourceInfo = null;
    if (checkRows) {
      try {
        const [{ data: srcItems, error: e1 }, { data: srcRows, error: e2 }] = await Promise.all([
          supabase.from('compliance_items').select('id, source_keys'),
          supabase.from('legal_sources').select('key, name, status, url, checked_on'),
        ]);
        if (!e1 && !e2) sourceInfo = buildSourceInfo(srcItems, srcRows);
      } catch (e) { sourceInfo = null; }
    }

    const { highOpen: reportHighOpenRisks, riskPct } = getRiskStatus(reportRisks);

    const documentedHazardTypes = [...new Set(
      reportHazards
        .filter(h => (h.likely_impact || '').trim() || (h.what_to_do || '').trim())
        .map(h => h.hazard_type)
    )];
    const allSeenHazardTypes = [...new Set(reportHazards.map(h => h.hazard_type))];
    const undocumentedHazardTypes = allSeenHazardTypes.filter(t => !documentedHazardTypes.includes(t));

    const context = [
      `MARAE: ${d.maraeName}`,
      `DATE: ${new Date().toLocaleDateString('en-NZ')}`,
      `ENTITY SCOPE: ${entityName}`,
      ``,
      ...(checkRows
        ? [buildCheckBlock(checkRows, sourceInfo)]
        : [
            `COMPLIANCE ITEMS (${reportCompliance.length} total, ${overallCompliance.compliancePct === null ? 'no items ever assessed' : `${overallCompliance.compliancePct}% of assessed items compliant`}):`,
            categoryBreakdown,
          ]),
      ``,
      `RISK REGISTER (${reportRisks.length} total${reportRisks.length ? `, ${riskPct}% clear of high-rated risk` : ''}):`,
      reportRisks.length
        ? [`High-rated and open: ${reportHighOpenRisks.length}`, `Individual entries:`, ...reportRisks.map(r => `- ${r.risk_description} (category: ${r.category}, rating: ${r.risk_rating}, status: ${r.status}${r.review_date ? `, review due: ${r.review_date}` : ''})`)].join('\n')
        : '- No risks have ever been recorded in the risk register.',
      ``,
      `EMERGENCY HAZARD GUIDANCE COVERAGE (${documentedHazardTypes.length} of ${TOTAL_HAZARD_TYPES} defined hazard types have any guidance recorded):`,
      `- Documented: ${documentedHazardTypes.length ? documentedHazardTypes.join(', ') : 'None'}`,
      `- Not yet documented: ${(TOTAL_HAZARD_TYPES - documentedHazardTypes.length)} type${(TOTAL_HAZARD_TYPES - documentedHazardTypes.length) !== 1 ? 's' : ''}${undocumentedHazardTypes.length ? ` (of those with no row yet or empty guidance, seen: ${undocumentedHazardTypes.join(', ')})` : ''}`,
      `Note: where guidance exists, its content is shared template guidance (regional civil-defence or Health NZ material), not written specifically for this marae — this report deliberately does not include that text, only whether it exists.`,
    ].join('\n');

    const { data, error } = await supabase.functions.invoke('generate-compliance-report', {
      body: { maraeName: d.maraeName, context },
    });

    setCompAiLoading(false);

    if (error) {
      const msg = await functionErrorMessage(error, 'Could not reach AI service');
      setCompAiError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setCompAiError(data.error); return; }

    setCompSourceList(checkRows && sourceInfo ? buildSourceList(checkRows, sourceInfo) : null);
    setCompAiReport(data?.report || '');
    setShowCompReport(true);
  }

  function copyComplianceReport() {
    navigator.clipboard.writeText(compAiReport + sourceListText(compSourceList)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  async function generateTasksReport() {
    if (!(await requestConsent())) return;
    setTasksAiLoading(true);
    setTasksAiError('');
    setTasksAiReport('');

    const openItems = normalizeItems({ tasks: d.tasks, meeting_actions: d.actions });
    const overdueItems = openItems.filter(i => i.overdue);
    const concentration = aggregateByAssignee(openItems);

    const unassignedTasks = (d.tasks || []).filter(t => !t.assigned_to || !t.assigned_to.trim());
    const unassignedActions = (d.actions || []).filter(a => !a.assigned_to || !a.assigned_to.trim());

    // d.tasks is pre-filtered by BoardDashboard's own fetch to exclude
    // completed/cancelled tasks, so it structurally cannot answer "has this
    // marae ever completed a task" -- a small, targeted count-only query is
    // the only honest way to check this real fact, not a guess from data
    // that can't see it.
    const [{ count: totalTaskCount }, { count: doneTaskCount }] = await Promise.all([
      supabase.from('tasks').select('id', { count: 'exact', head: true }),
      supabase.from('tasks').select('id', { count: 'exact', head: true }).in('status', ['completed', 'cancelled']),
    ]);
    const neverCompleted = (totalTaskCount || 0) > 0 && (doneTaskCount || 0) === 0;

    const context = [
      `MARAE: ${d.maraeName}`,
      `DATE: ${new Date().toLocaleDateString('en-NZ')}`,
      `Note: Tasks and Meeting Actions are not scoped by entity in this system, so all figures below are whole-marae totals.`,
      ``,
      `TASKS (${totalTaskCount || 0} ever created, ${(d.tasks || []).length} currently open, ${doneTaskCount || 0} completed or cancelled):`,
      neverCompleted ? `- Not one task has ever been marked completed or cancelled here — every task that has ever existed is still open.` : null,
      `- ${unassignedTasks.length} open task${unassignedTasks.length !== 1 ? 's' : ''} with no one assigned.`,
      ``,
      `MEETING ACTIONS (${(d.actions || []).length} open total):`,
      `- ${unassignedActions.length} open action${unassignedActions.length !== 1 ? 's' : ''} with no one assigned.`,
      ``,
      `OVERDUE (${overdueItems.length} total, tasks + meeting actions combined):`,
      overdueItems.length
        ? overdueItems.slice(0, 15).map(i => `- [${i.module}] ${i.label} — ${i.assignee} (due ${i.dueDate})`).join('\n')
        : '- Nothing is currently overdue.',
      ``,
      `WORKLOAD CONCENTRATION (open tasks + meeting actions by person, most loaded first):`,
      concentration.length
        ? concentration.slice(0, 10).map(c => `- ${c.name}: ${c.total} open${c.overdue > 0 ? `, ${c.overdue} overdue` : ''}`).join('\n')
        : '- No open items are currently assigned to anyone.',
      ``,
      `STALLED WORKFLOWS (active, started 14+ days ago, zero tasks completed since):`,
      stalledWorkflows.length
        ? stalledWorkflows.map(w => `- ${w.name}${w.entity_name ? ` (${w.entity_name})` : ''}, started ${w.started_at ? new Date(w.started_at).toLocaleDateString('en-NZ') : 'unknown date'}`).join('\n')
        : '- No workflows are currently stalled.',
    ].filter(line => line !== null).join('\n');

    const { data, error } = await supabase.functions.invoke('generate-tasks-report', {
      body: { maraeName: d.maraeName, context },
    });

    setTasksAiLoading(false);

    if (error) {
      const msg = await functionErrorMessage(error, 'Could not reach AI service');
      setTasksAiError(msg === 'ai_auth_or_billing' ? "The AI service isn't available right now. The founder has been notified." : msg);
      return;
    }
    if (data?.error) { setTasksAiError(data.error); return; }

    setTasksAiReport(data?.report || '');
    setShowTasksReport(true);
  }

  function copyTasksReport() {
    navigator.clipboard.writeText(tasksAiReport).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function reportEntityName(entityId) {
    if (entityId === 'all') return 'All Entities';
    return (d.entities || []).find(e => e.id === entityId)?.name || 'Unknown Entity';
  }

  function printFinancialReport(entityId) {
    const entityName = reportEntityName(entityId);

    const financeSection = xeroConnected
      ? `<p style="font-size:12px;color:#a63020;font-style:italic">Finance is connected to Xero, whose totals cannot be broken down by entity — no per-entity Finance figures are available for this report.</p>`
      : (() => {
          const totalIncome   = reportFinance.income.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
          const totalExpenses = reportFinance.expenses.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
          const net = totalIncome - totalExpenses;
          return `<table>
            <tr><th>Category</th><th style="text-align:right">Amount</th></tr>
            <tr><td>Total Income</td><td style="text-align:right">${fmtMoney(totalIncome)}</td></tr>
            <tr><td>Total Expenses</td><td style="text-align:right">${fmtMoney(totalExpenses)}</td></tr>
            <tr style="font-weight:bold;border-top:2px solid #ccc"><td>${net >= 0 ? 'Net Surplus' : 'Net Deficit'}</td><td style="text-align:right">${fmtMoney(Math.abs(net))}</td></tr>
          </table>`;
        })();

    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>Financial Report — ${entityName}</title>
<style>body{font-family:Georgia,serif;max-width:840px;margin:40px auto;color:#222;line-height:1.6}h1{font-size:24px;border-bottom:2px solid #1a4a3a;padding-bottom:8px}h2{font-size:16px;margin-top:28px;color:#1a4a3a}table{width:100%;border-collapse:collapse;margin:12px 0}th{text-align:left;padding:6px 8px;background:#f0f0f0;font-size:13px}td{padding:6px 8px;border-bottom:1px solid #eee;font-size:13px}</style>
</head><body>
<h1>Financial Report — ${entityName}</h1>
<p style="color:#666;font-size:13px">${d.maraeName} · Generated ${new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}</p>

<h2>Finance</h2>
${financeSection}

<p style="font-size:11px;color:#999;margin-top:32px">Generated by MaraeHub · maraehub.co.nz</p>
</body></html>`);
    win.document.close();
    win.print();
  }

  function printGovernanceReport(entityId) {
    const entityName = reportEntityName(entityId);
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const in30 = new Date(now); in30.setDate(in30.getDate() + 30);

    function complianceRowStatus(c) {
      if (c.due_date && new Date(c.due_date + 'T12:00:00') < now) return 'Overdue';
      if (c.due_date && new Date(c.due_date + 'T12:00:00') <= in30) return 'Due Soon';
      if (!c.due_date && !c.last_checked_date) return 'Not Yet Assessed';
      return 'Compliant';
    }

    const complianceStatus = getComplianceStatus(reportCompliance);
    const complianceRows = reportCompliance.map(c => `
      <tr>
        <td>${c.name}</td>
        <td>${c.category}</td>
        <td>${fmt(c.due_date)}</td>
        <td>${complianceRowStatus(c)}</td>
      </tr>`).join('');

    const { highOpen: reportHighOpenRisks } = getRiskStatus(reportRisks);
    const riskRows = reportRisks.map(r => `
      <tr>
        <td>${stripUrls(r.risk_description)}</td>
        <td>${r.category}</td>
        <td>${r.risk_rating || '—'}</td>
        <td>${r.status}</td>
      </tr>`).join('');

    const assetRows = reportAssets.map(a => `
      <tr>
        <td>${a.name}</td>
        <td>${a.category}</td>
        <td>${a.location || 'No location'}</td>
        <td style="text-transform:capitalize">${a.condition || '—'}</td>
        <td style="text-align:right">${a.value ? '$' + Number(a.value).toLocaleString() : '—'}</td>
      </tr>`).join('');

    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>Governance Report — ${entityName}</title>
<style>body{font-family:Georgia,serif;max-width:840px;margin:40px auto;color:#222;line-height:1.6}h1{font-size:24px;border-bottom:2px solid #1a4a3a;padding-bottom:8px}h2{font-size:16px;margin-top:28px;color:#1a4a3a}table{width:100%;border-collapse:collapse;margin:12px 0}th{text-align:left;padding:6px 8px;background:#f0f0f0;font-size:13px}td{padding:6px 8px;border-bottom:1px solid #eee;font-size:13px}.tiles{display:flex;gap:14px;margin:12px 0}.tile{flex:1;padding:10px 14px;border:1px solid #ddd;border-radius:6px;text-align:center}.tile .n{font-size:20px;font-weight:700}.tile .l{font-size:11px;color:#666}</style>
</head><body>
<h1>Governance Report — ${entityName}</h1>
<p style="color:#666;font-size:13px">${d.maraeName} · Generated ${new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}</p>

<h2>Compliance</h2>
<div class="tiles">
  <div class="tile"><div class="n">${complianceStatus.overdue.length}</div><div class="l">Overdue</div></div>
  <div class="tile"><div class="n">${complianceStatus.dueSoon.length}</div><div class="l">Due Soon</div></div>
  <div class="tile"><div class="n">${complianceStatus.neverAssessed.length}</div><div class="l">Not Yet Assessed</div></div>
  <div class="tile"><div class="n">${complianceStatus.compliant.length}</div><div class="l">Compliant</div></div>
  <div class="tile"><div class="n">${complianceStatus.compliancePct === null ? '—' : complianceStatus.compliancePct + '%'}</div><div class="l">% Compliant</div></div>
</div>
${reportCompliance.length === 0 ? '<p style="font-size:13px;color:#666">No compliance items for this entity.</p>' : `<table><tr><th>Item</th><th>Category</th><th>Due Date</th><th>Status</th></tr>${complianceRows}</table>`}

<h2>Risk Register</h2>
<p style="font-size:12px;color:#666">${reportRisks.length} risk${reportRisks.length !== 1 ? 's' : ''} · ${reportHighOpenRisks.length} High-rated and open</p>
${reportRisks.length === 0 ? '<p style="font-size:13px;color:#666">No risks recorded for this entity.</p>' : `<table><tr><th>Risk</th><th>Category</th><th>Rating</th><th>Status</th></tr>${riskRows}</table>`}

<h2>Assets</h2>
${reportAssets.length === 0 ? '<p style="font-size:13px;color:#666">No physical assets for this entity.</p>' : `<table><tr><th>Asset</th><th>Category</th><th>Location</th><th>Condition</th><th style="text-align:right">Value</th></tr>${assetRows}</table>`}

<p style="font-size:11px;color:#999;margin-top:32px">Generated by MaraeHub · maraehub.co.nz</p>
</body></html>`);
    win.document.close();
    win.print();
  }

  function toggleComment(i) {
    setExpandedComments(prev => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  }

  // ─── RENDER ────────────────────────────────────────────────────────────────

  // Stage 5 (86d41pc93) -- locked-month-over-month trend, null until 2+
  // months exist. d.kpiSnapshots is already sorted ascending by snapshot_month.
  const kpiTrendPair = d.kpiSnapshots.length >= 2
    ? [d.kpiSnapshots[d.kpiSnapshots.length - 2], d.kpiSnapshots[d.kpiSnapshots.length - 1]]
    : null;
  const complianceTrend = getTrend(kpiTrendPair, 'compliance_pct');
  const riskTrend       = getTrend(kpiTrendPair, 'risk_pct');
  const goalsTrend      = getTrend(kpiTrendPair, 'goals_pct');
  const serviceTrend    = getTrend(kpiTrendPair, 'assets_pct');

  return (
    <div>
      <ConsentModal />
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .main { padding: 0 !important; }
          .panel { box-shadow: none !important; border: 1px solid #ddd !important; break-inside: avoid; }
        }
      `}</style>

      {/* ── HEADER ─────────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 26, marginBottom: 2 }}>Board Overview</h1>
          <div style={{ fontSize: 14, color: 'var(--text3)' }}>{d.maraeName} · {todayDisplay}</div>
        </div>
        <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {(d.entities || []).length > 0 && (
            <select
              className="no-print"
              value={reportEntityFilter}
              onChange={e => setReportEntityFilter(e.target.value)}
              style={{ fontSize: 14, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', cursor: 'pointer' }}
            >
              <option value="all">All Entities</option>
              {d.entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
            </select>
          )}
          <button
            onClick={() => printFinancialReport(reportEntityFilter)}
            style={{ background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            💰 Financial Report
          </button>
          <button
            onClick={() => printGovernanceReport(reportEntityFilter)}
            style={{ background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            📋 Governance Report
          </button>
          <button
            onClick={() => window.print()}
            style={{ background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            🖨️ Print
          </button>
        </div>
      </div>

      {/* ── SUMMARY STRIP — reuses the 6 StatusCard levels/numbers/messages, computes nothing new ── */}
      {/* 14yhc7kp7xg Step 2: more compact, not smaller text -- fontSize stays at
          14, the established readability floor (86d3y4rzd), Waj-validated on
          another module. Compactness comes entirely from tighter padding/gaps.
          Follow-up: each item now gets its own panel for visibility, same data/
          click-to-navigate/text as before -- only the wrapper changed, from one
          shared flex row to a grid of individually-bordered cards. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10, marginBottom: 12 }}>
        {[
          {
            icon: '📋', label: COMPLIANCE_LABEL, level: complianceLevel, navTo: 'compliance',
            // Actionable overdue/due-soon counts, not the compliant/assessed
            // fraction this used to show -- "0/8" was real but ambiguous to a
            // trustee (real numbers say 3 overdue, 5 due soon, 18 never
            // assessed, 0 compliant; "0/8" doesn't say which). Same arrays
            // the detailed Compliance Tracker below already renders from
            // (getComplianceStatus(complianceForPanel), destructured above)
            // -- no new data or calculation, just a clearer label on what
            // was already there. Cascades through every real state, not
            // just the overdue one this was raised about.
            detail:
              panelOverdueCompliance.length > 0 && panelDueSoonCompliance.length > 0
                ? `${panelOverdueCompliance.length} overdue · ${panelDueSoonCompliance.length} due soon`
                : panelOverdueCompliance.length > 0
                ? `${panelOverdueCompliance.length} overdue`
                : panelDueSoonCompliance.length > 0
                ? `${panelDueSoonCompliance.length} due soon`
                : panelNeverAssessedCompliance.length > 0
                ? `${panelNeverAssessedCompliance.length} not yet assessed`
                : complianceForPanel.length > 0
                ? `${panelCompliantComplianceArr.length} compliant`
                : 'No items set up',
          },
          { icon: '🛡️', label: 'Risk', level: riskLevel, navTo: 'risks', detail: `${riskNumber} ${riskMessage}` },
          { icon: '🎯', label: 'Goals', level: goalsLevel, navTo: 'goals', detail: `${goalsNumber} ${goalsMessage}` },
          ...(isAdmin ? [{ icon: '📊', label: 'Finance', level: financeLevel, navTo: 'finance', detail: `${financeNumber} ${financeMessage}` }] : []),
          { icon: '💰', label: 'Grants', level: grantsLevel, navTo: 'grants', detail: `${grantsNumber} ${grantsMessage}` },
          { icon: '🔧', label: 'Assets', level: serviceLevel, navTo: 'assets', detail: `${serviceNumber} ${serviceMessage}` },
        ].map(m => (
          <div
            key={m.label}
            className="panel summary-tile"
            onClick={() => onNavigate && onNavigate(m.navTo)}
            style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 14, fontWeight: 600, color: 'var(--text2)', cursor: onNavigate ? 'pointer' : 'default', padding: '10px 12px', margin: 0 }}
          >
            <span style={{ whiteSpace: 'nowrap' }}>{m.icon} {m.label} {LEVEL_EMOJI[m.level]}</span>
            <span style={{ fontWeight: 400, color: 'var(--text3)' }}>{m.detail}</span>
          </div>
        ))}
      </div>

      {/* ── PERIOD TOGGLE — 14yhc7kp7xg Step 3: moved to page top since it filters content in more than one of the 5 sections below ── */}
      <div className="no-print period-toggle" style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Period</span>
        <div className="period-seg" style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
          {PERIODS.map((p, i) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              style={{
                padding: '7px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
                background: period === p.key ? 'var(--brand)' : 'var(--surface)',
                color: period === p.key ? '#fff' : 'var(--text2)',
                border: 'none',
                borderRight: i < PERIODS.length - 1 ? '1px solid var(--border)' : 'none',
                fontFamily: 'DM Sans, sans-serif',
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── YOUR OPEN ITEMS: one click opens your list right here (like monday.com's My Work, but in place) ── */}
      {meKey && (
        <div style={{ marginBottom: 16 }}>
          <button type="button" aria-expanded={showMine}
            onClick={() => setShowMine(v => !v)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%',
              background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8,
              padding: '10px 16px', cursor: 'pointer', fontSize: 14, fontWeight: 600,
              color: 'var(--text)', fontFamily: 'DM Sans, sans-serif', textAlign: 'left',
            }}>
            <span>👤 Your open items: {myRow ? myRow.total : 0}</span>
            {myRow && myRow.overdue > 0 && (
              <span style={{ color: 'var(--danger, #c0392b)' }}>({myRow.overdue} overdue)</span>
            )}
            <span style={{ marginLeft: 'auto', color: 'var(--text3)' }}>{showMine ? '▲ Hide' : '▼ Show'}</span>
          </button>
          {showMine && (
            <div className="panel" style={{ marginTop: 8 }}>
              {(!myRow || myRow.items.length === 0) ? (
                <div style={{ fontSize: 14, color: 'var(--text2)' }}>Nothing is assigned to you right now.</div>
              ) : [...myRow.items]
                  .sort((x, y) => (y.overdue - x.overdue) || String(x.dueDate || '9999').localeCompare(String(y.dueDate || '9999')))
                  .slice(0, showAllMine ? undefined : 3)
                  .map(it => (
                <div key={it.module + it.id}
                     style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{it.label}</div>
                    <div style={{ fontSize: 13, color: 'var(--text3)' }}>{it.module}</div>
                  </div>
                  <div style={{ fontSize: 13, whiteSpace: 'nowrap', fontWeight: it.overdue ? 600 : 400,
                                color: it.overdue ? 'var(--danger, #c0392b)' : 'var(--text2)' }}>
                    {it.dueDate ? (it.overdue ? 'Overdue · ' : 'Due ') + fmt(it.dueDate) : 'No due date'}
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => onNavigate(it.navTo)}
                          style={{ fontSize: 13, padding: '4px 10px' }}>Open →</button>
                </div>
              ))}
              {myRow && myRow.items.length > 3 && (
                <button type="button" onClick={() => setShowAllMine(v => !v)}
                  style={{ marginTop: 8, fontSize: 14, fontWeight: 600, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  {showAllMine ? 'Show fewer' : `Show all ${myRow.items.length}`}
                </button>
              )}
              {unownedCount > 0 && (
                <div style={{ marginTop: 10, fontSize: 13, color: 'var(--text2)' }}>
                  ⚠️ {unownedCount} open item{unownedCount === 1 ? ' has' : 's have'} no owner, so
                  {unownedCount === 1 ? ' it is' : ' they are'} on nobody's list. Use the "Assign →" links further down this page.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════ WHAT NEEDS ATTENTION (14yhc7kp7xg Step 3 — Top Priorities + Decisions Required merged) ══════════════════════════ */}
      <GroupHeading title="What Needs Attention" />

      {INSIGHTS.length === 0 ? (
        <div className="panel" style={{ marginBottom: 20, borderTop: '3px solid #2e7d52', background: '#e8f4ef', textAlign: 'center', padding: '20px 16px' }}>
          <div style={{ fontSize: 22, marginBottom: 6 }}>✅</div>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 700, color: '#1a4a3a', marginBottom: 4 }}>
            All clear this week
          </div>
          <div style={{ fontSize: 14, color: '#1a4a3a', opacity: 0.85 }}>
            Nothing urgent needs your attention right now — great governance.
          </div>
        </div>
      ) : (
        <div className="panel" style={{ marginBottom: 20 }}>
          <SectionTitle icon="💡" title="Top Priorities" count={INSIGHTS.length} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {INSIGHTS.map((ins, i) => <InsightRow key={i} ins={ins} onNavigate={onNavigate} />)}
            {INSIGHTS_TOTAL > INSIGHTS.length && (
              <div style={{ marginTop: 2 }}>
                <button
                  type="button"
                  onClick={() => setShowMorePriorities(s => !s)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                    background: 'var(--surface2)', border: '1px solid var(--border)',
                    borderRadius: 8, padding: '10px 16px', cursor: 'pointer',
                    fontSize: 14, fontWeight: 600, color: 'var(--text2)',
                    fontFamily: 'DM Sans, sans-serif',
                  }}
                >
                  <span>{showMorePriorities ? '▲' : '▼'}</span>
                  <span>+{INSIGHTS_TOTAL - INSIGHTS.length} more priorities</span>
                </button>
                {showMorePriorities && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                    {INSIGHTS_ALL.slice(INSIGHTS.length).map((ins, i) => <InsightRow key={i} ins={ins} onNavigate={onNavigate} />)}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── DECISIONS REQUIRED — merged into What Needs Attention in the 14yhc7kp7xg Step 3 reorg ── */}
      {(pendingBookings.length > 0 || overdueActions.length > 0 || grantsUrgent.length > 0 || openResolutions.length > 0) && (
        <div className="panel" style={{ marginBottom: 20, borderTop: '3px solid var(--danger)' }}>
          <SectionTitle
            icon="🔔"
            title="Decisions Required"
            count={pendingBookings.length + overdueActions.length + grantsUrgent.length + pendingResolutions.length}
            rightContent={overdueActions.length > 0 && (
              <span
                onClick={() => setShowFullActions(v => !v)}
                style={{ fontSize: 14, color: 'var(--text3)', cursor: 'pointer', fontWeight: 600 }}
              >
                {showFullActions ? 'Show shorter actions' : 'Show full actions'}
              </span>
            )}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pendingBookings.map(b => (
              <div key={b.id} style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: '#fdf0dc',
                border: '1px solid #e8c880',
                borderLeft: '4px solid var(--warning)',
                borderRadius: 7,
                gap: 12,
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--text1)',
                  }}>
                    Booking awaiting approval — {b.occasion}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 2 }}>
                    {fmt(b.start_date)} · {b.guests} guests
                  </div>
                </div>
                {onNavigate && (
                  <button
                    onClick={() => onNavigate('bookings')}
                    style={{
                      fontSize: 14,
                      background: '#fff',
                      color: '#7a4f00',
                      border: '1px solid #e8c880',
                      borderRadius: 6,
                      padding: '5px 12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                      fontFamily: 'DM Sans, sans-serif',
                    }}
                  >Review →</button>
                )}
              </div>
            ))}
            {overdueActions.map(a => (
              <div key={a.id} style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: '#faeae7',
                border: '1px solid #f0b8b0',
                borderLeft: '4px solid var(--danger)',
                borderRadius: 7,
                gap: 12,
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--text1)',
                  }}>
                    Meeting action overdue — {showFullActions ? stripUrls(a.description) : truncate(stripUrls(a.description))}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--danger)', marginTop: 2 }}>
                    Assigned to {a.assigned_to || 'unassigned'} · Due {fmt(a.due_date)}
                  </div>
                  {a.meetings?.title && (
                    <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 2 }}>
                      From: {a.meetings.title}{a.meetings.meeting_date ? ` · ${fmt(a.meetings.meeting_date)}` : ''}
                    </div>
                  )}
                </div>
                {onNavigate && (
                  <button
                    onClick={() => onNavigate('minutes', { meetingId: a.meeting_id })}
                    style={{
                      fontSize: 14,
                      background: '#fff',
                      color: '#a63020',
                      border: '1px solid #f0b8b0',
                      borderRadius: 6,
                      padding: '5px 12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                      fontFamily: 'DM Sans, sans-serif',
                    }}
                  >View Minutes →</button>
                )}
              </div>
            ))}
            {grantsUrgent.map(g => {
              const daysLeft = Math.ceil(
                (new Date(g.deadline + 'T12:00:00') - today) / (1000 * 60 * 60 * 24)
              );
              return (
                <div key={g.id} style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  background: '#faeae7',
                  border: '1px solid #f0b8b0',
                  borderLeft: '4px solid var(--danger)',
                  borderRadius: 7,
                  gap: 12,
                }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color: 'var(--text1)',
                    }}>
                      Grant deadline in {daysLeft} day{daysLeft !== 1 ? 's' : ''} — {g.name}
                    </div>
                    <div style={{ fontSize: 14, color: 'var(--danger)', marginTop: 2 }}>
                      {g.funder} · {fmtMoney(g.amount)} · Due {fmt(g.deadline)}
                    </div>
                  </div>
                  {onNavigate && (
                    <button
                      onClick={() => onNavigate('grants')}
                      style={{
                        fontSize: 14,
                        background: '#fff',
                        color: '#a63020',
                        border: '1px solid #f0b8b0',
                        borderRadius: 6,
                        padding: '5px 12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        flexShrink: 0,
                        fontFamily: 'DM Sans, sans-serif',
                      }}
                    >View Grants →</button>
                  )}
                </div>
              );
            })}
            {passedResolutions.length > 0 && (
              <button
                onClick={() => setShowPassedRes(v => !v)}
                data-testid="toggle-passed-resolutions"
                style={{ textAlign: 'left', fontSize: 14, fontWeight: 600, color: 'var(--text3)', background: 'transparent', border: '1px dashed var(--border)', borderRadius: 7, padding: '10px 14px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif' }}
              >
                {showPassedRes ? '▼ Hide' : '▶ Show'} {passedResolutions.length} passed resolution{passedResolutions.length !== 1 ? 's' : ''} not yet marked complete
              </button>
            )}
            {shownResolutions.map(r => (
              <div key={r.id} style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: '#fdf0dc',
                border: '1px solid #e8c880',
                borderLeft: '4px solid var(--warning)',
                borderRadius: 7,
                gap: 12,
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--text1)',
                  }}>
                    {String(r.status || '').toLowerCase() === 'passed' ? 'Passed resolution' : 'Resolution awaiting action'} — {r.description}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 2 }}>
                    {r.resolution_number ? `${r.resolution_number} · ` : ''}Passed {fmt(r.date_passed)} · {isResolutionOpen(r.status) ? 'Not done yet' : r.status}
                  </div>
                </div>
                {onNavigate && (
                  <button
                    onClick={() => onNavigate('minutes')}
                    style={{
                      fontSize: 14,
                      background: '#fff',
                      color: '#7a4f00',
                      border: '1px solid #e8c880',
                      borderRadius: 6,
                      padding: '5px 12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                      fontFamily: 'DM Sans, sans-serif',
                    }}
                  >Review →</button>
                )}
              </div>
            ))}
            {d.actions.length > overdueActions.length && onNavigate && (
              <div
                onClick={() => onNavigate('minutes')}
                style={{
                  fontSize: 14,
                  color: 'var(--brand)',
                  fontWeight: 600,
                  padding: '4px 14px',
                  cursor: 'pointer',
                }}
              >
                +{d.actions.length - overdueActions.length} more open action{d.actions.length - overdueActions.length !== 1 ? 's' : ''}, not yet due →
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── AI GOVERNANCE REPORT MODAL ─────────────────────────────────── */}
      {(showReport || aiError) && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, width: '100%', maxWidth: 720, padding: 32, position: 'relative', boxShadow: '0 8px 40px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, margin: 0, color: 'var(--brand)' }}>✨ AI Governance Report</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                {aiReport && (
                  <button
                    onClick={copyReport}
                    style={{ background: copied ? '#e8f4ef' : 'var(--surface2)', color: copied ? 'var(--brand)' : 'var(--text2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
                  >
                    {copied ? '✅ Copied' : '📋 Copy'}
                  </button>
                )}
                <button
                  onClick={() => { setShowReport(false); setAiError(''); setAiReport(''); }}
                  style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 12px', fontSize: 14, cursor: 'pointer', color: 'var(--text2)', fontWeight: 600 }}
                >
                  ✕
                </button>
              </div>
            </div>
            {aiError ? (
              <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '14px 16px', color: 'var(--danger)', fontSize: 14 }}>{aiError}</div>
            ) : (
              <div style={{ fontSize: 14, lineHeight: 1.8, color: 'var(--text1)' }}>{renderReportText(aiReport)}</div>
            )}
          </div>
        </div>
      )}

      {/* ── AI FINANCIAL REPORT MODAL ──────────────────────────────────── */}
      {(showFinReport || finAiError) && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, width: '100%', maxWidth: 720, padding: 32, position: 'relative', boxShadow: '0 8px 40px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, margin: 0, color: 'var(--brand)' }}>✨ AI Financial Report</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                {finAiReport && (
                  <button
                    onClick={copyFinReport}
                    style={{ background: copied ? '#e8f4ef' : 'var(--surface2)', color: copied ? 'var(--brand)' : 'var(--text2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
                  >
                    {copied ? '✅ Copied' : '📋 Copy'}
                  </button>
                )}
                <button
                  onClick={() => { setShowFinReport(false); setFinAiError(''); setFinAiReport(''); }}
                  style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 12px', fontSize: 14, cursor: 'pointer', color: 'var(--text2)', fontWeight: 600 }}
                >
                  ✕
                </button>
              </div>
            </div>
            {finAiError ? (
              <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '14px 16px', color: 'var(--danger)', fontSize: 14 }}>{finAiError}</div>
            ) : (
              <div style={{ fontSize: 14, lineHeight: 1.8, color: 'var(--text1)' }}>{renderReportText(finAiReport)}</div>
            )}
          </div>
        </div>
      )}

      {/* ── AI COMPLIANCE REPORT MODAL ─────────────────────────────────── */}
      {(showCompReport || compAiError) && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, width: '100%', maxWidth: 720, padding: 32, position: 'relative', boxShadow: '0 8px 40px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, margin: 0, color: 'var(--brand)' }}>✨ AI Compliance Report</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                {compAiReport && (
                  <button
                    onClick={copyComplianceReport}
                    style={{ background: copied ? '#e8f4ef' : 'var(--surface2)', color: copied ? 'var(--brand)' : 'var(--text2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
                  >
                    {copied ? '✅ Copied' : '📋 Copy'}
                  </button>
                )}
                <button
                  onClick={() => { setShowCompReport(false); setCompAiError(''); setCompAiReport(''); setCompSourceList(null); }}
                  style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 12px', fontSize: 14, cursor: 'pointer', color: 'var(--text2)', fontWeight: 600 }}
                >
                  ✕
                </button>
              </div>
            </div>
            {compAiError ? (
              <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '14px 16px', color: 'var(--danger)', fontSize: 14 }}>{compAiError}</div>
            ) : (
              <>
                <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, lineHeight: 1.6, color: 'var(--text2)' }}>
                  <strong>Draft for trustees.</strong> This report only uses your marae's own records and the sources listed beside each item. Where it says "no source found", that is MaraeHub's suggestion only. Open the source link to check it yourself. The decision is yours.
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.8, color: 'var(--text1)' }}>{renderReportText(compAiReport)}</div>
                {compSourceList && (
                  <div style={{ marginTop: 24, borderTop: '1px solid var(--border)', paddingTop: 16, fontSize: 13, lineHeight: 1.6, color: 'var(--text1)' }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>Sources behind this report</div>
                    <div style={{ color: 'var(--text2)', marginBottom: 10 }}>Added by MaraeHub from its checked source list, not written by AI. Open a link to check it yourself.</div>
                    {compSourceList.withSource.map((e, i) => (
                      <div key={`s${i}`} style={{ marginBottom: 8 }}>
                        <strong>{e.name}</strong> <span style={{ color: 'var(--text2)' }}>({e.category}; {e.classLabel})</span>
                        {e.sources.map((s, j) => (
                          <div key={j} style={{ marginLeft: 12, color: 'var(--text2)' }}>
                            {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a> : s.name}
                            {s.partly ? ' (only partly checked)' : ''}{s.checkedOn ? `, checked by MaraeHub ${s.checkedOn}` : ''}
                          </div>
                        ))}
                      </div>
                    ))}
                    {compSourceList.noSource.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <strong>No source found (MaraeHub suggestion only)</strong>
                        {compSourceList.noSource.map((e, i) => (
                          <div key={`n${i}`} style={{ marginLeft: 12, color: 'var(--text2)' }}>{e.name} <span>({e.category}; {e.classLabel})</span></div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── AI ACTIONS & TASKS REPORT MODAL ────────────────────────────── */}
      {(showTasksReport || tasksAiError) && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, width: '100%', maxWidth: 720, padding: 32, position: 'relative', boxShadow: '0 8px 40px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, margin: 0, color: 'var(--brand)' }}>✨ AI Actions & Tasks Report</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                {tasksAiReport && (
                  <button
                    onClick={copyTasksReport}
                    style={{ background: copied ? '#e8f4ef' : 'var(--surface2)', color: copied ? 'var(--brand)' : 'var(--text2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
                  >
                    {copied ? '✅ Copied' : '📋 Copy'}
                  </button>
                )}
                <button
                  onClick={() => { setShowTasksReport(false); setTasksAiError(''); setTasksAiReport(''); }}
                  style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 12px', fontSize: 14, cursor: 'pointer', color: 'var(--text2)', fontWeight: 600 }}
                >
                  ✕
                </button>
              </div>
            </div>
            {tasksAiError ? (
              <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, padding: '14px 16px', color: 'var(--danger)', fontSize: 14 }}>{tasksAiError}</div>
            ) : (
              <div style={{ fontSize: 14, lineHeight: 1.8, color: 'var(--text1)' }}>{renderReportText(tasksAiReport)}</div>
            )}
          </div>
        </div>
      )}


      {/* ══════════════════════════ MARAE STATUS (14yhc7kp7xg Step 3 — Compliance + Governance + Resources + Workflow Activity + Workload + Community merged) ══════════════════════════ */}
      <GroupHeading title="Marae Status" open={statusOpen} onToggle={toggleStatus} />
      {statusOpen && (<>

      {/* ── TWO-COLUMN: COMPLIANCE + GOALS (14yhc7kp7xg Step 4 layout check — comparable shape: both a 5-stat grid plus up to 3 flagged items) ────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20, marginBottom: 20 }}>

      {/* ── COMPLIANCE TRACKER ─────────────────────────────────────────── */}
      <StatusCard
        icon="📋"
        title={COMPLIANCE_LABEL === 'Compliance' ? 'Compliance Tracker' : COMPLIANCE_LABEL}
        level={complianceLevel}
        number={complianceNumber}
        message={complianceMessage}
        trend={complianceTrend}
        rightContent={(d.entities || []).length > 0 && (
          <select
            className="no-print"
            value={complianceEntityFilter}
            onChange={e => setComplianceEntityFilter(e.target.value)}
            style={{ fontSize: 14, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', cursor: 'pointer' }}
          >
            <option value="all">All Entities</option>
            {d.entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        )}
      >
        {complianceForPanel.length === 0 ? (
          <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>Add items in the Compliance tab</div>
        ) : (
          <>
            {/* Secondary detail — existing 5-stat grid, kept as-is, always shown when items exist */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, marginBottom: 14 }}>
              {[
                { label: 'Overdue',   count: panelOverdueCompliance.length,  dot: '#d9534f', bg: '#faeae7', color: '#a63020' },
                { label: 'Due Soon',  count: panelDueSoonCompliance.length,  dot: '#c8902a', bg: '#fdf0dc', color: '#7a4f00' },
                { label: 'Not Yet Assessed', count: panelNeverAssessedCompliance.length, dot: '#7a7268', bg: '#f5f0e8', color: 'var(--text3)' },
                { label: 'Compliant', count: panelCompliantComplianceArr.length, dot: '#2e7d52', bg: '#e8f4ef', color: '#1a4a3a' },
                { label: '% Compliant', count: panelCompliancePct === null ? '—' : `${panelCompliancePct}%`, dot: '#4a6fa5', bg: '#eaf0fa', color: '#1a4a8a' },
              ].map(s => (
                <div key={s.label} style={{ textAlign: 'center', padding: '8px 4px', background: s.bg, borderRadius: 8, borderTop: `3px solid ${s.dot}` }}>
                  <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, color: s.color, lineHeight: 1 }}>{s.count}</div>
                  <div style={{ fontSize: 14, color: s.color, fontWeight: 600, marginTop: 3 }}>{s.label}</div>
                </div>
              ))}
            </div>

            {/* Flagged items — overdue + due soon, shown whenever either exists */}
            {(panelOverdueCompliance.length > 0 || panelDueSoonCompliance.length > 0) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: panelNeverAssessedCompliance.length > 0 ? 14 : 0 }}>
                {[...panelOverdueCompliance, ...panelDueSoonCompliance].slice(0, 3).map(c => {
                  const overdue = new Date(c.due_date + 'T12:00:00') < today;
                  const dot   = overdue ? '#d9534f' : '#c8902a';
                  const bg    = overdue ? '#faeae7' : '#fdf0dc';
                  const daysLeft = Math.ceil((new Date(c.due_date + 'T12:00:00') - today) / 86400000);
                  return (
                    <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: overdue ? '9px 12px' : '7px 10px', background: bg, borderRadius: 7, borderLeft: `${overdue ? 4 : 3}px solid ${dot}`, gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{c.name}</div>
                        <div style={{ fontSize: 14, color: overdue ? dot : 'var(--text3)', marginTop: 1 }}>
                          {overdue ? `${Math.abs(daysLeft)}d overdue` : daysLeft === 0 ? 'Due today' : `Due in ${daysLeft}d`} · {fmt(c.due_date)}
                        </div>
                        <OwnerLine owner={c.responsible_name} color={overdue ? dot : 'var(--text3)'} navTo="compliance" onNavigate={onNavigate} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ fontSize: 14, background: 'rgba(255,255,255,0.7)', color: dot, borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>
                          {overdue ? 'Overdue' : 'Due Soon'}
                        </span>
                        {onNavigate && (
                          <button
                            onClick={() => onNavigate('compliance')}
                            style={{ fontSize: 14, background: 'rgba(255,255,255,0.6)', color: dot, border: `1px solid ${dot}`, borderRadius: 6, padding: '3px 10px', fontWeight: 700, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif' }}
                          >
                            {NAV_LABELS.compliance}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <ViewAllLink shown={3} total={panelOverdueCompliance.length + panelDueSoonCompliance.length} navTo="compliance" onNavigate={onNavigate} />
              </div>
            )}

            {/* Never-assessed — collapsible sub-section, unchanged behavior, shown whenever any exist */}
            {panelNeverAssessedCompliance.length > 0 && (
              !showNeverAssessedDetail ? (
                <div
                  onClick={() => setShowNeverAssessedDetail(true)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', background: '#f5f0e8', borderRadius: 7, cursor: 'pointer' }}
                >
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text3)' }}>
                    📋 {panelNeverAssessedCompliance.length} item{panelNeverAssessedCompliance.length !== 1 ? 's' : ''} not yet assessed — click to see
                  </span>
                  <span style={{ fontSize: 14, color: 'var(--text3)' }}>▼</span>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text3)' }}>
                      📋 {panelNeverAssessedCompliance.length} item{panelNeverAssessedCompliance.length !== 1 ? 's' : ''} not yet assessed — no due date, not checked yet:
                    </span>
                    <span onClick={() => setShowNeverAssessedDetail(false)} style={{ fontSize: 14, color: 'var(--text3)', cursor: 'pointer' }}>▲ Hide</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {panelNeverAssessedCompliance.map(c => (
                      <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', background: '#f5f0e8', borderRadius: 7, borderLeft: '3px solid #7a7268', gap: 8 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{c.name}</div>
                          <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 1 }}>No due date set · never checked</div>
                          <OwnerLine owner={c.responsible_name} color="var(--text3)" navTo="compliance" onNavigate={onNavigate} />
                        </div>
                        {onNavigate && (
                          <button
                            onClick={() => onNavigate('compliance')}
                            style={{ fontSize: 14, background: 'rgba(255,255,255,0.6)', color: '#7a7268', border: '1px solid #7a7268', borderRadius: 6, padding: '3px 10px', fontWeight: 700, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif' }}
                          >
                            {NAV_LABELS.compliance}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )
            )}

            {BOARD_NEXT_DUE && (() => {
              const upcoming = upcomingCompliance(complianceForPanel, d.completions, 3);
              return (
                <div style={{ marginTop: 14, fontSize: 14 }}>
                  {upcoming.length > 0 && (
                    <>
                      <div style={{ fontWeight: 700, color: 'var(--text2)', marginBottom: 4 }}>Coming up</div>
                      {upcoming.map(u => (
                        <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0', color: 'var(--text2)' }}>
                          <span style={{ minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{u.name}</span>
                          <span style={{ whiteSpace: 'nowrap' }}>Due {fmt(u.due_date)}{u.last_done ? ` · last done ${fmt(u.last_done)}` : ' · nothing recorded yet'}</span>
                        </div>
                      ))}
                    </>
                  )}
                  {onNavigate && (
                    <button type="button" onClick={() => onNavigate('compliance', { section: 'history' })}
                      style={{ marginTop: 6, fontSize: 14, fontWeight: 600, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                      See what was done and when →
                    </button>
                  )}
                </div>
              );
            })()}

            {complianceLevel === 'green' && (
              <div style={{ fontSize: 14, color: '#1a4a3a', fontWeight: 500 }}>
                ✅ {panelCompliantComplianceArr.length} item{panelCompliantComplianceArr.length !== 1 ? 's' : ''} compliant, none overdue
              </div>
            )}
          </>
        )}
      </StatusCard>

      {/* ── STRATEGIC GOALS SUMMARY ──────────────────────────────────── */}
      <StatusCard icon="🎯" title="Strategic Goals" level={goalsLevel} number={goalsNumber} message={goalsMessage} trend={goalsTrend}>
        {d.goals.length === 0 ? (
          <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>Add goals in the Goals tab</div>
        ) : goalsBehind.length === 0 && goalsAtRisk.length === 0 ? (
          <div style={{ fontSize: 14, color: '#1a4a3a', background: '#e8f4ef', borderRadius: 7, padding: '8px 12px', fontWeight: 500 }}>
            ✅ All goals are on track or completed
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, marginBottom: 14 }}>
              {[
                { label: 'On Track',    count: goalsOnTrack.length,  dot: '#2e7d52', bg: '#e8f4ef', color: '#1a4a3a' },
                { label: 'At Risk',     count: goalsAtRisk.length,   dot: '#c8902a', bg: '#fdf0dc', color: '#7a4f00' },
                { label: 'Behind',      count: goalsBehind.length,   dot: '#d9534f', bg: '#faeae7', color: '#a63020' },
                { label: 'Completed',   count: goalsComplete.length, dot: '#6b42a8', bg: '#f0ecf8', color: '#6b42a8' },
                { label: '% On Track',  count: goalsPct === null ? '—' : `${goalsPct}%`, dot: '#4a6fa5', bg: '#eaf0fa', color: '#1a4a8a' },
              ].map(s => (
                <div key={s.label} style={{ textAlign: 'center', padding: '8px 4px', background: s.bg, borderRadius: 8, borderTop: `3px solid ${s.dot}` }}>
                  <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, color: s.color, lineHeight: 1 }}>{s.count}</div>
                  <div style={{ fontSize: 14, color: s.color, fontWeight: 600, marginTop: 3 }}>{s.label}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {[...goalsBehind, ...goalsAtRisk].slice(0, 3).map(g => {
                const light = goalLight(g);
                const dot   = light === 'red' ? '#d9534f' : '#c8902a';
                const bg    = light === 'red' ? '#faeae7' : '#fdf0dc';
                const label = light === 'red' ? 'Behind' : 'At Risk';
                return (
                  <div key={g.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 10px', background: bg, borderRadius: 7, borderLeft: `3px solid ${dot}` }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: dot, flexShrink: 0, marginTop: 4 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{g.name}</div>
                      {g.target_date && <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 2 }}>Target: {fmt(g.target_date)}</div>}
                      <OwnerLine owner={g.responsible_name} color={dot} navTo="goals" onNavigate={onNavigate} />
                    </div>
                    <span style={{ fontSize: 14, background: 'rgba(255,255,255,0.7)', color: dot, borderRadius: 20, padding: '2px 8px', fontWeight: 700, flexShrink: 0 }}>{label}</span>
                    {onNavigate && (
                      <button
                        onClick={() => onNavigate('goals')}
                        style={{ fontSize: 14, background: 'rgba(255,255,255,0.6)', color: dot, border: `1px solid ${dot}`, borderRadius: 6, padding: '3px 10px', fontWeight: 700, cursor: 'pointer', flexShrink: 0, fontFamily: 'DM Sans, sans-serif' }}
                      >
                        {NAV_LABELS.goals}
                      </button>
                    )}
                  </div>
                );
              })}
              <ViewAllLink shown={3} total={goalsBehind.length + goalsAtRisk.length} navTo="goals" onNavigate={onNavigate} />
            </div>
          </>
        )}
      </StatusCard>

      </div>

      {/* ── TWO-COLUMN: RISK + FINANCIAL HEALTH (14yhc7kp7xg Step 4 layout check) ────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20, marginBottom: 20 }}>

      {/* ── RISK REGISTER (folded into Compliance) ─────────────────────── */}
      <StatusCard
        icon="🛡️"
        title="Risk Register"
        level={riskLevel}
        number={riskNumber}
        message={riskMessage}
        trend={riskTrend}
        rightContent={
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {panelHighOpenRisks.length > 0 && (
              <span
                onClick={() => setShowFullRisks(v => !v)}
                style={{ fontSize: 14, color: 'var(--text3)', cursor: 'pointer', fontWeight: 600 }}
              >
                {showFullRisks ? 'Show shorter risks' : 'Show full risks'}
              </span>
            )}
            {(d.entities || []).length > 0 && (
              <select
                className="no-print"
                value={riskEntityFilter}
                onChange={e => setRiskEntityFilter(e.target.value)}
                style={{ fontSize: 14, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', cursor: 'pointer' }}
              >
                <option value="all">All Entities</option>
                {d.entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
              </select>
            )}
          </div>
        }
      >
        {risksForPanel.length === 0 ? (
          <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>Add risks in the Risk Register tab</div>
        ) : (panelOpenRisks.length > 0 && panelRiskControlsPct < LOW_CONTROLS_THRESHOLD) ? (
          <div style={{ fontSize: 14, color: '#7a4f00', background: '#fdf0dc', borderRadius: 7, padding: '8px 12px', fontWeight: 500 }}>
            ⚠️ No high-rated open risks, but only {panelRiskControlsPct}% of open risks have documented controls
          </div>
        ) : panelHighOpenRisks.length === 0 ? (
          <div style={{ fontSize: 14, color: '#1a4a3a', background: '#e8f4ef', borderRadius: 7, padding: '8px 12px', fontWeight: 500 }}>
            ✅ No high-rated open risks
            {panelOpenRisks.length > 0 ? ` · ${panelRiskControlsPct}% of open risks have controls listed` : ''}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 2 }}>
              {panelRiskControlsPct}% of open risks have controls listed
            </div>
            {panelHighOpenRisks.slice(0, 3).map(r => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', background: '#faeae7', borderRadius: 7, borderLeft: '3px solid #d9534f', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                    ⚠️ {showFullRisks ? stripUrls(r.risk_description) : truncate(stripUrls(r.risk_description))}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 1 }}>
                    {r.category} · {r.status}{r.review_date && ` · Review by ${fmt(r.review_date)}`}
                  </div>
                  <OwnerLine owner={r.owner} color="#a63020" navTo="risks" onNavigate={onNavigate} />
                </div>
                <span style={{ fontSize: 14, background: 'rgba(255,255,255,0.7)', color: '#a63020', borderRadius: 20, padding: '2px 8px', fontWeight: 700, flexShrink: 0 }}>High</span>
                {onNavigate && (
                  <button
                    onClick={() => onNavigate('risks')}
                    style={{ fontSize: 14, background: 'rgba(255,255,255,0.6)', color: '#a63020', border: '1px solid #f0b8b0', borderRadius: 6, padding: '3px 10px', fontWeight: 700, cursor: 'pointer', flexShrink: 0, fontFamily: 'DM Sans, sans-serif' }}
                  >
                    {NAV_LABELS.risks}
                  </button>
                )}
              </div>
            ))}
            <ViewAllLink shown={3} total={panelHighOpenRisks.length} navTo="risks" onNavigate={onNavigate} />
          </div>
        )}
        {onNavigate && risksForPanel.length > 0 && (
          <button
            onClick={() => onNavigate('risks')}
            style={{ marginTop: 10, fontSize: 14, background: 'none', border: '1px solid var(--border)', color: 'var(--brand)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
          >
            View Risk Register →
          </button>
        )}
      </StatusCard>


      {/* ── FINANCIAL HEALTH ───────────────────────────────────────────── */}
      {isAdmin && (
      <StatusCard
        icon="📊"
        title="Financial Health"
        level={financeLevel}
        number={financeNumber}
        message={financeMessage}
        rightContent={(d.entities || []).length > 0 && !xeroConnected && (
          <select
            className="no-print"
            value={financeEntityFilter}
            onChange={e => setFinanceEntityFilter(e.target.value)}
            style={{ fontSize: 14, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', cursor: 'pointer' }}
          >
            <option value="all">All Entities</option>
            {d.entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        )}
      >
        <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 10 }}>FY {fyLabelStr}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: finOverBudgetCats.length > 0 ? 14 : 0 }}>
          {[
            { label: 'Total Income', value: `$${(panelFinTotalIncome/1000).toFixed(1)}k`, icon: '💵', bg: '#e8f4ef', color: 'var(--brand)' },
            { label: 'Total Expenses', value: `$${(panelFinTotalExpenses/1000).toFixed(1)}k`, icon: '📤', bg: '#faeae7', color: panelFinTotalExpenses > panelFinTotalIncome ? 'var(--danger)' : 'var(--text1)' },
            {
              label: (panelFinTotalIncome === 0 && panelFinTotalExpenses === 0) ? 'No Data Yet' : panelFinNet >= 0 ? 'Net Surplus' : 'Net Deficit',
              value: `$${(Math.abs(panelFinNet)/1000).toFixed(1)}k`,
              icon: (panelFinTotalIncome === 0 && panelFinTotalExpenses === 0) ? '📊' : panelFinNet >= 0 ? '✅' : '⚠️',
              bg: (panelFinTotalIncome === 0 && panelFinTotalExpenses === 0) ? '#f5f0e8' : panelFinNet >= 0 ? '#e8f4ef' : '#faeae7',
              color: (panelFinTotalIncome === 0 && panelFinTotalExpenses === 0) ? 'var(--text3)' : panelFinNet >= 0 ? 'var(--brand)' : 'var(--danger)',
            },
          ].map((t, i) => (
            <div key={i} style={{ textAlign: 'center', padding: '12px 8px', background: t.bg, borderRadius: 8 }}>
              <div style={{ fontSize: 16, marginBottom: 4 }}>{t.icon}</div>
              <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, fontWeight: 700, color: t.color }}>{t.value}</div>
              <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 2 }}>{t.label}</div>
            </div>
          ))}
        </div>
        {xeroConnected ? (
          <div style={{ fontSize: 14, color: 'var(--text3)' }}>
            🔄 Synced from Xero, {minsAgo(d.xero.lastSyncedAt)}
          </div>
        ) : d.xero?.status === 'error' ? (
          <div style={{ fontSize: 14, color: 'var(--danger)' }}>
            ⚠️ Unable to sync with Xero right now
          </div>
        ) : finOverBudgetCats.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {finOverBudgetCats.map(cat => (
              <span key={cat} onClick={() => onNavigate && onNavigate('finance')} style={{ fontSize: 14, fontWeight: 600, background: '#faeae7', color: 'var(--danger)', border: '1px solid #f0b8b0', borderRadius: 20, padding: '3px 10px', cursor: onNavigate ? 'pointer' : 'default' }}>
                🔴 Over budget — {cat}
              </span>
            ))}
          </div>
        ) : (
          panelFinTotalIncome > 0 || panelFinTotalExpenses > 0 ? (
            <div style={{ fontSize: 14, color: '#1a4a3a', background: '#e8f4ef', borderRadius: 7, padding: '7px 12px', fontWeight: 500 }}>
              ✅ All budget categories within limits
            </div>
          ) : (
            <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>Add income and expenses in the Finance tab</div>
          )
        )}
      </StatusCard>
      )}

      </div>

      {/* ── TWO-COLUMN: GRANTS + SERVICE REMINDERS (ASSETS) ────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20, marginBottom: 20 }}>

        {/* ── GRANTS PIPELINE ────────────────────────────────────────── */}
        <StatusCard icon="💰" title="Grants Pipeline" level={grantsLevel} number={grantsNumber} message={grantsMessage}>
          {periodPipeline.length === 0 ? (
            <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>No active grant applications</div>
          ) : <>{periodPipeline.slice(0, 3).map(g => {
            const ss = STATUS_STYLES[g.status] || STATUS_STYLES.researching;
            const daysLeft = g.deadline ? Math.ceil((new Date(g.deadline + 'T12:00:00') - today) / (1000 * 60 * 60 * 24)) : null;
            const urgent = daysLeft !== null && daysLeft >= 0 && daysLeft <= 14;
            return (
              <div key={g.id} style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--cream2)', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{g.name}</div>
                  <div style={{ fontSize: 14, color: urgent ? 'var(--warning)' : 'var(--text3)' }}>
                    {g.funder}{g.amount && ` · ${fmtMoney(g.amount)}`}
                    {g.deadline && ` · ${urgent ? `⚠️ ${daysLeft}d left` : `Due ${fmt(g.deadline)}`}`}
                  </div>
                  <OwnerLine owner={g.owner} color="var(--text3)" navTo="grants" onNavigate={onNavigate} />
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                  <span style={{ fontSize: 14, background: ss.bg, color: ss.color, borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>{g.status}</span>
                  {onNavigate && (
                    <button
                      onClick={() => onNavigate('grants')}
                      style={{ fontSize: 14, background: 'none', border: '1px solid var(--border)', color: 'var(--brand)', borderRadius: 6, padding: '2px 8px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
                    >
                      {NAV_LABELS.grants}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <ViewAllLink shown={3} total={periodPipeline.length} navTo="grants" onNavigate={onNavigate} /></>}
        </StatusCard>

        {/* ── SERVICE REMINDERS ──────────────────────────────────────── */}
        <StatusCard icon="🔧" title="Service Reminders (60 days)" level={serviceLevel} number={serviceNumber} message={serviceMessage} trend={serviceTrend}>
          {upcomingReminders.length === 0 ? (
            <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>
              No reminders due in next 60 days
            </div>
          ) : (
            <>
              {upcomingReminders.slice(0, 3).map(r => {
            const overdue = new Date(r.due_date + 'T12:00:00') < today;
            const daysLeft = Math.ceil((new Date(r.due_date + 'T12:00:00') - today) / (1000 * 60 * 60 * 24));
            const matchedTpl = matchWorkflowTemplate(r.type, d.templates || []);
            const assetName = assetMap[r.asset_id] || 'Asset';
            return (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid var(--cream2)', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: overdue ? 600 : 400, color: overdue ? 'var(--danger)' : 'var(--text1)' }}>
                    {assetName} — {r.type}
                  </div>
                  <div style={{ fontSize: 14, color: overdue ? 'var(--danger)' : 'var(--text3)' }}>
                    {overdue ? `Overdue by ${Math.abs(daysLeft)}d` : daysLeft === 0 ? 'Due today' : `Due in ${daysLeft}d`} · {fmt(r.due_date)}
                  </div>
                  <OwnerLine owner={r.owner} color={overdue ? 'var(--danger)' : 'var(--text3)'} navTo="assets" onNavigate={onNavigate} />
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                  {matchedTpl && onStartWorkflow && (
                    <button
                      onClick={() => onStartWorkflow({
                        templateId: matchedTpl.id,
                        workflowName: `${matchedTpl.name} — ${assetName}`,
                        sourceName: `${assetName} — ${r.type} due ${r.due_date}`,
                        triggerType: 'service_reminder',
                      })}
                      style={{ fontSize: 14, background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontWeight: 600, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif' }}>
                      ⚙️ Start Workflow →
                    </button>
                  )}
                  {onNavigate && (
                    <button
                      onClick={() => onNavigate('assets')}
                      style={{ fontSize: 14, background: 'none', border: '1px solid var(--border)', color: 'var(--brand)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
                    >
                      {NAV_LABELS.assets}
                    </button>
                  )}
                  <span style={{ fontSize: 14, background: overdue ? '#faeae7' : '#fdf0dc', color: overdue ? 'var(--danger)' : '#7a4f00', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>
                    {overdue ? 'Overdue' : 'Due soon'}
                  </span>
                </div>
              </div>
            );
              })}
              <ViewAllLink shown={3} total={upcomingReminders.length} navTo="assets" onNavigate={onNavigate} />
            </>
          )}
        </StatusCard>
      </div>

      {/* ── COMMUNITY FEEDBACK ─────────────────────────────────────────── */}
      <div className="panel" style={{ marginBottom: 8 }}>
        <SectionTitle
          icon="⭐"
          title="Community Feedback"
          note={`(${pl})`}
          rightContent={periodComments.length > 0 && (
            <span
              onClick={() => setShowAllFull(v => !v)}
              style={{ fontSize: 14, color: 'var(--text3)', cursor: 'pointer', fontWeight: 600 }}
            >
              {showAllFull ? 'Show shorter comments' : 'Show full comments'}
            </span>
          )}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: 24 }}>
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            {avgRating ? (
              <>
                <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 48, fontWeight: 700, color: '#f4a400', lineHeight: 1 }}>{Number(avgRating).toFixed(1)}</div>
                <div style={{ fontSize: 22, color: '#f4a400', marginBottom: 6 }}><Stars rating={Number(avgRating)} /></div>
                <div style={{ fontSize: 14, color: 'var(--text3)' }}>from {periodFeedbackScores.length} response{periodFeedbackScores.length !== 1 ? 's' : ''}</div>
              </>
            ) : (
              <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic', paddingTop: 16 }}>No feedback in this period</div>
            )}
          </div>
          <div>
            {periodComments.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>No comments in this period</div>
            ) : periodComments.map((f, i) => (
              <div key={i} style={{ padding: '10px 12px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)', marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div style={{ display: 'flex', gap: 3 }}>
                    {[1,2,3,4,5].map(n => <span key={n} style={{ fontSize: 14, color: n <= (f.rating_overall || 0) ? '#f4a400' : '#ddd' }}>★</span>)}
                    <span style={{ fontSize: 14, color: 'var(--text3)', marginLeft: 6 }}>
                      {new Date(f.created_at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  {onNavigate && (
                    <button
                      onClick={() => onNavigate('bookings')}
                      style={{ fontSize: 14, background: 'none', border: '1px solid var(--border)', color: 'var(--brand)', borderRadius: 6, padding: '2px 8px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
                    >
                      {NAV_LABELS.bookings}
                    </button>
                  )}
                </div>
                {showAllFull ? (
                  <div style={{ fontSize: 14, color: 'var(--text2)', fontStyle: 'italic', lineHeight: 1.6 }}>
                    "{stripUrls(f.experience)}"
                  </div>
                ) : (
                  <div style={{ fontSize: 14, color: 'var(--text2)', fontStyle: 'italic', lineHeight: 1.6 }}>
                    "{stripUrls(expandedComments.has(i) || f.experience.length <= 150 ? f.experience : f.experience.slice(0, 150) + '…')}"
                    {f.experience.length > 150 && (
                      <span
                        onClick={() => toggleComment(i)}
                        style={{ marginLeft: 6, fontSize: 14, color: 'var(--brand)', cursor: 'pointer', fontWeight: 600, fontStyle: 'normal' }}
                      >
                        {expandedComments.has(i) ? 'Show less' : 'Read more'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── TWO-COLUMN: WORKFLOW ACTIVITY + WORKLOAD BY TRUSTEE (14yhc7kp7xg Step 4 layout check) ────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20 }}>

      {/* ── WORKFLOW ACTIVITY — moved here as part of Marae Status in the 14yhc7kp7xg Step 3 reorg ── */}
      {d.workflowInstances.length > 0 && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Workflow Activity</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ textAlign: 'center', padding: '7px 14px', background: '#e8eef8', borderRadius: 8, borderTop: '3px solid #1a4a8a', minWidth: 72 }}>
              <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700, color: '#1a4a8a', lineHeight: 1 }}>{activeWorkflows.length}</div>
              <div style={{ fontSize: 14, color: '#1a4a8a', fontWeight: 600, marginTop: 2 }}>Active</div>
            </div>
            <div style={{ textAlign: 'center', padding: '7px 14px', background: '#e8f4ef', borderRadius: 8, borderTop: '3px solid #2e7d52', minWidth: 72 }}>
              <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700, color: '#1a4a3a', lineHeight: 1 }}>{completedWorkflowsThisMonth.length}</div>
              <div style={{ fontSize: 14, color: '#1a4a3a', fontWeight: 600, marginTop: 2 }}>Done this month</div>
            </div>
            {activeWorkflows.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginLeft: 4 }}>
                {(showMoreWorkflows ? activeWorkflows : activeWorkflows.slice(0, 3)).map(w => (
                  <div key={w.id} style={{ fontSize: 14, color: 'var(--text2)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#1a4a8a', flexShrink: 0, display: 'inline-block' }} />
                    {w.name}{w.entity_name && <span style={{ color: 'var(--text3)' }}> · {w.entity_name}</span>}
                  </div>
                ))}
                {activeWorkflows.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowMoreWorkflows(s => !s)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, width: 'fit-content',
                      background: 'var(--surface2)', border: '1px solid var(--border)',
                      borderRadius: 6, padding: '4px 10px', cursor: 'pointer',
                      fontSize: 14, fontWeight: 600, color: 'var(--text2)',
                      fontFamily: 'DM Sans, sans-serif', marginTop: 2,
                    }}
                  >
                    <span>{showMoreWorkflows ? '▲' : '▼'}</span>
                    <span>{showMoreWorkflows ? 'Show less' : `+${activeWorkflows.length - 3} more active`}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── WORKLOAD BY TRUSTEE — collapsed by default, per direct request: this
           is a genuine cross-module rollup (Compliance/Tasks/Risk/Service
           Reminders/Minutes/Goals), not any one module's content, so Board
           View is the structurally right place for it -- the ask was reduced
           visibility, not relocation. Same collapse-behind-a-toggle idiom
           already used by Performance History/full-risks/full-actions
           elsewhere on this page, not a new pattern. ── */}
      {workloadRollup.length > 0 && (
        <div id="workload-by-trustee" className="panel" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
               onClick={() => setShowWorkload(v => !v)}>
            <SectionTitle icon="⚖️" title="Workload by Trustee" note="open items across Compliance, Tasks, Risk, Service Reminders, Minutes, Goals" />
            <span style={{ fontSize: 14, color: 'var(--text3)' }}>{showWorkload ? '▲ Hide' : '▼ View Workload'}</span>
          </div>

          {showWorkload && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(showAllWorkload ? workloadRows : workloadRows.slice(0, 5)).map(w => (
                  <div key={w.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{w.name}</div>
                    <div style={{ fontSize: 14, color: 'var(--text2)' }}>{w.total} open</div>
                    {w.overdue > 0 && (
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger, #c0392b)' }}>{w.overdue} overdue</div>
                    )}
                  </div>
                ))}
              </div>
              {workloadRollup.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllWorkload(s => !s)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                    background: 'var(--surface2)', border: '1px solid var(--border)',
                    borderRadius: 8, padding: '10px 16px', cursor: 'pointer',
                    fontSize: 14, fontWeight: 600, color: 'var(--text2)',
                    fontFamily: 'DM Sans, sans-serif', marginTop: 8,
                  }}
                >
                  <span>{showAllWorkload ? '▲' : '▼'}</span>
                  <span>{showAllWorkload ? 'Show less' : `+${workloadRollup.length - 5} more`}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      </div>

      {/* ══════════════════════════ WHAT'S COMING (14yhc7kp7xg Step 3 — renamed from Operations) ══════════════════════════ */}
      </>)}

      <GroupHeading title="What's Coming" open={comingOpen} onToggle={toggleComing} />
      {comingOpen && (<>

      {/* ── TWO-COLUMN: (BOOKINGS + PROJECTS, stacked) + AI REPORTS -- 14yhc7kp7xg
           layout check: pairing What's Coming directly against AI Reports as
           two side-by-side composite grids was rejected (unbounded Active
           Projects list + already-2-column What's Coming would squeeze both
           Bookings and Projects to quarter-width). First-principles fix
           instead of skipping the pairing: (1) Bookings + Projects now stack
           vertically in one column, so each still gets full half-page width
           like every other panel in every other pairing; (2) Active Projects
           capped to 3 + ViewAllLink, same pattern already used by Compliance/
           Risk/Goals, closing the unbounded-height gap instead of avoiding
           it. periodProjects itself stays unsliced -- the AI report text
           generation above still needs the full list. ────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20, marginBottom: 20 }}>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* ── UPCOMING BOOKINGS ──────────────────────────────────────── */}
          <div className="panel">
            <SectionTitle icon="📅" title="Upcoming Bookings" count={periodUpcoming.length} note={`(${pl})`} />
            {periodUpcoming.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>No upcoming bookings for this period</div>
            ) : periodUpcoming.map(b => (
              <div key={b.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--cream2)' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{b.occasion}</div>
                  <div style={{ fontSize: 14, color: 'var(--text3)' }}>{fmt(b.start_date)}{b.end_date !== b.start_date ? ` → ${fmt(b.end_date)}` : ''} · {b.guests} guests</div>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                  <span style={{ fontSize: 14, background: '#e8f4ef', color: '#1a4a3a', borderRadius: 20, padding: '2px 8px', fontWeight: 600 }}>Approved</span>
                  {onNavigate && (
                    <button
                      onClick={() => onNavigate('bookings')}
                      style={{ fontSize: 14, background: 'none', border: '1px solid var(--border)', color: 'var(--brand)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
                    >
                      {NAV_LABELS.bookings}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* ── ACTIVE PROJECTS ────────────────────────────────────────── */}
          <div className="panel">
            <SectionTitle icon="📋" title="Active Projects" count={periodProjects.length} />
            {periodProjects.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>No active projects started in this period</div>
            ) : (
              <>
                {periodProjects.slice(0, 3).map(p => {
                  const overdue = p.due_date && p.status !== 'completed' && new Date(p.due_date) < today;
                  return (
                    <div key={p.id} style={{ marginBottom: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>
                          {p.name}
                          {overdue && <span style={{ fontSize: 14, background: '#faeae7', color: 'var(--danger)', borderRadius: 4, padding: '1px 5px', marginLeft: 6, fontWeight: 700 }}>OVERDUE</span>}
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--brand)' }}>{p.progress || 0}%</span>
                          {onNavigate && (
                            <button
                              onClick={() => onNavigate('projects')}
                              style={{ fontSize: 14, background: 'none', border: '1px solid var(--border)', color: 'var(--brand)', borderRadius: 6, padding: '2px 8px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
                            >
                              {NAV_LABELS.projects}
                            </button>
                          )}
                        </div>
                      </div>
                      {p.lead && <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 4 }}>👤 {p.lead}{p.due_date && ` · Due ${fmt(p.due_date)}`}</div>}
                      <div style={{ height: 6, background: 'var(--cream2)', borderRadius: 3, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${p.progress || 0}%`, background: 'var(--brand-light)', borderRadius: 3 }} />
                      </div>
                    </div>
                  );
                })}
                <ViewAllLink shown={3} total={periodProjects.length} navTo="projects" onNavigate={onNavigate} />
              </>
            )}
          </div>
        </div>

        {/* ══════════════════════════ AI REPORTS (14yhc7kp7xg Step 3 — promoted out of the header buttons) ══════════════════════════ */}
        <div className="panel no-print">
          <SectionTitle icon="✨" title="AI Reports" />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              onClick={generateReport}
              disabled={aiLoading}
              style={{ background: aiLoading ? '#a0a0a0' : '#5a3e8a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: aiLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              {aiLoading ? '⏳ Generating…' : '✨ AI Governance Report'}
            </button>
            {isAdmin && (
            <button
              onClick={generateFinancialReport}
              disabled={finAiLoading}
              style={{ background: finAiLoading ? '#a0a0a0' : '#5a3e8a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: finAiLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              {finAiLoading ? '⏳ Generating…' : '✨ AI Financial Report'}
            </button>
            )}
            <button
              onClick={generateComplianceReport}
              disabled={compAiLoading}
              style={{ background: compAiLoading ? '#a0a0a0' : '#5a3e8a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: compAiLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              {compAiLoading ? '⏳ Generating…' : '✨ AI Compliance Report'}
            </button>
            <button
              onClick={generateTasksReport}
              disabled={tasksAiLoading}
              style={{ background: tasksAiLoading ? '#a0a0a0' : '#5a3e8a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: tasksAiLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              {tasksAiLoading ? '⏳ Generating…' : '✨ AI Actions & Tasks Report'}
            </button>
          </div>
        </div>
      </div>

      {/* ══════════════════════════ MARAE HEALTH (14yhc7kp7xg Step 3 — renamed from Trends & Score) ══════════════════════════ */}
      </>)}

      <GroupHeading title="Marae Health" open={healthOpen} onToggle={toggleHealth} />
      {healthOpen && (<>

      {/* ── TWO-COLUMN: PERFORMANCE HISTORY + MARAE HEALTH SCORE (14yhc7kp7xg — added on request; known caveat: Performance History grows one row per locked month, Health Score is fixed-size, so this pair will drift out of balance over time) ────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20 }}>

      {/* ── HEALTH SCORE ──────────────────────────────────────────────── */}
      <div className="panel" style={{ marginBottom: 20 }}>
        <SectionTitle icon="📊" title="Marae Health Score" />
        {hsInsufficient ? (
          <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>Not enough data yet across enough categories to calculate a score</div>
        ) : (
          <>
            {/* Real, standard SVG progress ring -- stroke-dasharray technique,
                no charting library. Circle circumference = 2*pi*r; the
                foreground stroke's dasharray is set to the full circumference
                and its dashoffset shortened by (1 - score/100) of that same
                length, so exactly score% of the ring's circumference is
                visibly drawn. Rotated -90deg so the fill starts at 12
                o'clock, matching the prototyped mockup. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 14 }}>
              {(() => {
                const R = 40, SW = 8;
                const SIZE = (R + SW) * 2;
                const C = 2 * Math.PI * R;
                const pct = Math.max(0, Math.min(100, hsFinalScore));
                const offset = C * (1 - pct / 100);
                return (
                  <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ flexShrink: 0 }}>
                    <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--border)" strokeWidth={SW} />
                    <circle
                      cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none"
                      stroke={hsLeftOut.length > 0 ? 'var(--amber, #b7791f)' : 'var(--brand)'} strokeWidth={SW} strokeLinecap="round"
                      strokeDasharray={C} strokeDashoffset={offset}
                      transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                    />
                    <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fontFamily="Playfair Display, serif" fontSize="24" fontWeight="700" fill="var(--brand)">
                      {hsFinalScore}
                    </text>
                  </svg>
                );
              })()}
              <div style={{ fontSize: 14, color: 'var(--text3)' }}>
                {hsLeftOut.length > 0 && (
                  <div data-testid="hs-partial" style={{ fontWeight: 600, color: 'var(--amber, #b7791f)', marginBottom: 2 }}>
                    Partial score: {hsLeftOut.length} thing{hsLeftOut.length !== 1 ? 's' : ''} not counted (see below)
                  </div>
                )}
                out of 100 · based on {hsCategories.map(c => c.name).join(' · ')}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {hsCategories.map(c => (
                <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, color: 'var(--text3)' }}>
                  <span>{HS_ICON[c.name]} {c.name} {LEVEL_EMOJI[HS_LEVEL[c.name]]}</span>
                  <span>{c.detail}</span>
                </div>
              ))}
            </div>
            {hsLeftOut.length > 0 && (
              <div data-testid="hs-left-out" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 6 }}>Not counted in this score</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {hsLeftOut.map(line => (
                    <div key={line} style={{ fontSize: 14, color: 'var(--text3)' }}>{line}</div>
                  ))}
                </div>
              </div>
            )}
            {hsStageRows.length > 0 && (
              <div data-testid="hs-stage-breakdown" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 6 }}>Compliance by stage</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {hsStageRows.map(r => (
                    <div key={r.n} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: 'var(--text3)' }}>
                      <span>{HS_STAGE_LABEL[r.n]}</span>
                      <span>
                        {r.compliant} of {r.total} up to date
                        {r.overdue > 0 && `, ${r.overdue} overdue`}
                        {r.notAssessed > 0 && `, ${r.notAssessed} not yet assessed`}
                      </span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6, fontStyle: 'italic' }}>
                  Based on the information entered by your marae. Not a legal assessment of compliance.
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── PERFORMANCE HISTORY — 14yhc7kp7xg: table limited to the last 3 locked
           months (Waj's shared mockup), not the full calendar year. d.kpiSnapshots
           itself stays unsliced -- kpiTrendPair (month-over-month trend arrows)
           still needs the full fetched array, only this panel's own display is
           capped. ────────────────────────────────────────────────────────── */}
      {(() => {
        const recentSnapshots = d.kpiSnapshots.slice(-3);
        return (
      <div className="panel" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
             onClick={() => setShowKpiHistory(v => !v)}>
          <SectionTitle icon="📈" title="Performance History" count={recentSnapshots.length} />
          <span style={{ fontSize: 14, color: 'var(--text3)' }}>{showKpiHistory ? '▲ Hide' : '▼ Show'}</span>
        </div>

        {/* Real, hand-rolled SVG line chart -- no charting library. Always
            visible (not gated behind showKpiHistory); the detailed table
            stays behind the click-to-expand toggle below. Single line: the
            overall Marae Health Score per month (module_kpi_snapshots.
            health_score), not the 4 individual category percentages --
            simplified per Waj's request. health_score is a new column
            (20260909000000_add_health_score_to_kpi_snapshots.sql) locked
            going forward only -- existing months have no real score and are
            not retroactively estimated (see that migration's header for
            why), so points only appear for months locked after it shipped. */}
        {recentSnapshots.length > 0 && (() => {
          const pts = recentSnapshots.map((s, i) => ({ i, v: s.health_score })).filter(p => p.v != null);
          if (pts.length === 0) {
            return (
              <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic', marginBottom: 14 }}>
                No Health Score history yet — starts locking from the next month-end
              </div>
            );
          }

          const W = 560, H = 140, PAD_L = 32, PAD_R = 10, PAD_T = 10, PAD_B = 20;
          const plotW = W - PAD_L - PAD_R;
          const plotH = H - PAD_T - PAD_B;
          const n = recentSnapshots.length;
          const xFor = i => n <= 1 ? PAD_L + plotW / 2 : PAD_L + (plotW * i) / (n - 1);
          const yFor = v => PAD_T + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH;
          const color = 'var(--brand)';

          return (
            <div style={{ marginBottom: 14 }}>
              <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
                {[0, 50, 100].map(v => (
                  <g key={v}>
                    <line x1={PAD_L} y1={yFor(v)} x2={W - PAD_R} y2={yFor(v)} stroke="var(--border)" strokeWidth="1" />
                    <text x={0} y={yFor(v) + 3} fontSize="10" fill="var(--text3)">{v}</text>
                  </g>
                ))}
                {recentSnapshots.map((s, i) => (
                  <text key={s.snapshot_month} x={xFor(i)} y={H - 4} fontSize="10" fill="var(--text3)" textAnchor="middle">
                    {new Date(s.snapshot_month + 'T12:00:00').toLocaleDateString('en-NZ', { month: 'short' })}
                  </text>
                ))}
                {pts.slice(1).map((p, idx) => (
                  <line
                    key={idx}
                    x1={xFor(pts[idx].i)} y1={yFor(pts[idx].v)}
                    x2={xFor(p.i)} y2={yFor(p.v)}
                    stroke={color} strokeWidth="2"
                  />
                ))}
                {pts.map(p => (
                  <g key={p.i}>
                    <circle cx={xFor(p.i)} cy={yFor(p.v)} r="3" fill={color} />
                    <text x={xFor(p.i)} y={yFor(p.v) - 8} fontSize="10" fill={color} textAnchor="middle" fontWeight="700">{p.v}</text>
                  </g>
                ))}
              </svg>
            </div>
          );
        })()}

        {recentSnapshots.length === 0 ? (
          <div style={{ fontSize: 14, color: 'var(--text3)', fontStyle: 'italic' }}>No locked months yet — history builds up once each month ends</div>
        ) : !showKpiHistory ? (
          <div style={{ fontSize: 14, color: 'var(--text3)' }}>Last {recentSnapshots.length} month{recentSnapshots.length !== 1 ? 's' : ''} locked — click to view</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--border)' }}>
                {['Month','Compliance','Risk','Assets','Goals','Total Assets','Total Liabilities','Net Assets'].map(h => (
                  <th key={h} style={{ textAlign: h === 'Month' ? 'left' : 'center', padding: '6px 8px', color: 'var(--text3)', fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...recentSnapshots].reverse().map(s => (
                <tr key={s.snapshot_month} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>
                    {new Date(s.snapshot_month + 'T12:00:00').toLocaleDateString('en-NZ', { month: 'short', year: 'numeric' })}
                  </td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>
                    {s.compliance_pct == null ? <span style={{ color: 'var(--text3)' }}>—</span> : `${s.compliance_pct}%`}
                  </td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>
                    {s.risk_pct == null ? <span style={{ color: 'var(--text3)' }}>—</span> : `${s.risk_pct}%`}
                  </td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>{s.assets_pct}%</td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>{s.goals_pct}%</td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>
                    {s.total_assets == null ? <span style={{ color: 'var(--text3)' }}>—</span> : fmtMoney(s.total_assets)}
                  </td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>
                    {s.total_liabilities == null ? <span style={{ color: 'var(--text3)' }}>—</span> : fmtMoney(s.total_liabilities)}
                  </td>
                  <td style={{ textAlign: 'center', padding: '8px' }}>
                    {s.net_assets == null ? (
                      <span style={{ color: 'var(--text3)' }}>—</span>
                    ) : (
                      <span style={{ fontWeight: 600, color: s.net_assets >= 0 ? 'var(--brand)' : 'var(--danger)' }}>
                        {s.net_assets >= 0 ? fmtMoney(s.net_assets) : '-' + fmtMoney(Math.abs(s.net_assets))}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
        );
      })()}

      </div>
      </>)}
    </div>
  );
}
