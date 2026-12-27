import React, { useState, useEffect, useRef } from 'react';
import { usePersistedOpen } from '../lib/usePersistedOpen';
import { openStorageFile } from '../lib/storageLinks';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import useProfiles from '../lib/useProfiles';
import StatusPill from './StatusPill';
import FormError from './FormError';
import { ensureTask, ensureUpcomingTask, closeLinkedTask, ensureSetupTask, cancelTasksForSource } from '../lib/taskSync';
import { getItemComplianceStatus, isNotApplicable } from '../lib/complianceStatus';
import { useSortPreference } from '../lib/useSortPreference';
import SortSelect from './SortSelect';
import ListRow, { LIST_ROW_RESPONSIVE_CSS } from './ListRow';
import ViewToggle from './ViewToggle';
import { recordCompletion } from '../lib/complianceCompletions';
import ComplianceHistoryModal from './ComplianceHistoryModal';
import SearchBox from './SearchBox';
import { matchesQuery } from '../lib/listSearch';
import MaintenanceHistoryBoard from './MaintenanceHistoryBoard';
import ItemSources from './ItemSources';
import AskCompliance from './AskCompliance';
import { indexSources, sourceTag, hasSources } from '../lib/itemSources';
import { needsApplicabilityAnswer, applicabilityQuestion, applicabilityHelp, applicabilityPlain, groupOpenQuestions, nextSteps, isEveryBuildingSafetyItem } from '../lib/complianceApplicability';
import KeyAudit from './KeyAudit';

// Quarterly key-equipment audit: a Key flag on items and an audit list. Switched on per app with REACT_APP_KEY_AUDIT=on.
const KEY_AUDIT = process.env.REACT_APP_KEY_AUDIT === 'on';

// Hide the Done / Mark done buttons: work is completed on the Task Board, or recorded from the item's history. REACT_APP_SCHEDULE_NO_DONE=on.
const SCHEDULE_NO_DONE = process.env.REACT_APP_SCHEDULE_NO_DONE === 'on';
// Marae that use the task cycle: the schedule only lists the recurring jobs and feeds the Task Board. REACT_APP_TASK_CYCLE=on.
const TASK_CYCLE_ON = process.env.REACT_APP_TASK_CYCLE === 'on';

// "More" menu on the Maintenance Schedule: the things most trustees open rarely (history, incidents, ask a question).
function MoreMenu({ entries }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    function onOutside(e) { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);
  const list = entries.filter(Boolean);
  if (list.length === 0) return null;
  return (
    <span ref={wrapRef} style={{ position: 'relative' }}>
      <button type="button" className="btn" data-testid="more-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ fontSize: 14 }}>
        More {open ? '▲' : '▼'}
      </button>
      {open && (
        <div style={{ position: 'absolute', top: 'calc(100% + 4px)', right: 0, zIndex: 960, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, boxShadow: '0 6px 24px rgba(0,0,0,0.16)', minWidth: 220, overflow: 'hidden', padding: '4px 0' }}>
          {list.map(e => <CMenuItem key={e.label} label={e.label} onClick={() => { e.onClick(); setOpen(false); }} />)}
        </div>
      )}
    </span>
  );
}

// Name of the recurring-items screen. Default 'Compliance'; set REACT_APP_COMPLIANCE_LABEL (e.g. 'Maintenance Schedule') per app.
const COMPLIANCE_LABEL = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';

// After ✓ Done, offer to add proof (photo, report, certificate) straight away. Switched on per app with REACT_APP_DONE_OFFER_PROOF=on.
const DONE_OFFER_PROOF = process.env.REACT_APP_DONE_OFFER_PROOF === 'on';

const SEVERITY_OPTIONS = ['minor', 'moderate', 'serious', 'critical'];

// Same local copy already used in AssetsManager.js/taskSync.js -- not
// exported/shared elsewhere in this codebase, so matching that existing
// precedent rather than introducing a new shared module for one map.
const RECURRING_MONTHS = { monthly: 1, quarterly: 3, biannual: 6, annual: 12, '2years': 24 };

// Compliance -> Risk suggestion prompt (86d44k66b). Scoped to
// emergency_preparedness only -- the one category this file already
// treats as elevated (see the dedicated red alert banner below) --
// deliberately not every overdue item, to avoid a second nudge on top of
// the OVERDUE task createOverdueTasks() already creates for every
// category. 7-day cooldown matches last_reminded_at's proven shape
// elsewhere in this codebase.
const RISK_PROMPT_CATEGORY = 'emergency_preparedness';
const RISK_PROMPT_COOLDOWN_DAYS = 7;

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

const CATEGORIES = {
  building:                { label: 'Building',                icon: '🏛️', color: '#1a4a8a', bg: '#e8eef8' },
  insurance:               { label: 'Insurance',               icon: '🛡️', color: '#6b42a8', bg: '#f0ecf8' },
  trustee:                 { label: 'Trustee',                 icon: '👥', color: '#1a4a3a', bg: '#e8f4ef' },
  health_safety:           { label: 'Health & Safety',         icon: '⛑️', color: '#a63020', bg: '#faeae7' },
  civil_defence:           { label: 'Civil Defence',           icon: '🚨', color: '#7a4f00', bg: '#fdf0dc' },
  emergency_preparedness:  { label: 'Emergency Preparedness',  icon: '🆘', color: '#8b0000', bg: '#fce8e8' },
  water:                   { label: 'Water',                   icon: '💧', color: '#0a6e8a', bg: '#e6f4f8' },
  other:                   { label: 'Other',                   icon: '📋', color: '#4a4438', bg: '#f5f0e8' },
};

const CLASSIFICATIONS = {
  task:     { label: 'Task',     icon: '📅', color: '#1a4a3a', bg: '#e8f4ef' },
  template: { label: 'Template', icon: '📄', color: '#1a4a8a', bg: '#e8eef8' },
  workflow: { label: 'Workflow', icon: '🔄', color: '#6b42a8', bg: '#f0ecf8' },
};

// 3 items removed 15 August 2026 (migration 20260815000000): they duplicated
// real obligations already tracked under civil_defence/health_safety with
// shorter names -- "Civil Defence Emergency Plan — reviewed and up to date",
// "Emergency contact list — trustees, key community members, Civil Defence
// coordinator", "First aid kit — stocked and in date". Their canonical
// versions now live under civil_defence/health_safety; keeping them here
// would silently recreate the same duplicate pairs on any fresh marae.
const EP_SEED_ITEMS = [
  { name: 'Generator — tested, fuelled, serviced',                                     renewal_months: 3,  notes: 'Test under load monthly. Fuel stabiliser if stored long-term. Log every test run.', legal_basis: 'Good practice', legal_basis_detail: 'Keeps power available in an outage. A generator that has never been run may not start when needed.' },
  { name: 'Water supply — 10,000L tank or alternative checked',                        renewal_months: 6,  notes: 'Inspect tank for leaks, contamination, and pump operation. Confirm potability. Also confirm the tank represents a real reserve above everyday use — see the Drought / Water Shortage hazard in Emergency Plan for the recommended minimum (3L/person/day, 3+ days).', legal_basis: 'Good practice', legal_basis_detail: 'Emergency water for people staying on the marae. If the marae supplies drinking water to others, Water Services Act 2021 rules also apply.' },
  { name: 'Emergency food and supply kit — stocked and checked',                       renewal_months: 6,  notes: 'Check expiry dates on food and medications. Minimum 72-hour supply for likely occupancy.', legal_basis: 'Good practice', legal_basis_detail: 'Supports the marae acting as a civil defence centre. Check use-by dates and quantities.' },
  { name: 'Community welfare register — vulnerable whānau who need checking on',       renewal_months: 12, notes: 'List of kaumātua, disabled whānau, and others who may need welfare checks. Keep private and current.', legal_basis: 'Good practice; Privacy Act 2020 applies', legal_basis_detail: 'Helps the marae look after whanau who need checking on in an emergency. Keep the list limited, get consent and store it securely.' },
  { name: 'Evacuation routes — identified and communicated to committee',              renewal_months: 12, notes: 'Post maps in the marae. Brief all trustees and key volunteers. Include accessibility routes.', legal_basis: 'Fire and Emergency Act 2017 and FENZ Regulations 2018 if a relevant building; otherwise good practice', legal_basis_detail: 'Everyone with responsibility should know the routes. For a relevant building the evacuation procedure is a legal requirement.' },
  { name: 'Emergency communications plan — contact community if power/internet down',  renewal_months: 12, notes: 'Document the plan: phone trees, community radio channel, meeting point. Test annually.', legal_basis: 'Good practice', legal_basis_detail: 'A way to reach whanau and the community when power or internet is down.' },
  { name: 'Marae structure — roof, walls, foundations checked for storm readiness',    renewal_months: 6,  notes: 'Visual inspection after major weather events. Engage qualified builder for structural assessment annually.', legal_basis: 'Good practice', legal_basis_detail: 'Finds storm and flood damage risks early. Building work itself must meet the Building Act 2004; confirm with your council.' },
];

// "Every year", "Every 6 months": plain words for how often an item comes round.
function renewalWords(months) {
  const n = Number(months);
  if (n >= 12 && n % 12 === 0) { const y = n / 12; return y === 1 ? 'Every year' : `Every ${y} years`; }
  return n === 1 ? 'Every month' : `Every ${n} months`;
}

// One-word reason label shown beside an item so a trustee can see at a glance
// whether it is a legal duty or good practice. Derived from legal_basis text;
// the full reason stays behind Details. Returns null when there is nothing to say.
function reasonKind(item) {
  const b = (item.legal_basis || '').trim();
  if (!b || /^Framework v0\.4/i.test(b)) return null;
  if (/^Good practice/i.test(b)) return 'Good practice';
  if (/\bif\b|otherwise/i.test(b)) return 'Legal duty if it applies';
  return 'Law or official guidance';
}

// Stages (Start here / Next / Later): lets a volunteer see the few items that
// matter most first. The tabs only appear once at least one item has a stage,
// so marae with no staged items see the tracker exactly as before.
const STAGES = {
  1: { label: 'Start here', hint: 'Life safety and trustee liability' },
  2: { label: 'Next',       hint: 'Legal duties of trustees and the building' },
  3: { label: 'Later',      hint: 'Good practice and improvement' },
};

const STATUS_CFG = {
  overdue:   { bg: '#faeae7', color: 'var(--danger)', border: '#f0b8b0', label: 'Overdue',   dot: '#d9534f' },
  due_soon:  { bg: '#fdf0dc', color: '#7a4f00',       border: '#e8c880', label: 'Due Soon',  dot: '#c8902a' },
  compliant: { bg: '#e8f4ef', color: '#1a4a3a',       border: '#a8d8c0', label: 'Compliant', dot: '#2e7d52' },
  not_set:   { bg: '#f5f0e8', color: '#6b6058',       border: '#d9d2c8', label: 'Not Set',   dot: '#9a9088' },
};

const SEVERITY_CFG = {
  minor:    { bg: '#f5f0e8', color: '#6b6058' },
  moderate: { bg: '#fdf0dc', color: '#7a4f00' },
  serious:  { bg: '#faeae7', color: '#a63020' },
  critical: { bg: '#faeae7', color: 'var(--danger)' },
};

const STATUS_ORDER = { overdue: 0, due_soon: 1, compliant: 2, not_set: 3 };

// Consistent Sort (14yhc7kpea4) Step 4, Part 2. Compliance has no
// priority/rating field, so it gets a reduced 3-option set (no "Priority").
const COMPLIANCE_SORT_OPTIONS = [
  { value: 'urgency', label: 'Urgency' },
  { value: 'due_date', label: 'Due Date' },
  { value: 'alpha', label: 'A–Z' },
];

function compareComplianceByMode(mode) {
  return (a, b) => {
    if (mode === 'alpha') return (a.name || '').localeCompare(b.name || '');
    if (mode === 'due_date') {
      if (a.due_date && b.due_date) return new Date(a.due_date) - new Date(b.due_date);
      if (a.due_date) return -1;
      if (b.due_date) return 1;
      return 0;
    }
    const sa = STATUS_ORDER[getItemComplianceStatus(a)];
    const sb = STATUS_ORDER[getItemComplianceStatus(b)];
    if (sa !== sb) return sa - sb;
    if (!a.due_date && !b.due_date) return 0;
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return new Date(a.due_date) - new Date(b.due_date);
  };
}

const REPEAT_CHOICES = ['1','3','6','12','24','60'];
const EMPTY_ITEM = {
  category: 'building', name: '', due_date: '', last_checked_date: '',
  renewal_months: 12, responsible_name: '', notes: '', legal_basis: '', legal_basis_detail: '', entity_id: '',
  linked_service_reminder_id: '', linked_document_id: '', linked_expense_id: '', stage: '', is_key: false,
};

const EMPTY_INCIDENT = {
  incident_date: new Date().toISOString().split('T')[0],
  title: '', description: '', location: '',
  severity: 'minor', people_involved: '',
  responsible_name: '', action_taken: '',
  follow_up_date: '', resolved: false,
};

// ─── HELPERS ─────────────────────────────────────────────────────────────────

function fmt(d) {
  if (!d) return '—';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysLabel(dueDate) {
  if (!dueDate) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.ceil((new Date(dueDate + 'T12:00:00') - today) / 86400000);
  if (days < 0)  return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `${days}d remaining`;
}

function nextDueDate(months) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().split('T')[0];
}

function daysSince(dateStr) {
  if (!dateStr) return Infinity;
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

// Same logic as TaskBoard.js's getInitials -- matching the Tasks list's
// owner-initials display exactly.
function getInitials(name) {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ─── COMPACT LIST VIEW (14yhc7kw7dt Phase C1) ──────────────────────────────
// Compact | Detailed toggle, Compact default. The compact row uses the
// shared ListRow shell: Mark Done as the marker, the computed status chip
// (StatusPill with no options/onStatusChange -- display-only, never a
// menu), title, category, due date, and a trimmed '···' menu carrying
// everything the detailed row's action buttons do except Mark Done
// (Edit / Start Workflow / View Document / Delete). Expanding a row (click
// anywhere on it) reveals the same classification, owner, evidence/cost
// badges, and notes the detailed row already shows -- nothing new, just
// relocated behind a tap. Filters, sort, the 30-day window
// (complianceStatus.js), closeLinkedTask, and what Mark Done does are all
// untouched -- only how a row is drawn changes.

function CMenuItem({ label, onClick, danger, href }) {
  const style = {
    display: 'flex', alignItems: 'center', width: '100%', padding: '8px 14px',
    background: 'transparent', border: 'none', cursor: 'pointer',
    fontSize: 13, fontWeight: 500, color: danger ? 'var(--danger)' : 'var(--text1)',
    textAlign: 'left', fontFamily: 'DM Sans, sans-serif', textDecoration: 'none',
  };
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" style={style} onClick={e => e.stopPropagation()}>
        {label}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      style={style}
      onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface2)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
    >
      {label}
    </button>
  );
}

function ComplianceRowMenu({ item, onEdit, onDelete, onStartWorkflow, onOpenDoc, onHistory }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function onOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const canStartWorkflow = !SCHEDULE_NO_DONE && item.classification === 'workflow' && item.workflow_template_id && onStartWorkflow;

  return (
    <span ref={wrapRef} style={{ position: 'relative', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); setOpen(o => !o); }}
        title="More actions"
        aria-label="More actions"
        style={{
          background: 'transparent', border: 'none', cursor: 'pointer',
          fontSize: 18, padding: '2px 8px', color: 'var(--text3)', lineHeight: 1,
        }}
      >
        ···
      </button>

      {open && (
        <div
          style={{
            position: 'absolute', top: 'calc(100% + 4px)', right: 0, zIndex: 960,
            background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10,
            boxShadow: '0 6px 24px rgba(0,0,0,0.16)', minWidth: 190, overflow: 'hidden', padding: '4px 0',
          }}
        >
          <CMenuItem label="Edit" onClick={() => { onEdit(item); setOpen(false); }} />
          {onHistory && <CMenuItem label="🕘 History and proof" onClick={() => { onHistory(item); setOpen(false); }} />}
          {canStartWorkflow && (
            <CMenuItem
              label="⚙️ Start Workflow →"
              onClick={() => {
                onStartWorkflow({
                  templateId: item.workflow_template_id,
                  workflowName: item.name,
                  sourceName: item.name,
                  triggerType: 'renewal_reminder',
                });
                setOpen(false);
              }}
            />
          )}
          {item.document_url && <CMenuItem label="📎 View Document" onClick={() => { onOpenDoc(item.document_url); setOpen(false); }} />}
          <CMenuItem label="Delete" danger onClick={() => { onDelete(item.id); setOpen(false); }} />
        </div>
      )}
    </span>
  );
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export default function ComplianceTracker({ onStartWorkflow, onCreateRisk, initialSection, initialSearch, questionsOnly, onNavigate }) {
  const profiles = useProfiles();
  const trustees = profiles.filter(p => p.role === 'trustee');

  const [items, setItems]       = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [entities, setEntities] = useState([]);
  const [fireWardens, setFireWardens] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [section, setSection]   = useState(initialSection || 'items');
  const [setupOpen, setSetupOpen]   = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  // Maintenance Schedule screen (task-cycle marae): who looks after it, how many rows show, the Ask box, open tasks.
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [showAllDated, setShowAllDated] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [openTaskIds, setOpenTaskIds] = useState(new Set());
  const [catFilter, setCatFilter] = useState('all');
  // null = not chosen yet: opens on Start here when any item is staged, else All
  const [stageFilter, setStageFilter] = useState(null);
  const [entityFilter, setEntityFilter] = useState('all');
  const [sortMode, setSortMode] = useSortPreference('compliance', 'urgency');
  // Compact | Detailed toggle (14yhc7kw7dt), remembered per browser like
  // the sort preference above. Compact is the default.
  const [itemsViewMode, setItemsViewMode] = useSortPreference('compliance_view', 'compact');
  const [expandedCompactIds, setExpandedCompactIds] = useState(new Set());
  const [expandedWhy, setExpandedWhy] = useState(null);
  const [sourcesByKey, setSourcesByKey] = useState({});
  const [showNeverAssessed, setShowNeverAssessed] = useState(false);
  const [itemSearch, setItemSearch] = useState(initialSearch || '');
  // "Not applicable, with a reason": an item the marae records as not applying to it. Kept, never deleted.
  const [showNotApplicable, setShowNotApplicable] = useState(false);
  const [naTarget, setNaTarget] = useState(null);
  const [qaNoFor, setQaNoFor] = useState(null);   // question text being answered 'no' (asks for a reason)
  const [qaReason, setQaReason] = useState('');
  const [qaSaving, setQaSaving] = useState(false);
  const [naReason, setNaReason] = useState('');
  const [naSaving, setNaSaving] = useState(false);
  const [naError, setNaError] = useState('');
  const [linkedComplianceItemIds, setLinkedComplianceItemIds] = useState(new Set());
  const [serviceReminders, setServiceReminders] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [expenses, setExpenses] = useState([]);

  // Completion history (when each item was actually done, with proof)
  const [doneConfirm, setDoneConfirm] = useState(null); // { itemName, tasksClosed }
  const [historyItem, setHistoryItem] = useState(null);
  // false once we find this marae's database has no history table yet (update not applied):
  // then the History features hide themselves instead of showing errors.
  const [historyAvailable, setHistoryAvailable] = useState(true);
  // If the history table is missing on this marae, never leave the page blank.
  useEffect(() => { if (section === 'history' && !historyAvailable) setSection('items'); }, [section, historyAvailable]);
  const [historyVersion, setHistoryVersion] = useState(0); // bumps when a history row is added/removed
  const [me, setMe] = useState(null); // { id, full_name, trustee_role }
  const [maraeName, setMaraeName] = useState('');

  // Item modal
  const [showItemModal, setShowItemModal] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const [editItem, setEditItem]   = useState(null);
  const [itemForm, setItemForm]   = useState(EMPTY_ITEM);
  const [itemFile, setItemFile]   = useState(null);
  const [itemSaving, setItemSaving] = useState(false);
  const [itemError, setItemError] = useState('');
  const itemFileRef = useRef();

  // Incident modal
  const [showIncidentArchive, setShowIncidentArchive] = useState(false);
  const [showIncidentModal, setShowIncidentModal] = useState(false);
  const [editIncident, setEditIncident] = useState(null);
  const [incidentForm, setIncidentForm] = useState(EMPTY_INCIDENT);
  const [incidentFile, setIncidentFile]   = useState(null);
  const [incidentSaving, setIncidentSaving] = useState(false);
  const [incidentError, setIncidentError]   = useState('');
  const incidentFileRef = useRef();

  useEffect(() => {
    fetchAll().then(async items => {
      await deduplicateItems(items);
      await seedEmergencyPreparedness(items);
      await createOverdueTasks(items);
      await createUpcomingTasks(items);
      await loadOpenTaskIds();
    });
    fetchFireWardens();
    loadMeAndMarae();
    if (TASK_CYCLE_ON) loadAiOn();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Which jobs have a task waiting on the Tasks page (the "On Tasks" label). Best-effort: no label if it cannot be read.
  async function loadOpenTaskIds() {
    if (!TASK_CYCLE_ON) return;
    try {
      const { data } = await supabase.from('tasks').select('description').like('description', '%[source_type:compliance]%').in('status', ['open', 'in-progress']);
      const ids = new Set();
      (Array.isArray(data) ? data : []).forEach(t => { const m = ((t && t.description) || '').match(/\[source_id:([^\]]+)\]/); if (m) ids.add(m[1]); });
      setOpenTaskIds(ids);
    } catch (e) {
      console.warn('[ComplianceTracker] could not read open tasks:', e?.message);
    }
  }

  // "Ask a question" only shows in More when the administrator has turned AI features on.
  async function loadAiOn() {
    try {
      const { data } = await supabase.from('marae_settings').select('ai_drafting_enabled').maybeSingle();
      setAiOn(!!(data && data.ai_drafting_enabled));
    } catch (e) {
      setAiOn(false);
    }
  }

  // Who is using this screen (for the history record) and the marae's name (for the evidence page).
  // Best-effort: the screen works without either.
  async function loadMeAndMarae() {
    try {
      const { error: probeErr } = await supabase.from('compliance_completions').select('id').limit(1);
      if (probeErr) setHistoryAvailable(false);
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id) {
        const { data: prof } = await supabase.from('profiles').select('id, full_name, trustee_role').eq('id', user.id).maybeSingle();
        if (prof) setMe(prof);
      }
      if (typeof supabase.rpc === 'function') {
        const { data: disp } = await supabase.rpc('get_marae_display');
        const row = Array.isArray(disp) ? disp[0] : disp;
        if (row?.marae_name) setMaraeName(row.marae_name);
      }
    } catch (e) {
      console.warn('[ComplianceTracker] could not load user/marae name:', e?.message);
    }
  }

  async function fetchFireWardens() {
    const [pRes, cRes] = await Promise.all([
      supabase.from('profiles').select('full_name').eq('is_fire_warden', true),
      supabase.from('contacts').select('full_name').eq('is_fire_warden', true),
    ]);
    setFireWardens([...(pRes.data || []), ...(cRes.data || [])].map(p => p.full_name));
  }

  async function deduplicateItems(currentItems) {
    const seen = {};
    const toDelete = [];
    for (const item of currentItems) {
      const key = `${item.category}||${item.name}`;
      if (seen[key]) {
        toDelete.push(item.id);
      } else {
        seen[key] = true;
      }
    }
    if (toDelete.length === 0) return;
    await supabase.from('compliance_items').delete().in('id', toDelete);
    setItems(prev => prev.filter(i => !toDelete.includes(i.id)));
  }

  async function fetchAll() {
    setLoading(true);
    const [itemsRes, incRes, entRes, riskLinksRes, remindersRes, docsRes, expRes, srcRes] = await Promise.all([
      supabase.from('compliance_items').select('*').order('due_date', { ascending: true, nullsFirst: false }),
      supabase.from('incidents').select('*').order('incident_date', { ascending: false }),
      supabase.from('entities').select('id, name').order('name'),
      supabase.from('risk_register').select('compliance_item_id').not('compliance_item_id', 'is', null),
      supabase.from('service_reminders').select('id, type, due_date, assets(name)').order('type'),
      supabase.from('documents').select('id, title, category').is('deleted_at', null).order('title'),
      supabase.from('finance_expenses').select('id, description, amount, date').order('date', { ascending: false }),
      supabase.from('legal_sources').select('key, name, provisions_read, version_and_date_read, status, url, notes, checked_on'),
    ]);
    const allItems = itemsRes.data || [];
    setSourcesByKey(indexSources(srcRes && !srcRes.error ? srcRes.data : []));
    setItems(allItems);
    setIncidents(incRes.data || []);
    setEntities(entRes.data || []);
    setLinkedComplianceItemIds(new Set((riskLinksRes.data || []).map(r => r.compliance_item_id)));
    setServiceReminders(remindersRes.data || []);
    setDocuments(docsRes.data || []);
    setExpenses(expRes.data || []);
    setLoading(false);
    return allItems;
  }

  async function seedEmergencyPreparedness(currentItems) {
    const hasEP = currentItems.some(i => i.category === 'emergency_preparedness');
    if (hasEP) return;
    const rows = EP_SEED_ITEMS.map(item => ({
      category: 'emergency_preparedness',
      name: item.name,
      renewal_months: item.renewal_months,
      notes: item.notes,
      legal_basis: item.legal_basis,
      legal_basis_detail: item.legal_basis_detail,
    }));
    const { error } = await supabase.from('compliance_items').insert(rows);
    if (!error) {
      const { data } = await supabase.from('compliance_items').select('*').order('due_date', { ascending: true, nullsFirst: false });
      if (data) setItems(data);
    }
  }

  // Record that an item does not apply to this marae. Needs a reason; says who and when. Only offered for items
  // with no check record yet, so no history is ever hidden.
  async function handleMarkNotApplicable() {
    const reason = naReason.trim();
    if (!naTarget) return;
    if (reason.length < 5) { setNaError('Please give a reason, in a few words, so the next trustee understands.'); return; }
    setNaSaving(true); setNaError('');
    const updates = {
      not_applicable_reason: reason,
      not_applicable_by: me?.full_name || null,
      not_applicable_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('compliance_items').update(updates).eq('id', naTarget.id);
    setNaSaving(false);
    if (error) { setNaError('Could not save. Please try again.'); return; }
    setItems(prev => prev.map(i => i.id === naTarget.id ? { ...i, ...updates } : i));
    logAudit({ entityId: naTarget.entity_id, action: 'update', resourceType: 'compliance_item', resourceId: naTarget.id, resourceName: naTarget.name, metadata: { not_applicable: true, reason } });
    await cancelTasksForSource([naTarget.id]);
    setNaTarget(null); setNaReason('');
  }

  // The trustee answers "yes, this applies to us". Says who and when through the audit log. "No" is the
  // existing "This does not apply to us" path, which needs a reason.
  async function handleAppliesYes(item) {
    const updates = { applies: 'yes', updated_at: new Date().toISOString() };
    const { error } = await supabase.from('compliance_items').update(updates).eq('id', item.id);
    if (error) return;
    setItems(prev => prev.map(i => i.id === item.id ? { ...i, ...updates } : i));
    logAudit({ entityId: item.entity_id, action: 'update', resourceType: 'compliance_item', resourceId: item.id, resourceName: item.name, metadata: { applies: 'yes', question: applicabilityQuestion(item) } });
    await ensureSetupTask(item);
  }

  // One answer for every item that depends on the same question.
  async function handleGroupYes(group) {
    setQaSaving(true);
    const updates = { applies: 'yes', updated_at: new Date().toISOString() };
    const ids = group.items.map(i => i.id);
    const { error } = await supabase.from('compliance_items').update(updates).in('id', ids);
    setQaSaving(false);
    if (error) return;
    setItems(prev => prev.map(i => ids.includes(i.id) ? { ...i, ...updates } : i));
    group.items.forEach(item => logAudit({ entityId: item.entity_id, action: 'update', resourceType: 'compliance_item', resourceId: item.id, resourceName: item.name, metadata: { applies: 'yes', question: group.question, answered_for: 'all items with this question' } }));
    for (const item of group.items) await ensureSetupTask(item);
  }

  async function handleGroupNo(group) {
    const reason = qaReason.trim();
    if (reason.length < 5) return;
    setQaSaving(true);
    const updates = {
      not_applicable_reason: reason,
      not_applicable_by: me?.full_name || null,
      not_applicable_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const ids = group.items.map(i => i.id);
    const { error } = await supabase.from('compliance_items').update(updates).in('id', ids);
    setQaSaving(false);
    if (error) return;
    setItems(prev => prev.map(i => ids.includes(i.id) ? { ...i, ...updates } : i));
    group.items.forEach(item => logAudit({ entityId: item.entity_id, action: 'update', resourceType: 'compliance_item', resourceId: item.id, resourceName: item.name, metadata: { not_applicable: true, reason, question: group.question, answered_for: 'all items with this question' } }));
    await cancelTasksForSource(ids);
    setQaNoFor(null); setQaReason('');
  }

  // Put an item back: it does apply after all.
  async function handleUndoNotApplicable(item) {
    const updates = { not_applicable_reason: null, not_applicable_by: null, not_applicable_at: null, updated_at: new Date().toISOString() };
    const { error } = await supabase.from('compliance_items').update(updates).eq('id', item.id);
    if (error) return;
    setItems(prev => prev.map(i => i.id === item.id ? { ...i, ...updates } : i));
    logAudit({ entityId: item.entity_id, action: 'update', resourceType: 'compliance_item', resourceId: item.id, resourceName: item.name, metadata: { not_applicable: false } });
  }

  // Mark a compliance item as done/serviced today.
  // Sets last_checked_date = today; if renewal_months is set, auto-advances due_date.
  async function handleMarkDone(item) {
    const todayStr = new Date().toISOString().split('T')[0];
    const updates = { last_checked_date: todayStr, updated_at: new Date().toISOString() };
    if (item.renewal_months) {
      updates.due_date = nextDueDate(item.renewal_months);
    }
    const { error } = await supabase.from('compliance_items').update(updates).eq('id', item.id);
    if (!error) {
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, ...updates } : i));
      await recordItemCompletion(item, todayStr);
      const tasksClosed = await closeLinkedTask(item.id);
      if (tasksClosed > 0 || DONE_OFFER_PROOF) {
        setDoneConfirm({ itemName: item.name, tasksClosed, item: DONE_OFFER_PROOF && historyAvailable ? item : null });
        setTimeout(() => setDoneConfirm(null), DONE_OFFER_PROOF ? 30000 : 8000);
      }
      if (item.linked_service_reminder_id) {
        await syncLinkedServiceReminder(item.linked_service_reminder_id);
      }
    }
  }

  // Keep a history row each time an item is done, so the marae can later show WHEN it was
  // done and by whom. Best-effort on purpose: "Done" must keep working even if the history
  // table is not there yet (e.g. a marae that has not received the update) or the save fails.
  async function recordItemCompletion(item, doneOn) {
    const ok = await recordCompletion({
      itemId: item.id, entityId: item.entity_id || null, doneOn,
      doneBy: me?.full_name || null, doneByUser: me?.id || null,
    });
    if (ok) setHistoryVersion(v => v + 1);
  }

  // Assets -> Maintenance -> Compliance link (86d44k695). Advances the
  // linked reminder using ITS OWN recurring cadence, not this item's
  // renewal_months -- the two are independently configured, and cross-
  // applying one to the other would silently drift them further apart
  // rather than keep them in sync. Mirrors AssetsManager.js's own
  // handleMarkServiced() exactly, including deleting a one-time
  // (recurring: 'none') reminder outright once serviced.
  async function syncLinkedServiceReminder(reminderId) {
    const { data: reminder } = await supabase
      .from('service_reminders').select('id, due_date, recurring').eq('id', reminderId).maybeSingle();
    if (!reminder) return;
    if (reminder.recurring === 'none') {
      await supabase.from('service_reminders').delete().eq('id', reminder.id);
      return;
    }
    const months = RECURRING_MONTHS[reminder.recurring] || 12;
    const next = new Date(reminder.due_date + 'T12:00:00');
    next.setMonth(next.getMonth() + months);
    await supabase.from('service_reminders').update({ due_date: next.toISOString().split('T')[0] }).eq('id', reminder.id);
  }

  async function handleDismissRiskPrompt(item) {
    const updates = { risk_prompt_dismissed_at: new Date().toISOString() };
    const { error } = await supabase.from('compliance_items').update(updates).eq('id', item.id);
    if (!error) {
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, ...updates } : i));
    }
  }

  async function createOverdueTasks(currentItems) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = new Date().toISOString().split('T')[0];
    const overdueItems = currentItems.filter(
      i => i.due_date && !i.not_applicable_at && new Date(i.due_date + 'T12:00:00') < today
    );
    for (const i of overdueItems) {
      await ensureTask({
        title: `OVERDUE: ${i.name}`,
        description: `Compliance item overdue. Category: ${CATEGORIES[i.category]?.label || i.category}. Arrange renewal immediately. [source_id:${i.id}]`,
        assigned_to: i.responsible_name || null,
        due_date: todayStr,
        priority: 'High',
      });
    }
  }

  async function createUpcomingTasks(currentItems) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const in30 = new Date(today); in30.setDate(in30.getDate() + 30);
    const upcomingItems = currentItems.filter(i =>
      i.due_date &&
      !i.not_applicable_at &&
      new Date(i.due_date + 'T12:00:00') >= today &&
      new Date(i.due_date + 'T12:00:00') <= in30
    );
    for (const i of upcomingItems) {
      await ensureUpcomingTask({
        sourceId: i.id,
        sourceType: 'compliance',
        name: i.name,
        description: `Compliance item due soon. Category: ${CATEGORIES[i.category]?.label || i.category}. Review and prepare for renewal.`,
        assigned_to: i.responsible_name || null,
        due_date: i.due_date,
        windowDays: 30,
      });
    }
  }

  // ── DOCUMENT UPLOAD ────────────────────────────────────────────────────────

  async function uploadDoc(file, prefix) {
    const path = `${prefix}/${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
    const { error } = await supabase.storage.from('compliance-docs').upload(path, file);
    if (error) {
      console.warn('[ComplianceTracker] storage upload failed:', error.message);
      return { url: null, name: file.name };
    }
    return { url: path, name: file.name };
  }

  async function openSignedUrl(bucket, fileRef) {
    const r = await openStorageFile(supabase, bucket, fileRef);
    if (!r.ok) alert(r.message);
  }

  // ── ITEM CRUD ──────────────────────────────────────────────────────────────

  function openAddItem() {
    setEditItem(null); setItemForm(EMPTY_ITEM);
    setItemFile(null); setItemError(''); setShowItemModal(true);
  }

  function openEditItem(item) {
    setEditItem(item);
    setItemForm({
      category: item.category || 'building',
      name: item.name || '',
      due_date: item.due_date || '',
      last_checked_date: item.last_checked_date || '',
      renewal_months: item.renewal_months ?? 12,
      responsible_name: item.responsible_name || '',
      notes: item.notes || '',
      legal_basis: item.legal_basis || '',
      legal_basis_detail: item.legal_basis_detail || '',
      entity_id: item.entity_id || '',
      linked_service_reminder_id: item.linked_service_reminder_id || '',
      linked_document_id: item.linked_document_id || '',
      linked_expense_id: item.linked_expense_id || '',
      stage: item.stage || '',
      is_key: !!item.is_key,
    });
    setItemFile(null); setItemError(''); setShowItemModal(true);
  }

  async function handleSaveItem() {
    if (!itemForm.name.trim()) { setItemError('Name is required.'); return; }
    setItemSaving(true); setItemError('');

    let document_url = editItem?.document_url ?? null;
    let document_name = editItem?.document_name ?? null;
    if (itemFile) {
      const { url, name } = await uploadDoc(itemFile, 'items');
      if (url) { document_url = url; document_name = name; }
    }

    const payload = {
      category: itemForm.category,
      name: itemForm.name.trim(),
      due_date: itemForm.due_date || null,
      last_checked_date: itemForm.last_checked_date || null,
      renewal_months: itemForm.renewal_months ? Number(itemForm.renewal_months) : null,
      responsible_name: itemForm.responsible_name || null,
      notes: itemForm.notes.trim() || null,
      legal_basis: itemForm.legal_basis.trim() || null,
      legal_basis_detail: itemForm.legal_basis_detail.trim() || null,
      entity_id: itemForm.entity_id || null,
      linked_service_reminder_id: itemForm.linked_service_reminder_id || null,
      linked_document_id: itemForm.linked_document_id || null,
      linked_expense_id: itemForm.linked_expense_id || null,
      // Only send stage when it is set or being cleared, so saving an item never
      // depends on the stage column existing in a project that hasn't had it added.
      ...((itemForm.stage || editItem?.stage) ? { stage: itemForm.stage ? Number(itemForm.stage) : null } : {}),
      ...(KEY_AUDIT ? { is_key: !!itemForm.is_key } : {}),
      document_url, document_name,
      updated_at: new Date().toISOString(),
    };

    let savedItemId = editItem?.id;
    if (editItem) {
      const { error } = await supabase.from('compliance_items').update(payload).eq('id', editItem.id);
      if (error) { setItemError(error.message); setItemSaving(false); return; }
    } else {
      const { data: created, error } = await supabase.from('compliance_items').insert(payload).select('id').maybeSingle();
      if (error) { setItemError(error.message); setItemSaving(false); return; }
      savedItemId = created?.id;
    }
    // One rule: a Last checked date typed into the form is also a history record, so the
    // history and the item never disagree. Best-effort, and never a future date.
    const todayIso = new Date().toISOString().split('T')[0];
    if (savedItemId && payload.last_checked_date && payload.last_checked_date <= todayIso
        && payload.last_checked_date !== editItem?.last_checked_date) {
      await recordCompletion({
        itemId: savedItemId, entityId: payload.entity_id || null, doneOn: payload.last_checked_date,
        doneBy: me?.full_name || null, doneByUser: me?.id || null, source: 'manual_backfill',
      });
      setHistoryVersion(v => v + 1);
    }
    logAudit({
      entityId: payload.entity_id,
      action: itemFile ? 'upload' : (editItem ? 'update' : 'create'),
      resourceType: 'compliance_doc',
      resourceId: editItem?.id,
      resourceName: payload.name,
      metadata: { status: payload.status, document_name: payload.document_name },
    });
    await fetchAll();
    setShowItemModal(false);
    setItemSaving(false);
  }

  async function deleteItem(id) {
    if (!window.confirm('Delete this compliance item?')) return;
    const item = items.find(i => i.id === id);
    await supabase.from('compliance_items').delete().eq('id', id);
    logAudit({
      entityId: item?.entity_id,
      action: 'delete',
      resourceType: 'compliance_doc',
      resourceId: id,
      resourceName: item?.name,
    });
    setItems(prev => prev.filter(i => i.id !== id));
  }

  // ── INCIDENT CRUD ──────────────────────────────────────────────────────────

  function openAddIncident() {
    setEditIncident(null); setIncidentForm(EMPTY_INCIDENT);
    setIncidentFile(null); setIncidentError(''); setShowIncidentModal(true);
  }

  function openEditIncident(inc) {
    setEditIncident(inc);
    setIncidentForm({
      incident_date: inc.incident_date || '',
      title: inc.title || '',
      description: inc.description || '',
      location: inc.location || '',
      severity: inc.severity || 'minor',
      people_involved: inc.people_involved || '',
      responsible_name: inc.responsible_name || '',
      action_taken: inc.action_taken || '',
      follow_up_date: inc.follow_up_date || '',
      resolved: inc.resolved || false,
    });
    setIncidentFile(null); setIncidentError(''); setShowIncidentModal(true);
  }

  async function handleSaveIncident() {
    if (!incidentForm.title.trim()) { setIncidentError('Title is required.'); return; }
    if (!incidentForm.incident_date) { setIncidentError('Date is required.'); return; }
    setIncidentSaving(true); setIncidentError('');

    let document_url = editIncident?.document_url ?? null;
    let document_name = editIncident?.document_name ?? null;
    if (incidentFile) {
      const { url, name } = await uploadDoc(incidentFile, 'incidents');
      if (url) { document_url = url; document_name = name; }
    }

    const payload = {
      incident_date: incidentForm.incident_date,
      title: incidentForm.title.trim(),
      description: incidentForm.description.trim() || null,
      location: incidentForm.location.trim() || null,
      severity: incidentForm.severity,
      people_involved: incidentForm.people_involved.trim() || null,
      responsible_name: incidentForm.responsible_name || null,
      action_taken: incidentForm.action_taken.trim() || null,
      follow_up_date: incidentForm.follow_up_date || null,
      resolved: incidentForm.resolved,
      document_url, document_name,
    };

    if (editIncident) {
      const { error } = await supabase.from('incidents').update(payload).eq('id', editIncident.id);
      if (error) { setIncidentError(error.message); setIncidentSaving(false); return; }
    } else {
      const { error } = await supabase.from('incidents').insert(payload);
      if (error) { setIncidentError(error.message); setIncidentSaving(false); return; }
    }
    logAudit({
      entityId: incidentForm.entity_id,
      action: incidentFile ? 'upload' : (editIncident ? 'update' : 'create'),
      resourceType: 'incident',
      resourceId: editIncident?.id,
      resourceName: payload.title,
      metadata: { severity: payload.severity, incident_date: payload.incident_date },
    });
    await fetchAll();
    setShowIncidentModal(false);
    setIncidentSaving(false);
  }

  async function deleteIncident(id) {
    if (!window.confirm('Delete this incident record?')) return;
    const inc = incidents.find(i => i.id === id);
    await supabase.from('incidents').delete().eq('id', id);
    logAudit({
      entityId: inc?.entity_id,
      action: 'delete',
      resourceType: 'incident',
      resourceId: id,
      resourceName: inc?.title,
      metadata: { severity: inc?.severity },
    });
    setIncidents(prev => prev.filter(i => i.id !== id));
  }

  async function toggleResolved(inc) {
    await supabase.from('incidents').update({ resolved: !inc.resolved }).eq('id', inc.id);
    setIncidents(prev => prev.map(i => i.id === inc.id ? { ...i, resolved: !i.resolved } : i));
  }

  async function handleSeverityChange(id, severity) {
    await supabase.from('incidents').update({ severity }).eq('id', id);
    setIncidents(prev => prev.map(i => i.id === id ? { ...i, severity } : i));
  }

  // ── COMPUTED ───────────────────────────────────────────────────────────────

  // Items recorded as not applicable stay out of every count and list below (they have their own section).
  const naItems = items.filter(isNotApplicable);
  const activeItems = items.filter(i => !isNotApplicable(i));

  const counts = { overdue: 0, due_soon: 0, compliant: 0, not_set: 0 };
  activeItems.forEach(item => counts[getItemComplianceStatus(item)]++);

  const hasStages = activeItems.some(i => i.stage);
  // A marae with a mix of staged and unstaged items (older items have no stage) opens on All, so no item is hidden
  // behind a stage tab it does not belong to. Only a fully staged list opens on 'Start here'.
  const someUnstaged = activeItems.some(i => !i.stage);
  const activeStage = stageFilter ?? (hasStages && !someUnstaged ? 1 : 'all');
  const stageCount = n => activeItems.filter(i => i.stage === n).length;

  // Typing in the search box looks across every area and stage, so a check is never hidden behind a tab or filter.
  const searchingItems = itemSearch.trim().length > 0;
  const filteredItems = (catFilter === 'all' || searchingItems ? activeItems : activeItems.filter(i => i.category === catFilter))
    .filter(i => TASK_CYCLE_ON || !hasStages || activeStage === 'all' || searchingItems || i.stage === activeStage)
    .filter(i => ownerFilter === 'all' || i.responsible_name === ownerFilter)
    .filter(i => entityFilter === 'all' || i.entity_id === entityFilter || i.entity_id === null)
    .filter(i => matchesQuery([i.name, i.notes, i.responsible_name], itemSearch))
    .slice()
    .sort(compareComplianceByMode(TASK_CYCLE_ON ? 'due_date' : sortMode));

  // Urgency-first (86d420evd): never-assessed items collapse into a single,
  // honest count by default rather than rendering as full rows -- same
  // "collapse, don't hide" pattern already proven by the Resolved Incident
  // Archive below. Ordering itself (overdue -> due_soon -> compliant ->
  // not_set) was already correct via STATUS_ORDER, nothing changed there.
  const visibleItems = filteredItems.filter(i => getItemComplianceStatus(i) !== 'not_set');
  const neverAssessedItems = filteredItems.filter(i => getItemComplianceStatus(i) === 'not_set');

  // The questions box is folded away by default (it is a lot to read); the trustee's choice is remembered on this device.
  const [qOpen, toggleQ] = usePersistedOpen('marae_questions', false);
  const [ownerError, setOwnerError] = useState(null);
  const [repeatOther, setRepeatOther] = useState(false);
  const [restOpen, toggleRest] = usePersistedOpen('schedule_rest', false);
  // The marae's one-time applicability questions. Shown on Our Marae (questionsOnly); the schedule just links to them.
  function renderQuestionPanel() {
            const groups = groupOpenQuestions(items);
            if (groups.length === 0) return null;
            return (
              <div data-testid="question-panel" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '14px 16px', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>Questions for your marae ({groups.length})</div>
                  <button type="button" data-testid="questions-toggle" aria-expanded={qOpen} aria-label={qOpen ? 'Hide questions' : 'Show questions'} onClick={toggleQ}
                    style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', fontSize: 14 }}>{qOpen ? '▲ Hide' : '▼ Show'}</button>
                </div>
                {qOpen && <div style={{ fontSize: 13, color: 'var(--text2)', margin: '2px 0 10px' }}>One answer covers every item that depends on it. If you do not know yet, leave it. The report will say it is not yet answered.</div>}
                {qOpen && groups.map(g => (
                  <div key={g.question} data-testid="question-group" style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{g.plainQuestion || g.question}</div>
                    {g.why && <div style={{ fontSize: 13, margin: '2px 0' }}><strong>Why we ask:</strong> {g.why}</div>}
                    <div style={{ fontSize: 12, color: 'var(--text2)', margin: '2px 0 4px' }}>Covers {g.items.length} item{g.items.length !== 1 ? 's' : ''}: {g.items.slice(0, 3).map(i => i.name).join('; ')}{g.items.length > 3 ? '; and more' : ''}</div>
                    {g.help && <div style={{ fontSize: 12, lineHeight: 1.5, marginBottom: 6 }}><strong>How to find out:</strong> {g.help}</div>}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button type="button" className="btn btn-primary" data-testid="group-yes" disabled={qaSaving} onClick={() => handleGroupYes(g)}>{g.yesLabel}</button>
                      <button type="button" className="btn" data-testid="group-no" disabled={qaSaving} onClick={() => { setQaNoFor(g.question); setQaReason(g.noReason || ''); }}>{g.noLabel}</button>
                    </div>
                    {qaNoFor === g.question && (
                      <div style={{ marginTop: 8 }}>
                        <input
                          data-testid="group-no-reason"
                          value={qaReason}
                          onChange={e => setQaReason(e.target.value)}
                          placeholder="Reason, in a few words (for the next trustee)"
                          style={{ width: '100%', maxWidth: 420, padding: '6px 8px', fontSize: 13 }}
                        />{' '}
                        <button type="button" className="btn btn-primary" data-testid="group-no-save" disabled={qaSaving || qaReason.trim().length < 5} onClick={() => handleGroupNo(g)}>Save</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
  }

  if (loading) return questionsOnly ? null : <div className="loading">Loading compliance data...</div>;
  if (questionsOnly) return renderQuestionPanel();

  function renderItemRow(item) {
    const status = getItemComplianceStatus(item);
    const scfg = STATUS_CFG[status];
    const cat = CATEGORIES[item.category] || CATEGORIES.other;
    const cls = CLASSIFICATIONS[item.classification] || CLASSIFICATIONS.task;
    const dl = daysLabel(item.due_date);
    const entityName = item.entity_id ? entities.find(e => e.id === item.entity_id)?.name : null;
    const linkedReminder = item.linked_service_reminder_id
      ? serviceReminders.find(r => r.id === item.linked_service_reminder_id)
      : null;
    const linkedDocument = item.linked_document_id
      ? documents.find(d => d.id === item.linked_document_id)
      : null;
    const linkedExpense = item.linked_expense_id
      ? expenses.find(e => e.id === item.linked_expense_id)
      : null;
    return (
      <div
        key={item.id}
        className="panel"
        style={{ padding: '14px 16px', borderLeft: `4px solid ${scfg.dot}` }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          {/* Left: status + name */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
              <StatusPill status={status} />
              <span style={{ fontSize: 14, fontWeight: 600, background: cat.bg, color: cat.color, borderRadius: 20, padding: '3px 10px' }}>
                {cat.icon} {cat.label}
              </span>
              <span style={{ fontSize: 14, fontWeight: 600, background: cls.bg, color: cls.color, borderRadius: 20, padding: '3px 10px' }}>
                {cls.icon} {cls.label}
              </span>
              {(item.notes || item.legal_basis || hasSources(item)) && (
                <button
                  onClick={() => setExpandedWhy(id => id === item.id ? null : item.id)}
                  style={{ fontSize: 14, color: 'var(--text3)', background: 'none', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', cursor: 'pointer', fontWeight: 600 }}
                >
                  ⓘ Details {expandedWhy === item.id ? '▲' : '▼'}
                </button>
              )}
              {sourceTag(item, sourcesByKey) && (
                <span data-testid="item-source-tag" style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                  {sourceTag(item, sourcesByKey)}
                </span>
              )}
              {entityName && <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>{entityName}</span>}
              {linkedReminder && (
                <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                  🔧 Asset: {linkedReminder.assets?.name || 'linked asset'} — {linkedReminder.type}
                </span>
              )}
              {linkedDocument && (
                <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                  📄 Evidence: {linkedDocument.title}
                </span>
              )}
              {linkedExpense && (
                <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                  💰 Cost: {linkedExpense.description} — ${parseFloat(linkedExpense.amount || 0).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
              {dl && (
                <span style={{ fontSize: 14, color: scfg.color, fontWeight: status !== 'compliant' && status !== 'not_set' ? 700 : 400 }}>
                  {dl}
                </span>
              )}
            </div>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', marginBottom: 3 }}>{item.name}</div>
            {reasonKind(item) && <div data-testid="reason-kind" style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 3 }}>{reasonKind(item)}</div>}
            {item.name === 'Fire warden arrangements — trained and refreshed' && (
              <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 3 }}>
                🔥 {fireWardens.length > 0 ? `Fire Warden${fireWardens.length > 1 ? 's' : ''}: ${fireWardens.join(', ')}` : 'No Fire Warden set yet — add one in Contacts'}
              </div>
            )}
            <div style={{ fontSize: 14, color: 'var(--text3)' }}>
              {item.due_date && <span>Next due: <strong style={{ color: status === 'overdue' ? 'var(--danger)' : 'var(--text2)' }}>{fmt(item.due_date)}</strong></span>}
              {item.due_date && item.renewal_months && <span style={{ margin: '0 6px' }}>·</span>}
              {item.renewal_months && <span>{renewalWords(item.renewal_months)}</span>}
              {(item.due_date || item.renewal_months) && item.responsible_name && <span style={{ margin: '0 6px' }}>·</span>}
              {item.responsible_name && <span>👤 {item.responsible_name}</span>}
              {item.last_checked_date && (
                <span style={{ marginLeft: 6 }}>
                  · Last checked: <strong style={{ color: 'var(--text2)' }}>{fmt(item.last_checked_date)}</strong>
                </span>
              )}
            </div>
            {status === 'overdue' &&
              item.category === RISK_PROMPT_CATEGORY &&
              !linkedComplianceItemIds.has(item.id) &&
              daysSince(item.risk_prompt_dismissed_at) >= RISK_PROMPT_COOLDOWN_DAYS &&
              onCreateRisk && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, padding: '6px 10px', background: '#fce8e8', border: '1px solid #f5b8b8', borderRadius: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, color: '#8b0000' }}>⚠️ This is overdue and hasn't been logged as a risk.</span>
                <button
                  onClick={() => onCreateRisk({
                    riskDescription: item.name,
                    entityId: item.entity_id,
                    complianceItemId: item.id,
                    complianceItemName: item.name,
                  })}
                  style={{ fontSize: 14, fontWeight: 700, color: '#fff', background: '#8b0000', border: 'none', borderRadius: 6, padding: '3px 10px', cursor: 'pointer' }}
                >
                  Create Risk
                </button>
                <button
                  onClick={() => handleDismissRiskPrompt(item)}
                  style={{ fontSize: 14, color: '#a63020', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '3px 10px', cursor: 'pointer' }}
                >
                  Not now
                </button>
              </div>
            )}
            {expandedWhy === item.id && (item.notes || item.legal_basis || hasSources(item)) && (
              <div style={{ fontSize: 14, color: 'var(--text2)', marginTop: 6, padding: '8px 10px', background: 'var(--surface2)', borderRadius: 6 }}>
                {item.notes && <div style={{ fontStyle: 'italic', color: 'var(--text3)' }}>{item.notes}</div>}
                {item.legal_basis && (
                  <div style={{ marginTop: item.notes ? 6 : 0 }}>
                    <strong>{item.legal_basis}</strong>
                    {item.legal_basis_detail && <div style={{ marginTop: 3 }}>{item.legal_basis_detail}</div>}
                  </div>
                )}
                <ItemSources item={item} sourcesByKey={sourcesByKey} />
              </div>
            )}
          </div>
          {/* Right: doc + actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {item.classification === 'template' && !item.document_url && (
              <span
                title="Document mapping not built yet"
                style={{ fontSize: 14, color: 'var(--text3)', opacity: 0.6, border: '1px dashed var(--border)', borderRadius: 6, padding: '4px 10px' }}
              >
                📄 Template
              </span>
            )}
            {!SCHEDULE_NO_DONE && item.classification === 'workflow' && item.workflow_template_id && onStartWorkflow && (
              <button
                onClick={() => onStartWorkflow({
                  templateId: item.workflow_template_id,
                  workflowName: item.name,
                  sourceName: item.name,
                  triggerType: 'renewal_reminder',
                })}
                style={{ fontSize: 14, background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontWeight: 600, cursor: 'pointer' }}
              >
                ⚙️ Start Workflow →
              </button>
            )}
            {item.document_url && (
              <button onClick={() => openSignedUrl('compliance-docs', item.document_url)}
                style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, padding: 0 }}
                title={item.document_name || 'View document'}
              >
                📎 Doc
              </button>
            )}
            {!SCHEDULE_NO_DONE && (
            <button
              onClick={() => handleMarkDone(item)}
              title={item.renewal_months
                ? `Mark done today — next due date set to ${nextDueDate(item.renewal_months)}`
                : 'Mark as checked today'}
              style={{
                fontSize: 14, fontWeight: 700,
                color: '#1a4a3a', background: '#e8f4ef',
                border: '1px solid #a8d8c0', borderRadius: 6,
                padding: '4px 10px', cursor: 'pointer',
              }}
            >
              ✓ Done
            </button>
            )}
            {historyAvailable && (
              <button
                onClick={() => setHistoryItem(item)}
                style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600 }}
              >
                History
              </button>
            )}
            <button
              onClick={() => openEditItem(item)}
              style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600 }}
            >
              Edit
            </button>
            <button
              onClick={() => deleteItem(item.id)}
              style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}
            >Delete</button>
          </div>
        </div>
      </div>
    );
  }

  function toggleCompactExpand(id) {
    setExpandedCompactIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // Pick who is responsible straight from the list row (same box as the Healthy Marae report).
  async function handleSetOwner(item, name) {
    if (!name) return;
    const { error } = await supabase.from('compliance_items')
      .update({ responsible_name: name, updated_at: new Date().toISOString() }).eq('id', item.id);
    if (error) { setOwnerError(item.id); return; }
    setOwnerError(null);
    setItems(prev => prev.map(i => i.id === item.id ? { ...i, responsible_name: name } : i));
    logAudit({ entityId: item.entity_id, action: 'update', resourceType: 'compliance_item', resourceId: item.id, resourceName: item.name, metadata: { responsible_name: name } });
  }

  function renderCompactItemRow(item) {
    const status = getItemComplianceStatus(item);
    const cat = CATEGORIES[item.category] || CATEGORIES.other;
    const cls = CLASSIFICATIONS[item.classification] || CLASSIFICATIONS.task;
    const isExpanded = expandedCompactIds.has(item.id);
    const linkedDocument = item.linked_document_id ? documents.find(d => d.id === item.linked_document_id) : null;
    const linkedExpense = item.linked_expense_id ? expenses.find(e => e.id === item.linked_expense_id) : null;

    return (
      <div key={item.id} className="panel" style={{ padding: 0, overflow: 'visible' }}>
        <ListRow
          onClick={() => toggleCompactExpand(item.id)}
          marker={SCHEDULE_NO_DONE ? (
            <span aria-hidden="true" data-testid="row-chevron" style={{ fontSize: 14, color: 'var(--text2)', width: 14, flexShrink: 0 }}>{isExpanded ? '▾' : '▸'}</span>
          ) : (
            <button
              onClick={e => { e.stopPropagation(); handleMarkDone(item); }}
              title={item.renewal_months
                ? `Mark done today — next due date set to ${nextDueDate(item.renewal_months)}`
                : 'Mark as checked today'}
              aria-label="Mark this item as checked"
              style={{
                fontSize: 13, fontWeight: 700, color: '#1a4a3a', background: '#e8f4ef',
                border: '1px solid #a8d8c0', borderRadius: 6, padding: '4px 9px', cursor: 'pointer', flexShrink: 0,
              }}
            >
              Mark done
            </button>
          )}
          chip={<span style={{ flexShrink: 0 }}><StatusPill status={status} /></span>}
          title={<span title={item.name}>{item.name}</span>}
          titleStyle={isExpanded ? { whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', overflowWrap: 'anywhere' } : undefined}
          meta={[
            reasonKind(item) ? (
              <span key="reason" data-testid="reason-kind" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{reasonKind(item)}</span>
            ) : null,
            sourceTag(item, sourcesByKey) ? (
              <span key="source" data-testid="item-source-tag" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{sourceTag(item, sourcesByKey)}</span>
            ) : null,
            item.responsible_name ? (
              <span key="owner" title={item.responsible_name} style={{
                width: 24, height: 24, borderRadius: '50%', background: 'var(--surface2)',
                color: 'var(--text2)', fontSize: 11, fontWeight: 700,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                {getInitials(item.responsible_name)}
              </span>
            ) : (
              <span key="owner" onClick={e => e.stopPropagation()} style={{ flexShrink: 0 }}>
                <select aria-label={`Choose an owner for ${item.name}`} defaultValue="" onChange={e => handleSetOwner(item, e.target.value)}
                  style={{ fontSize: 13, padding: '4px 6px', borderRadius: 8, border: '1px solid var(--text3)', background: 'var(--surface)', color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif', maxWidth: 140 }}>
                  <option value="">Choose an owner</option>
                  {Array.from(new Set(trustees.map(t => t.full_name).filter(Boolean))).map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                {ownerError === item.id && <span style={{ fontSize: 12, color: 'var(--danger)', marginLeft: 6 }}>Could not save</span>}
              </span>
            ),
            item.due_date ? (
              <span key="due" style={{
                fontSize: 13, whiteSpace: 'nowrap',
                color: status === 'overdue' ? 'var(--danger)' : 'var(--text2)',
                fontWeight: status === 'overdue' ? 700 : 400,
              }}>
                {fmt(item.due_date)}
              </span>
            ) : (
              <span key="due" data-testid="no-date" style={{ fontSize: 13, whiteSpace: 'nowrap', color: 'var(--text2)' }}>No date</span>
            ),
          ]}
          menu={<ComplianceRowMenu item={item} onEdit={openEditItem} onDelete={deleteItem} onStartWorkflow={onStartWorkflow} onOpenDoc={url => openSignedUrl('compliance-docs', url)} onHistory={historyAvailable ? setHistoryItem : undefined} />}
        />
        {isExpanded && (
          <div style={{ padding: '10px 14px 14px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div data-testid="date-and-repeat" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 14, color: 'var(--text2)' }}>
              <span>{item.due_date ? `Next due: ${fmt(item.due_date)}` : 'No due date yet'}</span>
              <span>·</span>
              <span>{item.renewal_months ? renewalWords(item.renewal_months) : 'Does not repeat'}</span>
              <button type="button" className="btn" data-testid="set-date-repeat" style={{ minHeight: 40 }}
                onClick={e => { e.stopPropagation(); openEditItem(item); }}>
                {item.due_date && item.renewal_months ? 'Change date or repeat' : 'Set date and repeat'}
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, fontWeight: 600, background: cat.bg, color: cat.color, borderRadius: 20, padding: '3px 10px' }}>
                {cat.icon} {cat.label}
              </span>
              <span style={{ fontSize: 14, fontWeight: 600, background: cls.bg, color: cls.color, borderRadius: 20, padding: '3px 10px' }}>
                {cls.icon} {cls.label}
              </span>
              {item.responsible_name && (
                <span style={{ fontSize: 14, color: 'var(--text2)' }}>👤 {item.responsible_name}</span>
              )}
              {linkedDocument && (
                <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                  📄 Evidence: {linkedDocument.title}
                </span>
              )}
              {linkedExpense && (
                <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                  💰 Cost: {linkedExpense.description} — ${parseFloat(linkedExpense.amount || 0).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
            </div>
            <div style={{ fontSize: 14, color: 'var(--text2)' }}>
                {item.notes && <div style={{ fontStyle: 'italic', color: 'var(--text3)' }}>{item.notes}</div>}
                {item.legal_basis && (
                  <div style={{ marginTop: item.notes ? 6 : 0 }}>
                    <strong>{item.legal_basis}</strong>
                    {item.legal_basis_detail && <div style={{ marginTop: 3 }}>{item.legal_basis_detail}</div>}
                  </div>
                )}
                <ItemSources item={item} sourcesByKey={sourcesByKey} />
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── MAINTENANCE SCHEDULE SCREEN (task-cycle marae) ─────────────────────────
  // One list of every job, next due first. The page shows dates and how often each job repeats;
  // doing a job happens on the Tasks page, so "overdue" is said there and here a job only carries an "On Tasks" label.
  const SCHEDULE_PAGE = 10;
  const SCHEDULE_PILL = { fontSize: 13, fontWeight: 600, borderRadius: 20, padding: '2px 10px', whiteSpace: 'nowrap' };

  function goToTasks() { window.dispatchEvent(new CustomEvent('marae:navigate', { detail: { tab: 'tasks' } })); }

  function renderScheduleRow(item) {
    const isExpanded = expandedCompactIds.has(item.id);
    const onTasks = openTaskIds.has(item.id);
    const cat = CATEGORIES[item.category] || CATEGORIES.other;
    const linkedDocument = item.linked_document_id ? documents.find(d => d.id === item.linked_document_id) : null;
    const linkedExpense = item.linked_expense_id ? expenses.find(e => e.id === item.linked_expense_id) : null;
    const ownerNames = Array.from(new Set(trustees.map(t => t.full_name).filter(Boolean)));
    if (item.responsible_name && !ownerNames.includes(item.responsible_name)) ownerNames.push(item.responsible_name);
    const canStartWorkflow = !SCHEDULE_NO_DONE && item.classification === 'workflow' && item.workflow_template_id && onStartWorkflow;
    const linkBtn = { background: 'none', border: 'none', padding: '8px 4px', cursor: 'pointer', fontSize: 14, color: 'var(--text2)', textDecoration: 'underline', fontFamily: 'DM Sans, sans-serif' };

    return (
      <div key={item.id} className="panel" style={{ padding: 0, overflow: 'visible' }}>
        <ListRow
          onClick={() => toggleCompactExpand(item.id)}
          marker={<span aria-hidden="true" data-testid="row-chevron" style={{ fontSize: 14, color: 'var(--text2)', width: 14, flexShrink: 0 }}>{isExpanded ? '▾' : '▸'}</span>}
          chip={onTasks ? <span data-testid="on-tasks" style={{ ...SCHEDULE_PILL, background: '#e8f4ef', color: '#1a4a3a' }}>On Tasks</span> : null}
          title={<span title={item.name}>{item.name}</span>}
          titleStyle={isExpanded ? { whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', overflowWrap: 'anywhere' } : undefined}
          meta={[
            reasonKind(item) ? <span key="reason" data-testid="reason-kind" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{reasonKind(item)}</span> : null,
            <span key="owner" data-testid="row-owner" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{item.responsible_name ? '👤 ' + item.responsible_name : 'No owner yet'}</span>,
            item.due_date
              ? <span key="due" style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', color: 'var(--text1)' }}>{fmt(item.due_date)}</span>
              : <span key="due" data-testid="no-date" style={{ fontSize: 13, whiteSpace: 'nowrap', color: 'var(--text2)' }}>No date yet</span>,
            item.renewal_months ? <span key="repeat" data-testid="row-repeat" style={{ fontSize: 13, whiteSpace: 'nowrap', color: 'var(--text2)' }}>{renewalWords(item.renewal_months)}</span> : null,
          ]}
        />
        {isExpanded && (
          <div style={{ padding: '12px 14px 16px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>
                Who looks after it
                <select data-testid="schedule-owner" aria-label={'Who looks after ' + item.name} value={item.responsible_name || ''}
                  onChange={e => handleSetOwner(item, e.target.value)}
                  style={{ fontSize: 14, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text1)', fontFamily: 'DM Sans, sans-serif', minHeight: 40, minWidth: 200 }}>
                  <option value="">Choose someone</option>
                  {ownerNames.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                {ownerError === item.id && <span style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 400 }}>Could not save</span>}
              </label>
              <div data-testid="date-and-repeat" style={{ fontSize: 14, color: 'var(--text2)' }}>
                <div>{item.due_date ? 'Next due: ' + fmt(item.due_date) : 'No date yet'}</div>
                <div>{item.renewal_months ? renewalWords(item.renewal_months) : 'Does not repeat'}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {onTasks && <button type="button" className="btn btn-primary" data-testid="see-on-tasks" style={{ minHeight: 40 }} onClick={goToTasks}>See it on Tasks</button>}
              <button type="button" className="btn" data-testid="set-date-repeat" style={{ minHeight: 40 }} onClick={() => openEditItem(item)}>
                {item.due_date && item.renewal_months ? 'Change date or repeat' : 'Set date and repeat'}
              </button>
              {!SCHEDULE_NO_DONE && <button type="button" className="btn" data-testid="schedule-mark-done" style={{ minHeight: 40 }} onClick={() => handleMarkDone(item)}>Mark done</button>}
              {historyAvailable && <button type="button" className="btn" data-testid="schedule-history" style={{ minHeight: 40 }} onClick={() => setHistoryItem(item)}>History and proof</button>}
              {canStartWorkflow && (
                <button type="button" className="btn" style={{ minHeight: 40 }}
                  onClick={() => onStartWorkflow({ templateId: item.workflow_template_id, workflowName: item.name, sourceName: item.name, triggerType: 'renewal_reminder' })}>
                  ⚙️ Start Workflow →
                </button>
              )}
              {item.document_url && <button type="button" className="btn" style={{ minHeight: 40 }} onClick={() => openSignedUrl('compliance-docs', item.document_url)}>📎 View document</button>}
              <button type="button" data-testid="does-not-apply" style={linkBtn} onClick={() => { setNaTarget(item); setNaReason(''); setNaError(''); }}>Does not apply to us</button>
              <button type="button" data-testid="schedule-delete" style={{ ...linkBtn, color: 'var(--danger)' }} onClick={() => deleteItem(item.id)}>Delete this job</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ ...SCHEDULE_PILL, background: cat.bg, color: cat.color }}>{cat.icon} {cat.label}</span>
              {linkedDocument && <span style={{ ...SCHEDULE_PILL, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)' }}>📄 Evidence: {linkedDocument.title}</span>}
              {linkedExpense && (
                <span style={{ ...SCHEDULE_PILL, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                  💰 Cost: {linkedExpense.description} — ${parseFloat(linkedExpense.amount || 0).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
              {sourceTag(item, sourcesByKey) && <span data-testid="item-source-tag" style={{ fontSize: 13, color: 'var(--text2)' }}>{sourceTag(item, sourcesByKey)}</span>}
            </div>
            {(item.notes || item.legal_basis || hasSources(item)) && (
              <div style={{ fontSize: 14, color: 'var(--text2)' }}>
                {item.notes && <div style={{ fontStyle: 'italic', color: 'var(--text3)' }}>{item.notes}</div>}
                {item.legal_basis && (
                  <div style={{ marginTop: item.notes ? 6 : 0 }}>
                    <strong>{item.legal_basis}</strong>
                    {item.legal_basis_detail && <div style={{ marginTop: 3 }}>{item.legal_basis_detail}</div>}
                  </div>
                )}
                <ItemSources item={item} sourcesByKey={sourcesByKey} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderScheduleScreen() {
    const isDated = i => getItemComplianceStatus(i) !== 'not_set';
    const nOpenQ = groupOpenQuestions(items).length;
    const dated = visibleItems;
    const noDate = neverAssessedItems;
    const shownDated = (showAllDated || searchingItems) ? dated : dated.slice(0, SCHEDULE_PAGE);
    const noDateShown = showNeverAssessed || searchingItems;
    const tiles = [
      { key: 'ontasks', n: activeItems.filter(i => isDated(i) && openTaskIds.has(i.id)).length, label: 'On Tasks', hint: 'Do these on the Tasks page', accent: true },
      { key: 'later', n: activeItems.filter(i => isDated(i) && !openTaskIds.has(i.id)).length, label: 'Later', hint: 'No task waiting yet' },
      { key: 'nodate', n: activeItems.filter(i => !isDated(i)).length, label: 'No date yet', hint: 'Add when last done' },
    ];
    const ownerOptions = Array.from(new Set(activeItems.map(i => i.responsible_name).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const groupHeading = { display: 'flex', alignItems: 'baseline', gap: 10, margin: '4px 0 8px' };
    return (
      <>
        <div data-testid="schedule-oneline" style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 14 }}>
          Your regular jobs and when each is due. They stay on this list all year. Do each job on the Tasks page.
        </div>
        {askOpen && aiOn && <AskCompliance items={items} sourcesByKey={sourcesByKey} onClose={() => setAskOpen(false)} />}
        {nOpenQ > 0 && (
          <div style={{ marginBottom: 12 }}>
            <button type="button" className="btn" data-testid="questions-link" onClick={() => onNavigate && onNavigate('our_marae')} style={{ fontSize: 14 }}>
              ❓ {nOpenQ} question{nOpenQ !== 1 ? 's' : ''} about your marae to answer on Our Marae →
            </button>
          </div>
        )}
        <div data-testid="schedule-tiles" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
          {tiles.map(t => (
            <div key={t.key} data-testid={'tile-' + t.key} style={{ padding: '12px 14px', borderRadius: 12, border: '2px solid ' + (t.accent ? '#1a4a3a' : 'var(--border)'), background: t.accent ? '#e8f4ef' : 'var(--surface)' }}>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, color: t.accent ? '#1a4a3a' : 'var(--text1)' }}>{t.n}</div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{t.label}</div>
              <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t.hint}</div>
            </div>
          ))}
        </div>

        <SearchBox value={itemSearch} onChange={setItemSearch} placeholder="🔍 Search jobs or people"
          label="Search jobs" shown={filteredItems.length} total={activeItems.length} />

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <select aria-label="Filter by owner" className="form-input" value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)}
            style={{ width: 'auto', fontSize: 14, padding: '6px 12px', borderRadius: 20 }}>
            <option value="all">Everyone</option>
            {ownerOptions.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <select aria-label="Filter by area" className="form-input" value={catFilter} onChange={e => setCatFilter(e.target.value)}
            style={{ width: 'auto', fontSize: 14, padding: '6px 12px', borderRadius: 20 }}>
            <option value="all">All kinds of job</option>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
          </select>
          {entities.length > 1 && (
            <select aria-label="Filter by entity" className="form-input" value={entityFilter} onChange={e => setEntityFilter(e.target.value)}
              style={{ width: 'auto', fontSize: 14, padding: '6px 12px', borderRadius: 20 }}>
              <option value="all">All Entities</option>
              {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
            </select>
          )}
        </div>

        <style>{LIST_ROW_RESPONSIVE_CSS}</style>

        {filteredItems.length === 0 && searchingItems ? (
          <div className="empty-state">
            <div className="emoji">🔍</div>
            <div>No job matches “{itemSearch.trim()}”.</div>
            <button type="button" className="btn-primary" style={{ marginTop: 12 }}
              onClick={() => { setEditItem(null); setItemForm({ ...EMPTY_ITEM, name: itemSearch.trim() }); setItemFile(null); setItemError(''); setShowItemModal(true); }}>
              + Add “{itemSearch.trim()}” as a new job
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="empty-state"><div className="emoji">✅</div><div>No jobs match these choices</div></div>
        ) : (
          <>
            {dated.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={groupHeading}>
                  <div data-testid="dated-heading" style={{ fontSize: 16, fontWeight: 700 }}>Next due first</div>
                  <span style={{ fontSize: 14, color: 'var(--text2)' }}>{dated.length} job{dated.length !== 1 ? 's' : ''}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {shownDated.map(renderScheduleRow)}
                  {!searchingItems && dated.length > SCHEDULE_PAGE && (
                    <button type="button" className="btn" data-testid="show-all-dated" onClick={() => setShowAllDated(v => !v)} style={{ fontSize: 14 }}>
                      {showAllDated ? 'Show fewer' : 'Show all ' + dated.length}
                    </button>
                  )}
                </div>
              </div>
            )}
            {noDate.length > 0 && (
              <div data-testid="no-date-group" style={{ marginBottom: 16 }}>
                <div style={groupHeading}>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>No date yet</div>
                  <span style={{ fontSize: 14, color: 'var(--text2)' }}>{noDate.length} job{noDate.length !== 1 ? 's' : ''}</span>
                </div>
                <div data-testid="no-date-explainer" style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 8 }}>
                  These jobs have no date, so the app cannot say when they are due. Open one and add when it was last done.
                </div>
                {!searchingItems && (
                  <button type="button" className="btn" data-testid="no-date-toggle" aria-expanded={noDateShown} onClick={() => setShowNeverAssessed(v => !v)} style={{ fontSize: 14, marginBottom: 8 }}>
                    {noDateShown ? 'Hide these jobs' : 'Show ' + noDate.length}
                  </button>
                )}
                {noDateShown && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {noDate.map(item => (
                      <div key={item.id}>
                        {renderScheduleRow(item)}
                        {needsApplicabilityAnswer(item) && (
                          <div data-testid="applicability-question" style={{ fontSize: 13, color: 'var(--text2)', padding: '4px 2px' }}>
                            {applicabilityQuestion(item)}{' '}
                            <button type="button" data-testid="mark-applies" onClick={() => handleAppliesYes(item)}
                              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--brand)', textDecoration: 'underline', fontFamily: 'DM Sans, sans-serif' }}>
                              Yes, this applies to us
                            </button>
                            {applicabilityPlain(item) && applicabilityPlain(item).why && (
                              <div data-testid="applicability-why" style={{ marginTop: 4, fontSize: 12, lineHeight: 1.5 }}><strong>Why we ask:</strong> {applicabilityPlain(item).why}</div>
                            )}
                            {applicabilityHelp(item) && (
                              <div data-testid="applicability-help" style={{ marginTop: 4, fontSize: 12, lineHeight: 1.5 }}><strong>How to find out:</strong> {applicabilityHelp(item)}</div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        <div data-testid="schedule-footer" style={{ fontSize: 13, color: 'var(--text2)', marginTop: 8 }}>
          A job does not apply to you? Open it and choose "Does not apply to us". A job is missing? Use "+ Add job".
        </div>
      </>
    );
  }

  // ── INCIDENT ARCHIVE SPLIT ─────────────────────────────────────────────────
  const INCIDENT_ARCHIVE_THRESHOLD = 50;
  const resolvedIncidents  = incidents.filter(i => i.resolved);
  const activeIncidents    = incidents.filter(i => !i.resolved);
  const recentResolved     = resolvedIncidents.slice(0, INCIDENT_ARCHIVE_THRESHOLD);
  const archivedIncidents  = resolvedIncidents.slice(INCIDENT_ARCHIVE_THRESHOLD);
  const visibleIncidents   = [...activeIncidents, ...recentResolved];

  // ── RENDER ────────────────────────────────────────────────────────────────

  return (
    <div>

      {KEY_AUDIT && showAudit && (
        <KeyAudit
          items={items}
          me={me}
          onClose={() => setShowAudit(false)}
          onRecorded={async () => {
            const auditItem = items.find(i => i.is_audit);
            if (auditItem) await handleMarkDone(auditItem);
          }}
        />
      )}

      {/* ── DONE CONFIRMATION BANNER ─────────────────────────────────────── */}
      {doneConfirm && (
        <div style={{
          background: '#e8f4ef', border: '1px solid #a8d8c0', borderLeft: '4px solid #1a7a4a',
          borderRadius: 8, padding: '10px 16px', marginBottom: 12,
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <span style={{ fontSize: 16 }}>✅</span>
          <div style={{ flex: 1, fontSize: 14, color: '#1a4a3a' }}>
            {DONE_OFFER_PROOF && <><strong>Done recorded</strong>{doneConfirm.itemName ? ` for ${doneConfirm.itemName}` : ''}. </>}
            {doneConfirm.tasksClosed > 0 && (<>
              <strong>{doneConfirm.tasksClosed} linked task{doneConfirm.tasksClosed !== 1 ? 's' : ''} auto-closed</strong>
              {' '}on the Task Board.
            </>)}
          </div>
          {doneConfirm.item && (
            <button
              onClick={() => { const it = doneConfirm.item; setDoneConfirm(null); setHistoryItem(it); }}
              style={{
                fontSize: 13, fontWeight: 700, color: '#fff', background: '#1a7a4a',
                border: '1px solid #1a7a4a', borderRadius: 6, padding: '3px 10px', cursor: 'pointer', whiteSpace: 'nowrap',
              }}
            >
              Add proof (photo, report, certificate)
            </button>
          )}
          {doneConfirm.tasksClosed > 0 && <button
            onClick={() => {
              setDoneConfirm(null);
              window.dispatchEvent(new CustomEvent('marae:navigate', { detail: { tab: 'tasks' } }));
            }}
            style={{
              fontSize: 13, fontWeight: 700, color: '#1a7a4a',
              background: 'none', border: '1px solid #1a7a4a',
              borderRadius: 6, padding: '3px 10px', cursor: 'pointer', whiteSpace: 'nowrap',
            }}
          >
            View in Tasks →
          </button>}
          <button
            onClick={() => setDoneConfirm(null)}
            style={{ fontSize: 16, color: '#1a4a3a', background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', lineHeight: 1 }}
            title="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      {/* ── SECTION TOGGLE ───────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {section === 'items' ? (
            <div style={{ fontSize: 18, fontWeight: 700 }}>📋 {COMPLIANCE_LABEL === 'Compliance' ? 'Compliance Items' : COMPLIANCE_LABEL}
            </div>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => setSection('items')} style={{ fontSize: 14 }}>← Compliance Items</button>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{section === 'history' ? '🛠 Maintenance History' : '⚠️ Incident Register'}</div>
            </>
          )}
          {!(TASK_CYCLE_ON && section === 'items') && historyAvailable && section !== 'history' && (
            <button type="button" className="btn" onClick={() => setSection('history')} style={{ fontSize: 14 }}>🛠 Maintenance History</button>
          )}
          {!(TASK_CYCLE_ON && section === 'items') && section !== 'incidents' && (
            <button type="button" className="btn" onClick={() => setSection('incidents')} style={{ fontSize: 14 }}>⚠️ Incident Register</button>
          )}
        </div>
        {section === 'items' && TASK_CYCLE_ON && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <MoreMenu entries={[
              aiOn ? { label: '💬 Ask a question', onClick: () => setAskOpen(true) } : null,
              historyAvailable ? { label: '🛠 Maintenance History', onClick: () => setSection('history') } : null,
              { label: '⚠️ Incident Register', onClick: () => setSection('incidents') },
              KEY_AUDIT ? { label: '✔ Key items audit', onClick: () => setShowAudit(true) } : null,
            ]} />
            <button className="btn-primary" onClick={openAddItem} style={{ fontSize: 14 }}>
              + Add job
            </button>
          </div>
        )}
        {section === 'items' && !TASK_CYCLE_ON && (
          <div style={{ display: 'flex', gap: 8 }}>
            {KEY_AUDIT && <button className="btn" onClick={() => setShowAudit(true)} style={{ fontSize: 14 }}>✔ Key items audit</button>}
            <button className="btn-primary" onClick={openAddItem} style={{ fontSize: 14 }}>
              + Add Item
            </button>
          </div>
        )}
        {section === 'incidents' && (
          <button className="btn-primary" onClick={openAddIncident} style={{ fontSize: 14 }}>
            + Log Incident
          </button>
        )}
      </div>

      {/* ── MAINTENANCE HISTORY BOARD ────────────────────────────────────── */}
      {section === 'history' && historyAvailable && (
        <MaintenanceHistoryBoard
          items={items}
          categories={CATEGORIES}
          refreshKey={historyVersion}
          onOpenHistory={setHistoryItem}
          onAddItem={(name) => {
            setSection('items');
            setEditItem(null); setItemForm({ ...EMPTY_ITEM, name });
            setItemFile(null); setItemError(''); setShowItemModal(true);
          }}
          maraeName={maraeName}
        />
      )}

      {/* ── COMPLIANCE ITEMS SECTION ─────────────────────────────────────── */}
      {section === 'items' && TASK_CYCLE_ON && renderScheduleScreen()}
      {section === 'items' && !TASK_CYCLE_ON && (
        <>
          <AskCompliance items={items} sourcesByKey={sourcesByKey} />
          {/* Setup questions and "what to do next" fold into one line until tapped */}
          {(() => {
            const nOpenQ = groupOpenQuestions(items).length;
            const nNext = items.some(i => 'applies' in i) ? nextSteps(items).total : 0;
            if (nOpenQ === 0 && nNext === 0) return null;
            const label = nNext > 0 ? `What to do next (${nNext})` : 'Show by priority';
            return (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {nOpenQ > 0 && (
                  <button type="button" className="btn" data-testid="questions-link" onClick={() => onNavigate && onNavigate('our_marae')} style={{ fontSize: 14 }}>
                    ❓ {nOpenQ} question{nOpenQ !== 1 ? 's' : ''} about your marae to answer on Our Marae →
                  </button>
                )}
                <button type="button" className="btn" data-testid="setup-toggle" aria-expanded={setupOpen} onClick={() => setSetupOpen(o => !o)} style={{ fontSize: 14 }}>
                  {label} {setupOpen ? '▲' : '▼'}
                </button>
              </div>
            );
          })()}
          {setupOpen && <>
          {/* Stage tabs: only shown when items have been staged */}

          {(() => {
            if (!items.some(i => 'applies' in i)) return null;
            const ns = nextSteps(items);
            if (ns.total === 0) return null;
            return (
              <div data-testid="next-steps" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 16px', marginBottom: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>What to do next ({ns.total} item{ns.total !== 1 ? 's' : ''} to check)</div>
                <div style={{ fontSize: 13, color: 'var(--text2)', margin: '2px 0 6px' }}>These apply to your marae and have not been checked yet. Open one, do the check, then click ✓ Done and add evidence.</div>
                {ns.top.map(i => (
                  <div key={i.id} style={{ fontSize: 14 }}>• {i.name}{STAGES[i.stage] ? <span style={{ color: 'var(--text2)' }}> ({STAGES[i.stage].label})</span> : null}</div>
                ))}
                {ns.top.some(i => i.stage === 1) && (
                  <button type="button" data-testid="show-start-here" onClick={() => setStageFilter(1)} style={{ marginTop: 8, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--brand)', textDecoration: 'underline', fontFamily: 'DM Sans, sans-serif' }}>
                    Show the Start here items
                  </button>
                )}
              </div>
            );
          })()}
          </>}

          {hasStages && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[1, 2, 3, 'all'].map(k => (
                  <button
                    key={k}
                    data-testid={`stage-tab-${k}`}
                    onClick={() => setStageFilter(k)}
                    style={{
                      padding: '8px 16px', fontSize: 15, fontWeight: 700, cursor: 'pointer',
                      borderRadius: 20, border: '1px solid var(--border)',
                      background: activeStage === k ? 'var(--brand)' : 'var(--surface)',
                      color: activeStage === k ? '#fff' : 'var(--text2)',
                      fontFamily: 'DM Sans, sans-serif',
                    }}
                  >
                    {k === 'all' ? `All (${items.length})` : `${STAGES[k].label} (${stageCount(k)})`}
                  </button>
                ))}
              </div>
              {activeStage !== 'all' && (
                <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 6 }}>{STAGES[activeStage].hint}</div>
              )}
            </div>
          )}

          <SearchBox value={itemSearch} onChange={setItemSearch} placeholder="🔍 Search checks by name, notes or who is responsible"
            label="Search compliance items" shown={filteredItems.length} total={activeItems.length} />

          {/* Area filter: one drop-down instead of nine buttons. Class (Task/Template/Workflow)
              is no longer a filter: it is a builder's idea and means nothing to a trustee. */}
          {(() => {
            const filtersInUse = catFilter !== 'all' || entityFilter !== 'all';
            return (
              <button type="button" className="btn" onClick={() => setControlsOpen(o => !o)} aria-expanded={controlsOpen || filtersInUse} style={{ fontSize: 14, marginBottom: 12 }}>
                ⚙️ Filter and sort{filtersInUse ? ' (filtered)' : ''} {controlsOpen || filtersInUse ? '▲' : '▼'}
              </button>
            );
          })()}
          {(controlsOpen || catFilter !== 'all' || entityFilter !== 'all') && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            <select
              aria-label="Filter by area"
              className="form-input"
              value={catFilter}
              onChange={e => setCatFilter(e.target.value)}
              style={{ width: 'auto', fontSize: 14, padding: '6px 12px', borderRadius: 20 }}
            >
              <option value="all">📌 All areas</option>
              {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
            </select>
            {entities.length > 1 && (
              <select
                aria-label="Filter by entity"
                className="form-input"
                value={entityFilter}
                onChange={e => setEntityFilter(e.target.value)}
                style={{ width: 'auto', fontSize: 14, padding: '6px 12px', borderRadius: 20 }}
              >
                <option value="all">All Entities</option>
                {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
              </select>
            )}
            <SortSelect value={sortMode} onChange={setSortMode} options={COMPLIANCE_SORT_OPTIONS} />
            <ViewToggle mode={itemsViewMode} onChange={setItemsViewMode} />
          </div>
          )}

          {itemsViewMode === 'compact' && <style>{LIST_ROW_RESPONSIVE_CSS}</style>}

          {/* Items list */}
          {filteredItems.length === 0 && searchingItems ? (
            <div className="empty-state">
              <div className="emoji">🔍</div>
              <div>No check matches “{itemSearch.trim()}”.</div>
              <button type="button" className="btn-primary" style={{ marginTop: 12 }}
                onClick={() => { setEditItem(null); setItemForm({ ...EMPTY_ITEM, name: itemSearch.trim() }); setItemFile(null); setItemError(''); setShowItemModal(true); }}>
                + Add “{itemSearch.trim()}” as a new check
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="empty-state"><div className="emoji">✅</div><div>No compliance items in this category</div></div>
          ) : (
            (() => {
              const rowFn = itemsViewMode === 'compact' ? renderCompactItemRow : renderItemRow;
              const needs = visibleItems.filter(i => { const st = getItemComplianceStatus(i); return st === 'overdue' || st === 'due_soon'; });
              const rest = visibleItems.filter(i => !needs.includes(i));
              const restShown = restOpen || searchingItems;
              const shownIds = new Set(filteredItems.map(i => i.id));
              const hiddenNeeds = activeItems.filter(i => !shownIds.has(i.id) && ['overdue', 'due_soon'].includes(getItemComplianceStatus(i))).length;
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div data-testid="tap-hint" style={{ fontSize: 14, color: 'var(--text2)' }}>
                    Tap a job to open it. Pick an owner, set a date and repeat.
                  </div>
                  <div data-testid="needs-attention-heading" style={{ fontSize: 14, fontWeight: 700, color: 'var(--text2)' }}>
                    {needs.length > 0 ? `Overdue or due soon (${needs.length})` : 'Nothing overdue or due soon here'}
                  </div>
                  {hiddenNeeds > 0 && (
                    <div data-testid="needs-elsewhere" style={{ fontSize: 13, color: 'var(--danger)' }}>
                      {hiddenNeeds} more overdue or due soon {hiddenNeeds === 1 ? 'item is' : 'items are'} in other tabs or filters. Choose All to see {hiddenNeeds === 1 ? 'it' : 'them'}.
                    </div>
                  )}
                  {needs.map(rowFn)}
                  {rest.length > 0 && (
                    <button type="button" data-testid="everything-else-toggle" onClick={toggleRest} aria-expanded={restShown}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 16px', cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif' }}>
                      <span>{restShown ? '▲' : '▼'}</span>
                      <span>Everything else ({rest.length})</span>
                    </button>
                  )}
                  {restShown && rest.map(rowFn)}
                </div>
              );
            })()
          )}

          {/* Not yet assessed — collapsed by default, same pattern as Resolved Incident Archive */}
          {neverAssessedItems.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                onClick={() => setShowNeverAssessed(s => !s)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                  background: 'var(--surface2)', border: '1px solid var(--border)',
                  borderRadius: 8, padding: '10px 16px', cursor: 'pointer',
                  fontSize: 14, fontWeight: 600, color: 'var(--text2)',
                  fontFamily: 'DM Sans, sans-serif',
                }}
              >
                <span>{(showNeverAssessed || searchingItems) ? '▲' : '▼'}</span>
                <span>📋 No date yet — {neverAssessedItems.length} item{neverAssessedItems.length !== 1 ? 's' : ''}</span>
              </button>
              {(showNeverAssessed || searchingItems) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                  {neverAssessedItems.map(item => (
                    <div key={item.id}>
                      {(itemsViewMode === 'compact' ? renderCompactItemRow : renderItemRow)(item)}
                      {needsApplicabilityAnswer(item) && (
                        <div data-testid="applicability-question" style={{ fontSize: 13, color: 'var(--text2)', padding: '4px 2px' }}>
                          {applicabilityQuestion(item)}{' '}
                          <button
                            type="button"
                            data-testid="mark-applies"
                            onClick={() => handleAppliesYes(item)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--brand)', textDecoration: 'underline', fontFamily: 'DM Sans, sans-serif' }}
                          >
                            Yes, this applies to us
                          </button>
                          {applicabilityPlain(item) && applicabilityPlain(item).why && (
                            <div data-testid="applicability-why" style={{ marginTop: 4, fontSize: 12, lineHeight: 1.5 }}>
                              <strong>Why we ask:</strong> {applicabilityPlain(item).why}
                            </div>
                          )}
                          {applicabilityHelp(item) && (
                            <div data-testid="applicability-help" style={{ marginTop: 4, fontSize: 12, lineHeight: 1.5 }}>
                              <strong>How to find out:</strong> {applicabilityHelp(item)}
                            </div>
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        data-testid="mark-not-applicable"
                        onClick={() => { setNaTarget(item); setNaReason(''); setNaError(''); }}
                        style={{ background: 'none', border: 'none', padding: '4px 2px', cursor: 'pointer', fontSize: 13, color: 'var(--text2)', textDecoration: 'underline', fontFamily: 'DM Sans, sans-serif' }}
                      >
                        Mark as not applicable to us…
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ── Not applicable, with a reason (kept, never deleted) ─────────────── */}
      {section === 'items' && naItems.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            onClick={() => setShowNotApplicable(s => !s)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 16px', cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'var(--text2)', fontFamily: 'DM Sans, sans-serif' }}
          >
            <span>{showNotApplicable ? '▲' : '▼'}</span>
            <span>Not applicable to us — {naItems.length} item{naItems.length !== 1 ? 's' : ''}</span>
          </button>
          {showNotApplicable && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              {naItems.map(item => (
                <div key={item.id} data-testid="not-applicable-item" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{item.name}</div>
                  <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>
                    Reason: {item.not_applicable_reason}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text3, var(--text2))', marginTop: 2 }}>
                    {item.not_applicable_by ? 'Recorded by ' + item.not_applicable_by + ' on ' : 'Recorded on '}
                    {new Date(item.not_applicable_at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUndoNotApplicable(item)}
                    style={{ background: 'none', border: 'none', padding: '6px 0 0', cursor: 'pointer', fontSize: 13, color: 'var(--text2)', textDecoration: 'underline', fontFamily: 'DM Sans, sans-serif' }}
                  >
                    It applies after all
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {naTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div className="card" style={{ maxWidth: 460, width: '100%', padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>Mark as not applicable to us</h3>
            <div style={{ fontSize: 14, marginBottom: 10 }}>{naTarget.name}</div>
            {isEveryBuildingSafetyItem(naTarget) && (
              <div data-testid="safety-warning" style={{ fontSize: 13, lineHeight: 1.5, background: 'var(--surface2)', borderLeft: '4px solid var(--danger, #b3261e)', borderRadius: 6, padding: '8px 10px', marginBottom: 10 }}>
                <strong>This is a safety item.</strong> Most marae with a building need it, whether or not they employ anyone. Only mark it not applicable if the marae has no building or the item truly cannot apply.
              </div>
            )}
            <label style={{ fontSize: 13, fontWeight: 600 }}>Why not? (a few words)</label>
            <textarea
              data-testid="not-applicable-reason"
              className="form-input"
              rows={3}
              value={naReason}
              onChange={e => setNaReason(e.target.value)}
              placeholder="e.g. We have no employees. Our land is not a Māori reservation."
              style={{ resize: 'vertical', marginTop: 6, width: '100%' }}
            />
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 6 }}>
              The item is not deleted. It moves to "Not applicable to us" with your reason and the date, and you can put it back at any time.
            </div>
            {naError && <div style={{ color: 'var(--danger, #b3261e)', fontSize: 13, marginTop: 8 }}>{naError}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="btn" onClick={() => { setNaTarget(null); setNaReason(''); setNaError(''); }}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-not-applicable" disabled={naSaving} onClick={handleMarkNotApplicable}>
                {naSaving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── INCIDENT REGISTER SECTION ────────────────────────────────────── */}
      {section === 'incidents' && (
        <>
          {incidents.length === 0 ? (
            <div className="empty-state"><div className="emoji">📋</div><div>No incidents recorded</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {visibleIncidents.map(inc => {
                const scfg = SEVERITY_CFG[inc.severity] || SEVERITY_CFG.minor;
                return (
                  <div
                    key={inc.id}
                    className="panel"
                    style={{ padding: '14px 16px', borderLeft: `4px solid ${inc.resolved ? '#2e7d52' : scfg.color}`, opacity: inc.resolved ? 0.8 : 1 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                          {inc.resolved ? (
                            <StatusPill status="compliant" />
                          ) : (
                            <StatusPill
                              status={inc.severity}
                              options={SEVERITY_OPTIONS}
                              onStatusChange={s => handleSeverityChange(inc.id, s)}
                            />
                          )}
                          <span style={{ fontSize: 14, color: 'var(--text3)' }}>{fmt(inc.incident_date)}</span>
                          {inc.location && <span style={{ fontSize: 14, color: 'var(--text3)' }}>📍 {inc.location}</span>}
                        </div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', marginBottom: 3 }}>{inc.title}</div>
                        {inc.description && <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 3, lineHeight: 1.5 }}>{inc.description}</div>}
                        <div style={{ fontSize: 14, color: 'var(--text3)', display: 'flex', flexWrap: 'wrap', gap: '0 12px' }}>
                          {inc.people_involved && <span>👥 {inc.people_involved}</span>}
                          {inc.responsible_name && <span>Responsible: {inc.responsible_name}</span>}
                          {inc.follow_up_date && <span>Follow-up: {fmt(inc.follow_up_date)}</span>}
                        </div>
                        {inc.action_taken && (
                          <div style={{ fontSize: 14, color: 'var(--text2)', marginTop: 4, padding: '6px 10px', background: 'var(--surface2)', borderRadius: 6 }}>
                            <strong>Action taken:</strong> {inc.action_taken}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexDirection: 'column' }}>
                        {inc.document_url && (
                          <button onClick={() => openSignedUrl('compliance-docs', inc.document_url)}
                            style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, padding: 0 }}
                          >
                            📎 Doc
                          </button>
                        )}
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            onClick={() => toggleResolved(inc)}
                            style={{ fontSize: 14, color: inc.resolved ? '#7a4f00' : '#1a4a3a', background: inc.resolved ? '#fdf0dc' : '#e8f4ef', border: 'none', borderRadius: 6, padding: '5px 10px', cursor: 'pointer', fontWeight: 600 }}
                          >
                            {inc.resolved ? 'Reopen' : 'Resolve'}
                          </button>
                          <button
                            onClick={() => openEditIncident(inc)}
                            style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600 }}
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => deleteIncident(inc.id)}
                            style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}
                          >Delete</button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {archivedIncidents.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                onClick={() => setShowIncidentArchive(a => !a)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                  background: 'var(--surface2)', border: '1px solid var(--border)',
                  borderRadius: 8, padding: '10px 16px', cursor: 'pointer',
                  fontSize: 14, fontWeight: 600, color: 'var(--text2)',
                  fontFamily: 'DM Sans, sans-serif',
                }}
              >
                <span>{showIncidentArchive ? '▲' : '▼'}</span>
                <span>📦 Resolved Incident Archive — {archivedIncidents.length} older incident{archivedIncidents.length !== 1 ? 's' : ''}</span>
              </button>
              {showIncidentArchive && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                  {archivedIncidents.map(inc => {
                    return (
                      <div key={inc.id} className="panel" style={{ padding: '14px 16px', borderLeft: '4px solid #2e7d52', opacity: 0.75 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', marginBottom: 2 }}>{inc.title}</div>
                            <div style={{ fontSize: 14, color: 'var(--text3)' }}>{fmt(inc.incident_date)} · Resolved</div>
                          </div>
                          <button
                            onClick={() => openEditIncident(inc)}
                            style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600, flexShrink: 0 }}
                          >
                            View
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ── ITEM MODAL ───────────────────────────────────────────────────── */}
      {historyItem && (
        <ComplianceHistoryModal
          item={historyItem}
          maraeName={maraeName}
          isAdmin={me?.trustee_role === 'admin'}
          currentUserName={me?.full_name || ''}
          onClose={() => setHistoryItem(null)}
          onUpload={uploadDoc}
          onOpenProof={url => openSignedUrl('compliance-docs', url)}
          onChanged={() => { setHistoryVersion(v => v + 1); fetchAll(); }}
        />
      )}

      {showItemModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 560, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editItem ? 'Edit Compliance Item' : 'Add Compliance Item'}
              </h2>
              <button onClick={() => setShowItemModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <FormError message={itemError} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Category</label>
                <select className="form-input" value={itemForm.category} onChange={e => setItemForm(f => ({ ...f, category: e.target.value }))}>
                  {Object.entries(CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>{v.icon} {v.label}</option>
                  ))}
                </select>
              </div>

              {entities.length > 0 && (
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Entity</label>
                  <select className="form-input" value={itemForm.entity_id} onChange={e => setItemForm(f => ({ ...f, entity_id: e.target.value }))}>
                    <option value="">— Shared (all entities) —</option>
                    {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                  </select>
                </div>
              )}

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Name *</label>
                <input className="form-input" value={itemForm.name} onChange={e => setItemForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Building Warrant of Fitness" />
              </div>

              <div className="form-group">
                <label className="form-label">Next Due Date</label>
                <input type="date" className="form-input" value={itemForm.due_date} onChange={e => setItemForm(f => ({ ...f, due_date: e.target.value }))} />
              </div>

              <div className="form-group">
                <label className="form-label">Last Checked Date</label>
                <input type="date" className="form-input" value={itemForm.last_checked_date} onChange={e => setItemForm(f => ({ ...f, last_checked_date: e.target.value }))} />
              </div>

              <div className="form-group">
                <label className="form-label">Repeats</label>
                <select className="form-input" data-testid="repeat-select"
                  value={REPEAT_CHOICES.includes(String(itemForm.renewal_months || '')) ? String(itemForm.renewal_months || '') : (repeatOther ? 'other' : (itemForm.renewal_months ? 'other' : ''))}
                  onChange={e => {
                    const v = e.target.value;
                    if (v === 'other') { setRepeatOther(true); return; }
                    setRepeatOther(false);
                    setItemForm(f => ({ ...f, renewal_months: v }));
                  }}>
                  <option value="">Does not repeat</option>
                  <option value="1">Every month</option>
                  <option value="3">Every 3 months</option>
                  <option value="6">Every 6 months</option>
                  <option value="12">Every year</option>
                  <option value="24">Every 2 years</option>
                  <option value="60">Every 5 years</option>
                  <option value="other">Another time…</option>
                </select>
                {(repeatOther || (itemForm.renewal_months && !REPEAT_CHOICES.includes(String(itemForm.renewal_months)))) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <span>Every</span>
                    <input type="number" className="form-input" data-testid="repeat-other" min="1" max="120" style={{ width: 90 }}
                      value={itemForm.renewal_months} onChange={e => setItemForm(f => ({ ...f, renewal_months: e.target.value }))} />
                    <span>months</span>
                  </div>
                )}
              </div>
              <div className="form-group">
                <label className="form-label">Stage (priority)</label>
                <select className="form-input" data-testid="item-stage" value={itemForm.stage} onChange={e => setItemForm(f => ({ ...f, stage: e.target.value }))}>
                  <option value="">No stage</option>
                  {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{k} — {v.label}</option>)}
                </select>
              </div>

              <div className="form-group" />

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Responsible Trustee</label>
                <select className="form-input" value={itemForm.responsible_name} onChange={e => setItemForm(f => ({ ...f, responsible_name: e.target.value }))}>
                  <option value="">— Select trustee —</option>
                  {trustees.map(t => <option key={t.full_name} value={t.full_name}>{t.full_name}</option>)}
                </select>
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Why is this here? (law, act or reason)</label>
                <input className="form-input" data-testid="item-legal-basis" value={itemForm.legal_basis} onChange={e => setItemForm(f => ({ ...f, legal_basis: e.target.value }))} placeholder="e.g. Good practice, or the Act and section" />
                <textarea className="form-input" rows={2} value={itemForm.legal_basis_detail} onChange={e => setItemForm(f => ({ ...f, legal_basis_detail: e.target.value }))} placeholder="One or two lines on why it matters (optional)" style={{ resize: 'vertical', marginTop: 6 }} />
              </div>

              {KEY_AUDIT && (
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 14 }}>
                    <input type="checkbox" checked={!!itemForm.is_key} onChange={e => setItemForm(f => ({ ...f, is_key: e.target.checked }))} />{' '}
                    <strong>Key item</strong>: included in the key items audit (building warrant of fitness, extinguishers, alarms, evacuation routes)
                  </label>
                </div>
              )}

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Notes</label>
                <textarea className="form-input" rows={2} value={itemForm.notes} onChange={e => setItemForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional notes..." style={{ resize: 'vertical' }} />
              </div>

              {serviceReminders.length > 0 && (
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Link to Asset Service Reminder (optional)</label>
                  <select className="form-input" value={itemForm.linked_service_reminder_id} onChange={e => setItemForm(f => ({ ...f, linked_service_reminder_id: e.target.value }))}>
                    <option value="">— No linked reminder —</option>
                    {serviceReminders.map(r => (
                      <option key={r.id} value={r.id}>{(r.assets?.name || 'Asset')} — {r.type}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Document</label>
                {editItem?.document_name && !itemFile && (
                  <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 6 }}>
                    Current: <button onClick={() => openSignedUrl('compliance-docs', editItem.document_url)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', padding: 0, fontSize: 'inherit' }}>{editItem.document_name}</button>
                  </div>
                )}
                <input type="file" ref={itemFileRef} style={{ display: 'none' }} accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  onChange={e => setItemFile(e.target.files[0] || null)} />
                <button type="button" onClick={() => itemFileRef.current?.click()}
                  style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 16px', fontSize: 14, cursor: 'pointer', color: 'var(--text2)' }}>
                  {itemFile ? `📎 ${itemFile.name}` : '📎 Choose file'}
                </button>
              </div>

              {documents.length > 0 && (
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Link to Existing Document (optional)</label>
                  <select className="form-input" value={itemForm.linked_document_id} onChange={e => setItemForm(f => ({ ...f, linked_document_id: e.target.value }))}>
                    <option value="">— No linked document —</option>
                    {documents.map(d => <option key={d.id} value={d.id}>{d.title} ({d.category})</option>)}
                  </select>
                </div>
              )}

              {expenses.length > 0 && (
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Link to Existing Expense (optional)</label>
                  <select className="form-input" value={itemForm.linked_expense_id} onChange={e => setItemForm(f => ({ ...f, linked_expense_id: e.target.value }))}>
                    <option value="">— No linked expense —</option>
                    {expenses.map(e => <option key={e.id} value={e.id}>{e.description} — ${parseFloat(e.amount || 0).toFixed(2)} ({e.date})</option>)}
                  </select>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowItemModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSaveItem} className="btn-primary" disabled={itemSaving}>
                {itemSaving ? 'Saving...' : editItem ? 'Save Changes' : 'Add Item'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── INCIDENT MODAL ───────────────────────────────────────────────── */}
      {showIncidentModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 600, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editIncident ? 'Edit Incident' : 'Log Incident'}
              </h2>
              <button onClick={() => setShowIncidentModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <FormError message={incidentError} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="form-group">
                <label className="form-label">Date *</label>
                <input type="date" className="form-input" value={incidentForm.incident_date} onChange={e => setIncidentForm(f => ({ ...f, incident_date: e.target.value }))} />
              </div>

              <div className="form-group">
                <label className="form-label">Severity</label>
                <select className="form-input" value={incidentForm.severity} onChange={e => setIncidentForm(f => ({ ...f, severity: e.target.value }))}>
                  <option value="minor">Minor</option>
                  <option value="moderate">Moderate</option>
                  <option value="serious">Serious</option>
                  <option value="critical">Critical</option>
                </select>
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Title *</label>
                <input className="form-input" value={incidentForm.title} onChange={e => setIncidentForm(f => ({ ...f, title: e.target.value }))} placeholder="Brief description of the incident" />
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Description</label>
                <textarea className="form-input" rows={3} value={incidentForm.description} onChange={e => setIncidentForm(f => ({ ...f, description: e.target.value }))} placeholder="Full details of what happened..." style={{ resize: 'vertical' }} />
              </div>

              <div className="form-group">
                <label className="form-label">Location</label>
                <input className="form-input" value={incidentForm.location} onChange={e => setIncidentForm(f => ({ ...f, location: e.target.value }))} placeholder="e.g. Main hall entrance" />
              </div>

              <div className="form-group">
                <label className="form-label">People Involved</label>
                <input className="form-input" value={incidentForm.people_involved} onChange={e => setIncidentForm(f => ({ ...f, people_involved: e.target.value }))} placeholder="Names of those involved" />
              </div>

              <div className="form-group">
                <label className="form-label">Responsible Trustee</label>
                <select className="form-input" value={incidentForm.responsible_name} onChange={e => setIncidentForm(f => ({ ...f, responsible_name: e.target.value }))}>
                  <option value="">— Select trustee —</option>
                  {trustees.map(t => <option key={t.full_name} value={t.full_name}>{t.full_name}</option>)}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Follow-up Date</label>
                <input type="date" className="form-input" value={incidentForm.follow_up_date} onChange={e => setIncidentForm(f => ({ ...f, follow_up_date: e.target.value }))} />
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Action Taken</label>
                <textarea className="form-input" rows={2} value={incidentForm.action_taken} onChange={e => setIncidentForm(f => ({ ...f, action_taken: e.target.value }))} placeholder="Steps taken to address the incident..." style={{ resize: 'vertical' }} />
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Document</label>
                {editIncident?.document_name && !incidentFile && (
                  <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 6 }}>
                    Current: <button onClick={() => openSignedUrl('compliance-docs', editIncident.document_url)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', padding: 0, fontSize: 'inherit' }}>{editIncident.document_name}</button>
                  </div>
                )}
                <input type="file" ref={incidentFileRef} style={{ display: 'none' }} accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  onChange={e => setIncidentFile(e.target.files[0] || null)} />
                <button type="button" onClick={() => incidentFileRef.current?.click()}
                  style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 16px', fontSize: 14, cursor: 'pointer', color: 'var(--text2)' }}>
                  {incidentFile ? `📎 ${incidentFile.name}` : '📎 Choose file'}
                </button>
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 10 }}>
                <input type="checkbox" id="resolved-check" checked={incidentForm.resolved}
                  onChange={e => setIncidentForm(f => ({ ...f, resolved: e.target.checked }))}
                  style={{ width: 16, height: 16, cursor: 'pointer' }} />
                <label htmlFor="resolved-check" style={{ fontSize: 14, color: 'var(--text1)', cursor: 'pointer', fontWeight: 500 }}>
                  Mark as resolved
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowIncidentModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSaveIncident} className="btn-primary" disabled={incidentSaving}>
                {incidentSaving ? 'Saving...' : editIncident ? 'Save Changes' : 'Log Incident'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
