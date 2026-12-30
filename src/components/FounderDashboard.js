import React, { useState, useEffect } from 'react';
import { summarise } from '../lib/isItHelping';
import { supabase } from '../lib/supabase';
import { supabaseTineka, supabaseTerere } from '../lib/supabaseMulti';

const FOUNDER_EMAILS = ['johnaw9@gmail.com', 'waj@maraehub.co.nz'];

// Same six steps as the ClickUp template "Onboard a new marae" and the Drive
// "New Marae Set-Up Checklist" (Parts 1 to 6). Changed 15 Dec 2026 from the old
// sales-style steps, so the dashboard, ClickUp and Drive all say the same thing.
const ONBOARDING_STEPS = [
  { key: 'step_1_yes_details',   label: '1. Yes in writing and details collected' },
  { key: 'step_2_agreement',     label: '2. Agreement signed and filed' },
  { key: 'step_3_technical',     label: '3. Technical set-up done' },
  { key: 'step_4_web_login',     label: '4. Web address, emails blocked, login tested' },
  { key: 'step_5_load_walk',     label: '5. Their data loaded, walk-through, trustees invited' },
  { key: 'step_6_pay_checkins',  label: '6. Payment set up, check-in dates set (ClickUp and calendar)' },
  // Part 6 of the Set-Up Checklist ("After go-live"): one tick each, counted from the day trustees first sign in.
  { key: 'step_7_checkin_day3',  label: '7. Check-in day 3 done (is anyone stuck?)' },
  { key: 'step_8_checkin_day14', label: '8. Check-in day 14 / 2 weeks done (what is working?)' },
  { key: 'step_9_checkin_day30', label: '9. Check-in day 30 / 1 month done (usage, short review)' },
];

const GREEN  = '#0F6E56';
const AMBER  = '#BA7517';
const RED    = '#A32D2D';
const CREAM  = '#F5F2EA';
const WHITE  = '#FFFFFF';
const BORDER = '#E0DDD5';
const TEXT1  = '#1A1A18';
const TEXT3  = '#888884';

function Card({ children, style = {} }) {
  return (
    <div style={{ background: WHITE, border: `1px solid ${BORDER}`, borderRadius: 12, padding: '20px 24px', ...style }}>
      {children}
    </div>
  );
}

function SectionTitle({ children }) {
  return (
    <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 13, fontWeight: 700, color: TEXT3, textTransform: 'uppercase', letterSpacing: 1, borderBottom: `1px solid ${BORDER}`, paddingBottom: 10, marginBottom: 16 }}>
      {children}
    </div>
  );
}

function Pill({ text, color, bg }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color, background: bg, padding: '3px 10px', borderRadius: 20, display: 'inline-block' }}>
      {text}
    </span>
  );
}

function FieldInput({ label, value, onChange, type = 'text', placeholder = '' }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{ fontSize: 12, color: TEXT3, display: 'block', marginBottom: 4 }}>{label}</label>
      <input
        type={type}
        value={value}
        onChange={e => onChange(type === 'number' ? Number(e.target.value) : e.target.value)}
        placeholder={placeholder}
        style={{ width: '100%', padding: '8px 10px', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 13, color: TEXT1, background: WHITE, outline: 'none', boxSizing: 'border-box' }}
      />
    </div>
  );
}

const MARAE_PILL = {
  Active:     { color: GREEN,     bg: '#E6F4F0' },
  Trial:      { color: AMBER,     bg: '#FDF3E3' },
  Interested: { color: '#4A6FA5', bg: '#EAF0FA' },
  Cold:       { color: TEXT3,     bg: CREAM },
};

const BLANK_LEAD     = { name: '', date: '', reason: '', lesson: '' };
const BLANK_PIPELINE = { name: '', contact: '', status: 'Warm', next_action: '', next_action_date: '' };
const PIPELINE_STATUSES = ['Warm', 'Cold', 'Meeting Booked', 'Waiting on Committee'];

// "Most used areas (last 30 days)": counts of opens and different people per area.
// Counts only. No names and no content. Founder/support visits are left out in the database.
const AREA_LABELS = {
  our_marae: 'Our Marae', board: 'Board View', bookings: 'Bookings', calendar: 'Calendar',
  noticeboard: 'Noticeboard', minutes: 'Minutes', projects: 'Projects', assets: 'Assets',
  documents: 'Documents', tasks: 'Tasks', finance: 'Finance', grants: 'Grants',
  contacts: 'Contacts', compliance: 'Compliance', risks: 'Risks',
  emergency_plan: 'Emergency Plan', goals: 'Goals', workflows: 'Workflows', settings: 'Settings',
};

function AreaUsagePanel({ usage }) {
  const rows = Array.isArray(usage) ? usage : [];
  return (
    <div style={{ marginBottom: 16, paddingBottom: 12, borderBottom: `1px solid ${BORDER}` }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: TEXT3, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
        Most used areas (last 30 days)
      </div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12, color: TEXT3 }}>
          No area opens recorded yet. Counting starts once trustees next open the app.
        </div>
      ) : rows.slice(0, 8).map(r => (
        <div key={r.area} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 12, padding: '4px 0', fontSize: 12 }}>
          <span style={{ color: TEXT1, fontWeight: 500 }}>{AREA_LABELS[r.area] || r.area}</span>
          <span style={{ color: GREEN, fontWeight: 600 }}>{r.opens} opens</span>
          <span style={{ color: TEXT3 }}>
            {r.people} {Number(r.people) === 1 ? 'person' : 'people'}
            {r.avg_seconds != null ? ` · about ${r.avg_seconds}s` : ' · time not measured yet'}
            {r.avg_seconds != null && r.quick_leaves != null && r.quick_leaves > 0 ? ` · ${r.quick_leaves} left fast` : ''}
          </span>
        </div>
      ))}
      <div style={{ fontSize: 10, color: TEXT3, marginTop: 6 }}>
        Time on screen is approximate. Use it to compare screens, not people.
      </div>
    </div>
  );
}

// Phone or computer split and errors by area, as one plain line. Counts only.
function deviceLine(de) {
  if (!de) return 'Phone or computer, and errors: not available yet.';
  const devs = Array.isArray(de.devices) ? de.devices : [];
  const total = devs.reduce((t, d) => t + (Number(d.opens) || 0), 0);
  const part = k => { const d = devs.find(x => x.device === k); return d && total ? Math.round((Number(d.opens) / total) * 100) + '%' : '0%'; };
  const errs = Array.isArray(de.errors) ? de.errors : [];
  const errTotal = errs.reduce((t, e) => t + (Number(e.errors) || 0), 0);
  const errText = errTotal === 0 ? 'no errors seen' : `${errTotal} errors seen (` + errs.slice(0, 3).map(e => `${AREA_LABELS[e.area] || e.area} ${e.errors}`).join(', ') + ')';
  return total === 0 ? `Phone or computer: not measured yet. ${errText}.` : `Phone ${part('phone')} · Computer ${part('computer')} of opens. ${errText}.`;
}

// Forms opened, saved, and closed after typing without saving, as one plain line. Counts only.
function formsLine(de) {
  const f = de && Array.isArray(de.forms) ? de.forms : null;
  if (!f) return 'Forms: not available yet.';
  const opened = f.reduce((t, x) => t + (Number(x.opened) || 0), 0);
  const lost = f.reduce((t, x) => t + (Number(x.lost) || 0), 0);
  if (opened === 0) return 'Forms: not measured yet.';
  const worst = f.filter(x => Number(x.lost) > 0).slice(0, 3).map(x => `${AREA_LABELS[x.area] || x.area} ${x.lost}`).join(', ');
  return `Forms opened ${opened}, closed after typing without saving ${lost}${worst ? ' (' + worst + ')' : ''}.`;
}

// Follow-through, reminder results and coming back, as plain lines. Counts only.
export function moreLines(de) {
  const m = de && de.more;
  if (!m) return ['Follow-through, reminders and coming back: not available yet.'];
  const a = m.actions || {}; const t = m.tasks || {}; const r = m.reminders || {}; const c = m.coming_back || {};
  const out = [];
  out.push(`Follow-through: ${a.open_now ?? 0} meeting actions open (${a.overdue_now ?? 0} overdue, ${a.no_date ?? 0} with no date). Tasks done in 30 days: ${t.done_in_window ?? 0}${t.avg_days != null ? `, about ${t.avg_days} days each` : ''}.`);
  out.push(Number(r.sent) > 0 ? `Reminders: ${r.sent} overdue reminders on ${r.actions} actions; ${r.done_now} done now.` : 'Reminders: none sent in 30 days.');
  out.push(Number(c.newcomers) > 0 ? `Coming back: ${c.came_back} of ${c.newcomers} trustees came back within a week of their first visit.` : 'Coming back: not enough first visits to tell yet.');
  return out;
}

// Says how many accounts are left out. If none, your own visits would be counted, so it says so in red.
function leftOutLine(de) {
  const n = de && typeof de.excluded_accounts === 'number' ? de.excluded_accounts : null;
  if (n === null) return 'Accounts left out: not known yet.';
  if (n === 0) return <span style={{ color: RED, fontWeight: 600 }}>No accounts are left out, so John's own visits are being counted.</span>;
  return `${n} account${n === 1 ? '' : 's'} left out (John and the support login).`;
}

// "Is it helping?": one folded card per marae. Counts only, no names. Founder-only page.
function IsItHelpingCard({ data, deviceErrors }) {
  const [open, setOpen] = useState(false);
  const sum = summarise(data);
  if (!sum) {
    return (
      <div style={{ marginBottom: 16, paddingBottom: 12, borderBottom: `1px solid ${BORDER}`, fontSize: 12, color: TEXT3 }}>
        Is it helping? Counts not available for this marae yet.
      </div>
    );
  }
  const { n, ownerPct, datePct, overdueChange, base, worst, stale, holiday } = sum;
  const row = (label, value, bad) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}>
      <span style={{ color: TEXT1 }}>{label}</span>
      <span style={{ color: bad ? RED : GREEN, fontWeight: 600 }}>{value}</span>
    </div>
  );
  return (
    <div style={{ marginBottom: 16, paddingBottom: 12, borderBottom: `1px solid ${BORDER}` }}>
      <button
        onClick={() => setOpen(o => !o)}
        data-testid="is-it-helping-toggle"
        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', width: '100%', display: 'flex', justifyContent: 'space-between', fontSize: 10, fontWeight: 700, color: TEXT3, textTransform: 'uppercase', letterSpacing: 0.5 }}
      >
        <span>{open ? '▾' : '▸'} Is it helping?</span>
        <span style={{ color: stale || n.overdue > 0 ? RED : GREEN }}>{worst}</span>
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          {row('Items with an owner', `${ownerPct === null ? '-' : ownerPct + '%'} (${n.with_owner} of ${n.items_total})`, ownerPct !== null && ownerPct < 50)}
          {row('Items with a date', `${datePct === null ? '-' : datePct + '%'} (${n.with_date} of ${n.items_total})`, datePct !== null && datePct < 50)}
          {row('Overdue now', n.overdue, n.overdue > 0)}
          {row('Overdue change since last week', overdueChange === null ? 'no earlier week yet' : (overdueChange > 0 ? `+${overdueChange}` : String(overdueChange)), overdueChange !== null && overdueChange > 0)}
          {row('Most items one person owns', n.max_owned, false)}
          <div style={{ fontSize: 10, color: TEXT3, marginTop: 6, lineHeight: 1.5 }}>
            {base ? `Baseline (first count): week of ${base.week_start}, ${base.with_owner} of ${base.items_total} with an owner, ${base.overdue} overdue. Judge the change, not the start.` : 'No baseline yet.'}
            <br />
            {sum.age === null ? 'Weekly count has not run yet.' : `Last counted ${sum.age === 0 ? 'today' : sum.age + ' day' + (sum.age === 1 ? '' : 's') + ' ago'}.`}
            {stale ? ' This is late.' : ''}
            <br />
            {deviceLine(deviceErrors)}
            <br />
            {formsLine(deviceErrors)}
            <br />
            {moreLines(deviceErrors).map((l, i) => <React.Fragment key={i}>{l}<br /></React.Fragment>)}
            {leftOutLine(deviceErrors)}
            {' '}Counts only, no names.
            {holiday ? <><br />Christmas and New Year weeks are quiet. The first fair read is February.</> : null}
          </div>
        </div>
      )}
    </div>
  );
}

// "Top 10 areas, all marae together (last 30 days)": adds up the per-marae counts.
// Counts only. No names. The test marae is left out so it cannot skew the picture.
function TopAreasTotal({ kpis }) {
  const totals = {};
  kpis.forEach(k => {
    (k && Array.isArray(k.areaUsage) ? k.areaUsage : []).forEach(r => {
      const t = totals[r.area] || (totals[r.area] = { area: r.area, opens: 0, people: 0 });
      t.opens  += Number(r.opens)  || 0;
      t.people += Number(r.people) || 0;
    });
  });
  const rows = Object.values(totals).sort((a, b) => b.opens - a.opens).slice(0, 10);
  const max = rows.length ? rows[0].opens : 1;
  return (
    <div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12, color: TEXT3 }}>
          No area opens recorded yet. Counting starts once trustees next open the app.
        </div>
      ) : rows.map(r => (
        <div key={r.area} style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
            <span style={{ color: TEXT1, fontWeight: 500 }}>{AREA_LABELS[r.area] || r.area}</span>
            <span>
              <span style={{ color: GREEN, fontWeight: 600 }}>{r.opens} opens</span>
              <span style={{ color: TEXT3 }}> · {r.people} {r.people === 1 ? 'person' : 'people'}</span>
            </span>
          </div>
          <div style={{ height: 6, background: CREAM, borderRadius: 3 }}>
            <div style={{ height: 6, width: `${Math.max(4, Math.round((r.opens / max) * 100))}%`, background: GREEN, borderRadius: 3 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// "What trustees do most (all marae together, last 30 days)": adds up the per-marae activity counts.
// Counts only. No names, no record content.
function TopActionsTotal({ kpis }) {
  const totals = {};
  kpis.forEach(k => {
    (k && Array.isArray(k.activity) ? k.activity : []).forEach(r => {
      const label = activityLabel(r);
      const t = totals[label] || (totals[label] = { label, n: 0, people: new Set() });
      t.n += Number(r.n) || 0;
      t.people.add((r.email || '').toLowerCase());
    });
  });
  // Show who they are: match each email to the trustee's name from the same marae's list.
  const nameByEmail = {};
  kpis.forEach(k => {
    (k && Array.isArray(k.trustees) ? k.trustees : []).forEach(u => {
      if (u && u.email && u.full_name) nameByEmail[u.email.toLowerCase()] = u.full_name;
    });
  });
  const whoNames = set => Array.from(set).filter(Boolean).map(e => nameByEmail[e] || e).sort((x, y) => x.localeCompare(y)).join(', ');
  const rows = Object.values(totals).sort((a, b) => b.n - a.n).slice(0, 10);
  const max = rows.length ? rows[0].n : 1;
  return (
    <div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12, color: TEXT3 }}>No trustee actions recorded in the last 30 days.</div>
      ) : rows.map(r => (
        <div key={r.label} style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
            <span style={{ color: TEXT1, fontWeight: 500 }}>{r.label}</span>
            <span>
              <span style={{ color: GREEN, fontWeight: 600 }}>{r.n}</span>
              <span style={{ color: TEXT3 }}> · {r.people.size} {r.people.size === 1 ? 'person' : 'people'}</span>
            </span>
          </div>
          <div style={{ height: 6, background: CREAM, borderRadius: 3 }}>
            <div style={{ height: 6, width: `${Math.max(4, Math.round((r.n / max) * 100))}%`, background: GREEN, borderRadius: 3 }} />
          </div>
          <details style={{ marginTop: 3 }}>
            <summary style={{ fontSize: 11, color: TEXT3, cursor: 'pointer' }}>Show who ({r.people.size})</summary>
            <div style={{ fontSize: 11, color: TEXT1, marginTop: 3 }}>{whoNames(r.people)}</div>
          </details>
        </div>
      ))}
    </div>
  );
}

// Founder's own support/admin login. It is not a real trustee at Opeke or
// Manurewa, so it is left out of usage counts there. At Terere the founder is
// a real trustee (secretary), so he stays in.
const FOUNDER_SUPPORT_EMAIL = 'johnaw9@gmail.com';

function realTrustees(kpi, prefix) {
  const list = kpi?.trustees || [];
  if (prefix === 'terere') return list;
  return list.filter(u => (u.email || '').toLowerCase() !== FOUNDER_SUPPORT_EMAIL);
}

function loggedInWithin(list, days) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return list.filter(u => { const seen = u.last_seen_at || u.last_sign_in_at; return seen && new Date(seen).getTime() >= cutoff; });
}

// What trustees did. Counts come from each marae's audit log (see get_trustee_activity).
const ACTIVITY_LABELS = {
  'create building_plan_pin': 'emergency plan pins added',
  'update booking':           'bookings updated',
  'create booking':           'bookings added',
  'download document':        'documents downloaded',
  'update compliance_item':   'compliance items updated',
  'update compliance_doc':    'compliance documents updated',
  'update trustee':           'trustee details updated',
  'create trustee':           'trustees added',
};

function activityLabel(row) {
  const key = `${row.action} ${row.resource_type}`.trim();
  return ACTIVITY_LABELS[key] || key.replace(/_/g, ' ');
}

// Different trustees, one line: "9 emergency plan pins added, 4 documents downloaded"
function describeActivity(activity, email) {
  if (activity === null || activity === undefined) return 'not tracked yet';
  const mine = activity.filter(r => (r.email || '').toLowerCase() === (email || '').toLowerCase());
  if (mine.length === 0) return 'no changes recorded';
  return mine.slice(0, 3).map(r => `${r.n} ${activityLabel(r)}`).join(', ');
}

async function fetchEnvKPIs(client, label = '') {
  if (!client) return null;

  // Run both edge functions in parallel:
  // - get-trustee-login-activity  → trustees list (names, last login) — has its own service-role bypass
  // - get-founder-kpis            → all 9 engagement counts via service-role, bypassing RLS
  const [trusteesRes, kpisRes] = await Promise.all([
    client.functions.invoke('get-trustee-login-activity'),
    client.functions.invoke('get-founder-kpis'),
  ]);

  // Fail visibly, not silently (86d40pp1u) -- the old fallback queried
  // profiles directly with the same anon-key client, which is also
  // RLS-blocked and would itself silently return empty, making a broken
  // fetch look identical to "genuinely zero trustees." A real error must
  // never render the same as a real empty state.
  const trusteesError = trusteesRes.error?.message || trusteesRes.data?.error || null;
  const trustees = trusteesRes.data?.trustees || [];

  const kpis = kpisRes.data || {};

  return {
    trustees,
    trusteesError,
    compliance:      kpis.compliance     || 0,
    bookings:        kpis.bookings       || 0,
    assets:          kpis.assets         || 0,
    meetings:        kpis.meetings       || 0,
    resolutions:     kpis.resolutions    || 0,
    documents:       kpis.documents      || 0,
    tasksCompleted:  kpis.tasksCompleted || 0,
    complianceDone:  kpis.complianceDone || 0,
    logins30d:       kpis.logins30d      || 0,
    areaUsage:       kpis.areaUsage      || [],
    isItHelping:     kpis.isItHelping    || null,
    deviceErrors:    kpis.deviceErrors   || null,
    activity:        kpis.activity       || null,
    aiUses:          kpis.aiUses         ?? null,
    remindersSent:   kpis.remindersSent  ?? null,
  };
}

// Terere lives on a separate Supabase project. supabaseTerere has its own
// auth storage (storageKey: 'maraehub-terere-auth') which never has a
// session — the founder never signs in there. Calling edge functions through
// supabaseTerere sends no Authorization header, so get-founder-kpis returns
// 401. Fix: call get-terere-kpis through the main Opeke supabase client
// (where the founder IS authenticated), which queries Terere via
// TERERE_SERVICE_ROLE_KEY server-side. Returns the same shape as fetchEnvKPIs.
async function fetchSecretKPIs({ label, url, secret, secretName }) {
  const empty = {
    compliance: 0, bookings: 0, assets: 0, meetings: 0, resolutions: 0,
    documents: 0, tasksCompleted: 0, complianceDone: 0, logins30d: 0,
  };
  if (!secret) return { ...empty, trustees: [], trusteesError: `${secretName} not set in Vercel` };
  try {
    const res = await fetch(url, { headers: { 'x-founder-secret': secret, 'Content-Type': 'application/json' } });
    const data = await res.json();
    if (!res.ok || data.error) {
      const detail = data.queryErrors ? `${data.error} | ${JSON.stringify(data.queryErrors)}` : (data.error || `Failed to load ${label} data`);
      return { ...empty, trustees: [], trusteesError: detail };
    }
    return {
      trustees:       data.trustees      || [],
      trusteesError:  null,
      compliance:     data.compliance    || 0,
      bookings:       data.bookings      || 0,
      assets:         data.assets        || 0,
      meetings:       data.meetings      || 0,
      resolutions:    data.resolutions   || 0,
      documents:      data.documents     || 0,
      tasksCompleted: data.tasksCompleted || 0,
      complianceDone: data.complianceDone || 0,
      logins30d:      data.logins30d     || 0,
      areaUsage:      data.areaUsage     || [],
      isItHelping:    data.isItHelping   || null,
      deviceErrors:   data.deviceErrors  || null,
      activity:       data.activity      || null,
      aiUses:         data.aiUses        ?? null,
      remindersSent:  data.remindersSent ?? null,
    };
  } catch (err) {
    return { ...empty, trustees: [], trusteesError: err.message || `Network error calling ${label}` };
  }
}

async function fetchTerereKPIs() {
  // get-terere-kpis is deployed on the Terere project itself and is protected by a founder secret header.
  return fetchSecretKPIs({
    label: 'Terere',
    url: 'https://fwtxbirekiyhbxqdctkq.supabase.co/functions/v1/get-terere-kpis',
    secret: process.env.REACT_APP_TERERE_FOUNDER_SECRET,
    secretName: 'REACT_APP_TERERE_FOUNDER_SECRET',
  });
}

// Manurewa: same pattern as Terere. get-manurewa-kpis is deployed on the Manurewa project.
async function fetchManurewaKPIs() {
  return fetchSecretKPIs({
    label: 'Manurewa',
    url: 'https://binuxugcbimahgdydsah.supabase.co/functions/v1/get-manurewa-kpis',
    secret: process.env.REACT_APP_MANUREWA_FOUNDER_SECRET,
    secretName: 'REACT_APP_MANUREWA_FOUNDER_SECRET',
  });
}

function MaraeDatesAndChecklist({
  prefix, checklist, trialDates, setTrialDate,
  openStepNote, setOpenStepNote, stepNotes, saveStepNote, toggleStep,
}) {
  const done = ONBOARDING_STEPS.filter(s => checklist[prefix]?.[s.key]).length;
  return (
    <>
      {/* Trial / Live dates */}
      <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${BORDER}` }}>
        {[
          { key: `${prefix}_trial_start` },
          { key: `${prefix}_trial_end` },
          { key: `${prefix}_goes_live` },
        ].map(({ key }) => {
          const label = key === `${prefix}_trial_start` ? 'Trial Started'
                      : key === `${prefix}_trial_end`   ? 'Trial Ends'
                      : 'Goes Live';
          return (
            <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontSize: 12, color: TEXT3 }}>{label}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {!trialDates[key] && <span style={{ fontSize: 11, color: TEXT3, fontStyle: 'italic' }}>Not set</span>}
                <input
                  type="date"
                  value={trialDates[key] || ''}
                  onChange={e => setTrialDate(key, e.target.value)}
                  style={{ fontSize: 12, color: trialDates[key] ? TEXT1 : TEXT3, border: `1px solid ${BORDER}`, borderRadius: 6, padding: '4px 8px', background: WHITE, cursor: 'pointer', outline: 'none' }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Onboarding checklist */}
      <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${BORDER}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: TEXT1 }}>Onboarding</span>
          <span style={{ fontSize: 11, fontWeight: 700, color: done === ONBOARDING_STEPS.length ? GREEN : TEXT3 }}>
            {done}/{ONBOARDING_STEPS.length} steps
          </span>
        </div>
        {ONBOARDING_STEPS.map(({ key, label: sLabel }) => {
          const checked  = checklist[prefix]?.[key] || false;
          const noteKey  = `${prefix}__${key}`;
          const noteOpen = openStepNote === noteKey;
          const hasNote  = !!(stepNotes[prefix]?.[key]?.trim());
          return (
            <div key={key} style={{ marginBottom: 9 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleStep(prefix, key, checked)}
                  style={{ width: 14, height: 14, accentColor: GREEN, cursor: 'pointer', flexShrink: 0 }}
                />
                <span style={{ fontSize: 12, color: checked ? TEXT3 : TEXT1, textDecoration: checked ? 'line-through' : 'none', flex: 1 }}>
                  {sLabel}
                </span>
                <button
                  onClick={() => setOpenStepNote(noteOpen ? null : noteKey)}
                  title={hasNote ? 'View note' : 'Add note'}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 13, lineHeight: 1, position: 'relative', display: 'inline-block', flexShrink: 0 }}
                >
                  💬
                  {hasNote && (
                    <span style={{ position: 'absolute', top: -1, right: -3, width: 6, height: 6, background: GREEN, borderRadius: '50%', border: '1.5px solid white' }} />
                  )}
                </button>
              </div>
              {noteOpen && (
                <textarea
                  autoFocus
                  defaultValue={stepNotes[prefix]?.[key] || ''}
                  onBlur={e => saveStepNote(prefix, key, e.target.value)}
                  placeholder="Add a note for this step..."
                  rows={2}
                  style={{ marginTop: 6, marginLeft: 23, width: 'calc(100% - 23px)', padding: '7px 9px', border: `1px solid ${BORDER}`, borderRadius: 7, fontSize: 12, color: TEXT1, background: CREAM, outline: 'none', resize: 'vertical', boxSizing: 'border-box', fontFamily: 'inherit', lineHeight: 1.5 }}
                />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function FounderDashboard({ profile }) {
  const [mrr, setMrr]               = useState(0);
  const [signedMarae, setSignedMarae] = useState(0);
  const [shipped, setShipped]        = useState('');
  const [weekFocus, setWeekFocus]    = useState({ ship: '', contact: '', fix: '' });
  const [saved, setSaved]            = useState(false);
  const [loading, setLoading]        = useState(true);
  const [metricsId, setMetricsId]    = useState(null);

  const [opeke,    setOpeke]    = useState({ status: 'Active', note: '' });
  const [tineka,   setTineka]   = useState({ status: 'Trial',  note: '' });
  const [terere,   setTerere]   = useState({ status: 'Active', note: '' });
  const [manurewa, setManurewa] = useState({ status: 'Active', note: '' });

  const [, setTaskCount] = useState(0);
  const [, setActiveUsers] = useState(0);
  const [checklist,    setChecklist]    = useState({});
  const [kpiOpeke,  setKpiOpeke]  = useState(null);
  // eslint-disable-next-line no-unused-vars -- test marae data still loaded, not shown
  const [kpiTineka, setKpiTineka] = useState(null);
  const [kpiTerere, setKpiTerere] = useState(null);
  const [kpiManurewa, setKpiManurewa] = useState(null);
  const [recentFeedback, setRecentFeedback] = useState([]);
  const [uxPulseSummary, setUxPulseSummary] = useState({ up: 0, down: 0 });
  const [uxPulseEntries, setUxPulseEntries] = useState([]);
  const [showUxPulseDetail, setShowUxPulseDetail] = useState(false);

  // Custom marae added by founder
  const [customMarae,    setCustomMarae]    = useState([]);
  const [addingMarae,    setAddingMarae]    = useState(false);
  const [newMaraeName,   setNewMaraeName]   = useState('');

  // Pipeline
  const [pipeline,       setPipeline]       = useState([]);
  const [addingPipeline, setAddingPipeline] = useState(false);
  const [newPipeline,    setNewPipeline]    = useState(BLANK_PIPELINE);
  const [openNotesId,    setOpenNotesId]    = useState(null);

  // Step notes (onboarding checklist bubbles)
  const [stepNotes,    setStepNotes]    = useState({});
  const [openStepNote, setOpenStepNote] = useState(null);

  // Lost leads
  const [lostLeads,  setLostLeads]  = useState([]);
  const [addingLead, setAddingLead] = useState(false);
  const [newLead,    setNewLead]    = useState(BLANK_LEAD);

  // Trial dates (localStorage, generic key-value)
  const [trialDates, setTrialDates] = useState(() => {
    const result = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (/_trial_start$|_trial_end$|_goes_live$/.test(k)) result[k] = localStorage.getItem(k);
    }
    return result;
  });

  function setTrialDate(key, value) {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    setTrialDates(d => ({ ...d, [key]: value }));
  }

  useEffect(() => {
    if (!FOUNDER_EMAILS.includes(profile?.email)) return;
    loadAll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!FOUNDER_EMAILS.includes(profile?.email)) return null;

  async function ensureTinekaSession() {
    // Real fix for 86d40pp1u / the 18 Aug feedback investigation --
    // supabaseTineka has its own separate session (storageKey
    // maraehub-tineka-auth) that nothing has ever established, so
    // every RLS-gated Tineka read has been silently returning empty.
    // Mint one via the founder's real, already-authenticated Opeke
    // session -- only needs to run once per real browser session,
    // Supabase persists and auto-refreshes it after that.
    const { data: { session } } = await supabaseTineka.auth.getSession();
    if (session) return;
    const { data, error } = await supabase.functions.invoke('get-tineka-session');
    if (error || !data?.access_token) {
      console.error('[FounderDashboard] could not establish Tineka session:', error?.message || data?.error);
      return;
    }
    await supabaseTineka.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  }

  async function loadAll() {
    setLoading(true);
    await ensureTinekaSession();
    const startOfMonth = new Date(); startOfMonth.setDate(1); startOfMonth.setHours(0, 0, 0, 0);
    const startOfMonthIso = startOfMonth.toISOString();

    const [metricsRes, tasksRes, profilesRes, kpiT, kpiTi, kpiTe, kpiMa, notesRes, fbOpekeRes, fbTinekaRes, uxOpekeRes, uxTinekaRes, fbTerereRes, uxTerereRes] = await Promise.all([
      // founder_metrics used to live as a column on marae_settings, but
      // RLS is row-level -- it moved to its own table (2026-09-26) so it
      // can be founder-only without locking every trustee out of the
      // marae_settings columns everything else in the app depends on.
      // maybeSingle(), not single(): the row may not exist yet on a
      // project that never had founder_metrics set before the migration.
      supabase.from('founder_metrics').select('id, data').limit(1).maybeSingle(),
      supabase.from('tasks').select('id', { count: 'exact', head: true }).neq('status', 'completed').neq('status', 'cancelled'),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
      fetchEnvKPIs(supabase, 'Opeke'),
      fetchEnvKPIs(supabaseTineka, 'Tineka'),
      fetchTerereKPIs(),
      fetchManurewaKPIs(),
      supabase.from('founder_notes').select('marae_name, step_key, completed, data'),
      // ux_pulse rows excluded here -- shown as their own summary below, not
      // mixed in with real bug reports/suggestions/questions/compliments.
      supabase.from('feedback').select('id, type, user_name, user_email, message, created_at, status').neq('type', 'ux_pulse').order('created_at', { ascending: false }).limit(20),
      supabaseTineka.from('feedback').select('id, type, user_name, user_email, message, created_at, status').neq('type', 'ux_pulse').order('created_at', { ascending: false }).limit(20),
      supabase.from('feedback').select('rating, message, created_at').eq('type', 'ux_pulse').gte('created_at', startOfMonthIso),
      supabaseTineka.from('feedback').select('rating, message, created_at').eq('type', 'ux_pulse').gte('created_at', startOfMonthIso),
      supabaseTerere.from('feedback').select('id, type, user_name, user_email, message, created_at, status').neq('type', 'ux_pulse').order('created_at', { ascending: false }).limit(20),
      supabaseTerere.from('feedback').select('rating, message, created_at').eq('type', 'ux_pulse').gte('created_at', startOfMonthIso),
    ]);

    if (metricsRes.data) {
      setMetricsId(metricsRes.data.id);
      const m = metricsRes.data.data || {};
      if (m.mrr         !== undefined) setMrr(m.mrr);
      if (m.signedMarae !== undefined) setSignedMarae(m.signedMarae);
      if (m.shipped     !== undefined) setShipped(m.shipped);
      if (m.weekFocus) setWeekFocus(m.weekFocus);
      if (m.opeke)     setOpeke(m.opeke);
      if (m.tineka)    setTineka(m.tineka);
      if (m.terere)    setTerere(m.terere);
      if (m.manurewa)  setManurewa(m.manurewa);
    }

    setTaskCount(tasksRes.count || 0);
    setActiveUsers(profilesRes.count || 0);
    setKpiOpeke(kpiT);
    setKpiTineka(kpiTi);
    setKpiTerere(kpiTe);
    setKpiManurewa(kpiMa);

    const fbOpeke  = (fbOpekeRes.data  || []).map(f => ({ ...f, envLabel: 'Opeke' }));
  // eslint-disable-next-line no-unused-vars -- test marae data still loaded, not shown
    const fbTineka = (fbTinekaRes.data || []).map(f => ({ ...f, envLabel: 'Tineka' }));
    const fbTerere = (fbTerereRes.data || []).map(f => ({ ...f, envLabel: 'Terere' }));
    setRecentFeedback([...fbOpeke, ...fbTerere].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 20));

    const uxOpeke  = (uxOpekeRes.data  || []).map(r => ({ ...r, envLabel: 'Opeke' }));
    const uxTineka = (uxTinekaRes.data || []).map(r => ({ ...r, envLabel: 'Tineka' }));
    const uxTerere = (uxTerereRes.data || []).map(r => ({ ...r, envLabel: 'Terere' }));
    const uxAll = [...uxOpeke, ...uxTineka, ...uxTerere];
    setUxPulseSummary({
      up:   uxAll.filter(r => r.rating === 'up').length,
      down: uxAll.filter(r => r.rating === 'down').length,
    });
    setUxPulseEntries(uxAll.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));

    const cl = {}, leads = [], marae = [], pipe = [], sn = {};
    for (const row of (notesRes.data || [])) {
      if (row.step_key === 'lost_lead') {
        leads.push({ id: row.marae_name, ...(row.data || {}) });
      } else if (row.step_key === 'custom_marae') {
        marae.push({ prefix: row.marae_name, label: row.data?.label || row.marae_name });
      } else if (row.step_key === 'pipeline') {
        pipe.push({ id: row.marae_name, ...(row.data || {}) });
      } else {
        if (!cl[row.marae_name]) cl[row.marae_name] = {};
        cl[row.marae_name][row.step_key] = row.completed;
        if (row.data?.note) {
          if (!sn[row.marae_name]) sn[row.marae_name] = {};
          sn[row.marae_name][row.step_key] = row.data.note;
        }
      }
    }
    setChecklist(cl);
    setStepNotes(sn);
    setLostLeads(leads);
    setCustomMarae(marae);
    setPipeline(pipe);

    setLoading(false);
  }

  async function toggleStep(maraeName, stepKey, current) {
    const next = !current;
    setChecklist(c => ({ ...c, [maraeName]: { ...c[maraeName], [stepKey]: next } }));
    const existingNote = stepNotes[maraeName]?.[stepKey] || null;
    await supabase.from('founder_notes').upsert(
      { marae_name: maraeName, step_key: stepKey, completed: next, data: existingNote ? { note: existingNote } : null, updated_at: new Date().toISOString() },
      { onConflict: 'marae_name,step_key' }
    );
  }

  async function saveStepNote(maraeName, stepKey, text) {
    setStepNotes(n => ({ ...n, [maraeName]: { ...n[maraeName], [stepKey]: text } }));
    const completed = checklist[maraeName]?.[stepKey] || false;
    await supabase.from('founder_notes').upsert(
      { marae_name: maraeName, step_key: stepKey, completed, data: { note: text }, updated_at: new Date().toISOString() },
      { onConflict: 'marae_name,step_key' }
    );
  }

  async function addMarae() {
    const label = newMaraeName.trim();
    if (!label) return;
    const prefix = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (customMarae.some(m => m.prefix === prefix)) return;
    const entry = { prefix, label };
    setCustomMarae(m => [...m, entry]);
    setNewMaraeName('');
    setAddingMarae(false);
    await supabase.from('founder_notes').upsert(
      { marae_name: prefix, step_key: 'custom_marae', completed: false, data: { label }, updated_at: new Date().toISOString() },
      { onConflict: 'marae_name,step_key' }
    );
  }

  async function deleteMarae(prefix) {
    setCustomMarae(m => m.filter(e => e.prefix !== prefix));
    await supabase.from('founder_notes').delete()
      .eq('marae_name', prefix).eq('step_key', 'custom_marae');
  }

  async function markFeedbackResolved(f) {
    setRecentFeedback(fb => fb.map(row => row.id === f.id ? { ...row, status: 'resolved' } : row));
    const client = f.envLabel === 'Tineka' ? supabaseTineka : f.envLabel === 'Terere' ? supabaseTerere : supabase;
    await client.from('feedback').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', f.id);
  }

  async function addPipelineLead() {
    if (!newPipeline.name.trim()) return;
    const id = `pl_${Date.now()}`;
    const row = { id, ...newPipeline };
    setPipeline(p => [...p, row]);
    setNewPipeline(BLANK_PIPELINE);
    setAddingPipeline(false);
    await supabase.from('founder_notes').insert({
      marae_name: id, step_key: 'pipeline', completed: false,
      data: newPipeline, updated_at: new Date().toISOString(),
    });
  }

  async function updatePipelineLead(id, field, value) {
    setPipeline(p => p.map(r => r.id === id ? { ...r, [field]: value } : r));
    const row = pipeline.find(r => r.id === id);
    if (!row) return;
    const updated = { ...row, [field]: value };
    const { id: _id, ...data } = updated;
    await supabase.from('founder_notes')
      .update({ data, updated_at: new Date().toISOString() })
      .eq('marae_name', id).eq('step_key', 'pipeline');
  }

  async function deletePipelineLead(id) {
    setPipeline(p => p.filter(r => r.id !== id));
    await supabase.from('founder_notes').delete()
      .eq('marae_name', id).eq('step_key', 'pipeline');
  }

  async function addLostLead() {
    if (!newLead.name.trim()) return;
    const id = `ll_${Date.now()}`;
    const row = { id, ...newLead };
    setLostLeads(l => [...l, row]);
    setNewLead(BLANK_LEAD);
    setAddingLead(false);
    await supabase.from('founder_notes').insert({
      marae_name: id, step_key: 'lost_lead', completed: false,
      data: newLead, updated_at: new Date().toISOString(),
    });
  }

  async function deleteLostLead(id) {
    setLostLeads(l => l.filter(r => r.id !== id));
    await supabase.from('founder_notes').delete()
      .eq('marae_name', id).eq('step_key', 'lost_lead');
  }

  async function saveMetrics() {
    const payload = { mrr, signedMarae, shipped, weekFocus, opeke, tineka, terere, manurewa };
    if (metricsId) {
      await supabase.from('founder_metrics')
        .update({ data: payload, updated_at: new Date().toISOString() })
        .eq('id', metricsId);
    } else {
      // First save on a project that never had founder_metrics before --
      // no row to update yet.
      const { data } = await supabase.from('founder_metrics').insert({ data: payload }).select('id').single();
      if (data) setMetricsId(data.id);
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }


  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: TEXT3, fontSize: 14 }}>
        Loading founder data...
      </div>
    );
  }

  const activeUsers = [
    ...loggedInWithin(realTrustees(kpiOpeke, 'opeke'), 7),
    ...loggedInWithin(realTrustees(kpiTerere, 'terere'), 7),
    ...loggedInWithin(realTrustees(kpiManurewa, 'manurewa'), 7),
  ];
  const activeThisWeek = new Set(activeUsers.map(u => (u.email || '').toLowerCase())).size;
  const activeNames = Array.from(new Map(activeUsers.map(u => [(u.email || '').toLowerCase(), u.full_name || u.email || ''])).values())
    .filter(Boolean).sort((x, y) => x.localeCompare(y));

  const fixedSections = [
    { label: 'Opeke Marae',  kpi: kpiOpeke,  prefix: 'opeke',  custom: false },
    // Tineka is the test marae: kept for testing, not shown here (15 Dec 2026).
    { label: 'Terere Marae', kpi: kpiTerere, prefix: 'terere', custom: false },
    { label: 'Manurewa Marae', kpi: kpiManurewa, prefix: 'manurewa', custom: false },
  ];
  const envSections = [
    ...fixedSections,
    ...customMarae.map(m => ({ label: m.label, kpi: null, prefix: m.prefix, custom: true })),
  ];

  const tdStyle = { fontSize: 13, color: TEXT1, padding: '9px 12px 9px 0', borderBottom: `1px solid ${BORDER}`, verticalAlign: 'top' };
  const thStyle = { fontSize: 11, fontWeight: 700, color: TEXT3, textTransform: 'uppercase', letterSpacing: 0.5, padding: '0 12px 10px 0', borderBottom: `1px solid ${BORDER}`, textAlign: 'left' };
  const inStyle = { width: '100%', padding: '6px 8px', border: `1px solid ${BORDER}`, borderRadius: 6, fontSize: 12, color: TEXT1, background: WHITE, outline: 'none', boxSizing: 'border-box' };

  return (
    <div style={{ background: CREAM, minHeight: '100vh', padding: '28px 32px', fontFamily: 'Inter, system-ui, sans-serif' }}>

      {/* ── HEADER ─────────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
        <div>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 24, fontWeight: 700, color: GREEN }}>Founder Dashboard</div>
          <div style={{ fontSize: 13, color: TEXT3, marginTop: 3 }}>MaraeHub · Private view</div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={loadAll} style={{ padding: '8px 16px', border: `1px solid ${BORDER}`, background: WHITE, borderRadius: 8, fontSize: 13, cursor: 'pointer', color: TEXT1 }}>
            Refresh
          </button>
          <button onClick={saveMetrics} style={{ padding: '8px 16px', background: GREEN, color: WHITE, border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            {saved ? 'Saved ✓' : 'Save'}
          </button>
        </div>
      </div>

      {/* ── TOP STAT CARDS ─────────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 }}>
        <Card>
          <div style={{ fontSize: 12, color: TEXT3, marginBottom: 6 }}>MRR</div>
          <div style={{ fontSize: 32, fontWeight: 700, color: mrr > 0 ? GREEN : RED }}>${mrr.toLocaleString()}</div>
          <div style={{ fontSize: 11, color: TEXT3, marginTop: 4 }}>Monthly recurring</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: TEXT3, marginBottom: 6 }}>Signed Marae</div>
          <div style={{ fontSize: 32, fontWeight: 700, color: signedMarae > 0 ? GREEN : RED }}>{signedMarae}</div>
          <div style={{ fontSize: 11, color: TEXT3, marginTop: 4 }}>Signed agreements</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: TEXT3, marginBottom: 6 }}>Active This Week</div>
          <div style={{ fontSize: 32, fontWeight: 700, color: TEXT1 }}>{activeThisWeek}</div>
          <div style={{ fontSize: 11, color: TEXT3, marginTop: 4 }}>Different trustees who had the app open, last 7 days (all marae, not counting your support login)</div>
          {activeNames.length > 0 && (
            <details style={{ marginTop: 8 }} data-testid="active-names">
              <summary style={{ fontSize: 12, color: TEXT3, cursor: 'pointer' }}>Show who ({activeNames.length})</summary>
              <div style={{ fontSize: 12, color: TEXT1, marginTop: 4 }}>{activeNames.join(', ')}</div>
            </details>
          )}
        </Card>
      </div>

      {/* ── MARAEHUB REVENUE ───────────────────────────────────────────── */}
      <Card style={{ marginBottom: 24 }}>
        <SectionTitle>MaraeHub Revenue</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 24 }}>
          <div>
            <FieldInput label="MRR ($)" value={mrr} onChange={setMrr} type="number" placeholder="0" />
            <FieldInput label="Signed Marae" value={signedMarae} onChange={setSignedMarae} type="number" placeholder="0" />
            <FieldInput label="Last Shipped" value={shipped} onChange={setShipped} placeholder="e.g. Workflow automation" />
          </div>
        </div>
      </Card>

      {/* ── TOP AREAS, ALL MARAE TOGETHER ──────────────────────────────── */}
      <Card style={{ marginBottom: 24 }}>
        <SectionTitle>Top 10 areas trustees use (all marae together, last 30 days)</SectionTitle>
        <TopAreasTotal kpis={[kpiOpeke, kpiTerere, kpiManurewa]} />
      </Card>

      {/* ── WHAT TRUSTEES DO MOST, ALL MARAE TOGETHER ──────────────────── */}
      <Card style={{ marginBottom: 24 }}>
        <SectionTitle>What trustees do most (all marae together, last 30 days)</SectionTitle>
        <TopActionsTotal kpis={[kpiOpeke, kpiTerere, kpiManurewa]} />
      </Card>

      {/* ── MARAE STATUS / WEEKLY FOCUS ────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24 }}>
        <Card>
          <SectionTitle>Marae Status</SectionTitle>
          {[
            { label: 'Opeke',    state: opeke,    set: setOpeke },
            { label: 'Terere',   state: terere,   set: setTerere },
            { label: 'Manurewa', state: manurewa, set: setManurewa },
          ].map(({ label, state, set }, i, arr) => {
            const pill = MARAE_PILL[state.status] || { color: TEXT3, bg: CREAM };
            return (
              <div key={label} style={{ marginBottom: i < arr.length - 1 ? 16 : 0, paddingBottom: i < arr.length - 1 ? 16 : 0, borderBottom: i < arr.length - 1 ? `1px solid ${BORDER}` : 'none' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: TEXT1 }}>{label}</span>
                  <select
                    value={state.status}
                    onChange={e => set(s => ({ ...s, status: e.target.value }))}
                    style={{ fontSize: 12, padding: '3px 8px', border: `1px solid ${BORDER}`, borderRadius: 6, background: WHITE, color: TEXT1, cursor: 'pointer' }}
                  >
                    {['Active', 'Trial', 'Interested', 'Cold'].map(o => <option key={o}>{o}</option>)}
                  </select>
                </div>
                <Pill text={state.status} color={pill.color} bg={pill.bg} />
                <input
                  type="text"
                  value={state.note}
                  onChange={e => set(s => ({ ...s, note: e.target.value }))}
                  placeholder="Notes..."
                  style={{ width: '100%', marginTop: 8, padding: '6px 10px', border: `1px solid ${BORDER}`, borderRadius: 7, fontSize: 12, color: TEXT1, background: WHITE, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
            );
          })}
        </Card>

        <Card>
          <SectionTitle>Weekly Focus</SectionTitle>
          <FieldInput label="Ship this week"    value={weekFocus.ship}    onChange={v => setWeekFocus(f => ({ ...f, ship: v }))}    placeholder="What to ship" />
          <FieldInput label="Contact this week" value={weekFocus.contact} onChange={v => setWeekFocus(f => ({ ...f, contact: v }))} placeholder="Who to contact" />
          <FieldInput label="Fix this week"     value={weekFocus.fix}     onChange={v => setWeekFocus(f => ({ ...f, fix: v }))}     placeholder="What to fix" />
        </Card>
      </div>

      {/* ── RECENT FEEDBACK ────────────────────────────────────────────── */}
      <Card style={{ marginBottom: 24 }}>
        <SectionTitle>Recent Feedback</SectionTitle>
        {(uxPulseSummary.up > 0 || uxPulseSummary.down > 0) && (
          <div style={{ marginBottom: 14 }}>
            <button
              onClick={() => setShowUxPulseDetail(s => !s)}
              style={{ width: '100%', textAlign: 'left', fontSize: 13, color: TEXT1, padding: '8px 12px', background: CREAM, borderRadius: 8, border: `1px solid ${BORDER}`, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'inherit' }}
            >
              <span>🎯 App ease-of-use (this month): {uxPulseSummary.up} 👍 / {uxPulseSummary.down} 👎</span>
              <span style={{ color: TEXT3 }}>{showUxPulseDetail ? '▲' : '▼'}</span>
            </button>
            {showUxPulseDetail && (
              <div style={{ padding: '10px 12px', background: CREAM, borderRadius: 8, marginTop: 6, border: `1px solid ${BORDER}` }}>
                {uxPulseEntries.map((r, i) => (
                  <div key={i} style={{ padding: '6px 0', borderBottom: i < uxPulseEntries.length - 1 ? `1px solid ${BORDER}` : 'none' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: TEXT1 }}>{r.rating === 'up' ? '👍' : '👎'} {r.envLabel}</span>
                      <span style={{ fontSize: 11, color: TEXT3 }}>{new Date(r.created_at).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div style={{ fontSize: 12, color: r.message ? TEXT1 : TEXT3, fontStyle: r.message ? 'normal' : 'italic' }}>{r.message || 'No comment left'}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {recentFeedback.length === 0 ? (
          <div style={{ fontSize: 13, color: TEXT3 }}>No feedback submitted yet.</div>
        ) : (
          recentFeedback.map((f, i) => {
            const icon = f.type === 'bug' ? '🐛' : f.type === 'suggestion' ? '💡' : f.type === 'question' ? '❓' : '🌟';
            const actionable = f.type !== 'compliment';
            const resolved = f.status === 'resolved';
            return (
              <div key={f.id} style={{ padding: '10px 0', borderBottom: i < recentFeedback.length - 1 ? `1px solid ${BORDER}` : 'none', opacity: resolved ? 0.6 : 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: TEXT1 }}>{icon} {f.user_name || f.user_email || 'Unknown'} · {f.envLabel}</span>
                  <span style={{ fontSize: 11, color: TEXT3 }}>{new Date(f.created_at).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div style={{ fontSize: 13, color: TEXT1, marginBottom: actionable ? 6 : 0 }}>{f.message}</div>
                {actionable && (
                  resolved
                    ? <span style={{ fontSize: 11, color: TEXT3 }}>✓ Addressed</span>
                    : (
                      <button
                        onClick={() => markFeedbackResolved(f)}
                        style={{ background: 'none', border: `1px solid ${BORDER}`, borderRadius: 6, padding: '3px 10px', fontSize: 11, color: TEXT1, cursor: 'pointer' }}>
                        Mark Addressed
                      </button>
                    )
                )}
              </div>
            );
          })
        )}
      </Card>

      {/* ── PER-ENVIRONMENT CARDS ──────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 16 }}>
        {envSections.map(({ label, kpi, prefix, custom, noKpi }) => (
          <Card key={prefix}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 2 }}>
              <SectionTitle style={{ flex: 1 }}>🏛️ {label}</SectionTitle>
              {custom && (
                <button
                  onClick={() => deleteMarae(prefix)}
                  style={{ background: 'none', border: 'none', color: TEXT3, fontSize: 16, cursor: 'pointer', lineHeight: 1, padding: '0 0 0 8px', marginTop: -2 }}
                  title="Remove marae"
                >×</button>
              )}
            </div>

            {/* KPI block — fixed marae only */}
            {!custom && (
              kpi === null ? (
                <div style={{ fontSize: 13, color: TEXT3, marginBottom: 16 }}>
                  Not configured — check the API connection for this project.
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12, paddingBottom: 12, borderBottom: `1px solid ${BORDER}` }}>
                    {[
                      { label: 'Trustees',    value: realTrustees(kpi, prefix).length },
                      {
                        label: 'Active (30d)',
                        value: `${loggedInWithin(realTrustees(kpi, prefix), 30).length} of ${realTrustees(kpi, prefix).length}`,
                        raw: loggedInWithin(realTrustees(kpi, prefix), 30).length,
                      },
                      { label: 'Bookings',    value: kpi.bookings },
                      { label: 'Assets',      value: kpi.assets },
                    ].map(({ label: kLabel, value, raw }) => (
                      <div key={kLabel} style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: raw !== undefined ? 18 : 22, fontWeight: 700, color: (raw !== undefined ? raw : value) > 0 ? GREEN : TEXT3 }}>{value}</div>
                        <div style={{ fontSize: 10, color: TEXT3, marginTop: 2 }}>{kLabel}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 20, paddingBottom: 16, borderBottom: `1px solid ${BORDER}` }}>
                    {[
                      { label: 'Meetings',    value: kpi.meetings },
                      { label: 'Resolutions', value: kpi.resolutions },
                      { label: 'Documents',   value: kpi.documents },
                      {
                        label: 'Compliance',
                        value: kpi.compliance > 0 ? `${kpi.complianceDone}/${kpi.compliance}` : '—',
                        raw: kpi.complianceDone,
                      },
                    ].map(({ label: kLabel, value, raw }) => (
                      <div key={kLabel} style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: raw !== undefined ? 18 : 22, fontWeight: 700, color: (raw !== undefined ? raw : value) > 0 ? GREEN : TEXT3 }}>{value}</div>
                        <div style={{ fontSize: 10, color: TEXT3, marginTop: 2 }}>{kLabel}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, color: TEXT3, marginBottom: 12 }}>
                    AI used by trustees (30d): {kpi.aiUses === null ? 'not tracked yet' : kpi.aiUses}
                    {' · '}Booking reminder emails sent (30d): {kpi.remindersSent === null ? 'not tracked yet' : kpi.remindersSent}
                  </div>
                  <IsItHelpingCard data={kpi.isItHelping} deviceErrors={kpi.deviceErrors} />
                  <AreaUsagePanel usage={kpi.areaUsage} />
                  {kpi.trusteesError ? (
                    <div style={{ fontSize: 13, color: RED, marginBottom: 16 }}>⚠️ Could not load trustee login activity: {kpi.trusteesError}</div>
                  ) : kpi.trustees.length === 0 ? (
                    <div style={{ fontSize: 13, color: TEXT3, marginBottom: 16 }}>No trustees found.</div>
                  ) : (
                    <div style={{ marginBottom: 4 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr 1.6fr', paddingBottom: 8, marginBottom: 4, borderBottom: `1px solid ${BORDER}` }}>
                        {['Name', 'Email', 'Last seen', 'Did (30d)'].map(h => (
                          <span key={h} style={{ fontSize: 10, fontWeight: 700, color: TEXT3, textTransform: 'uppercase', letterSpacing: 0.5 }}>{h}</span>
                        ))}
                      </div>
                      {kpi.trustees.slice(0, 10).map(u => {
                        const now  = new Date();
                        const seenAt = u.last_seen_at || u.last_sign_in_at;
                        const last = seenAt ? new Date(seenAt) : null;
                        const days = last ? Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(last.getFullYear(), last.getMonth(), last.getDate())) / (1000 * 60 * 60 * 24)) : null;
                        const hasDate = 'last_sign_in_at' in u;
                        const color = !hasDate ? TEXT3 : days === null ? TEXT3 : days <= 7 ? GREEN : days <= 30 ? AMBER : RED;
                        const dateLabel = !hasDate ? 'not available'
                          : last ? last.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never';
                        const ago = !hasDate || days === null ? '' : days === 0 ? ' (today)' : ` (${days}d ago)`;
                        return (
                          <div key={u.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr 1.6fr', padding: '9px 0', borderBottom: `1px solid ${BORDER}` }}>
                            <span style={{ fontSize: 12, color: TEXT1, fontWeight: 500 }}>{u.full_name || '—'}</span>
                            <span style={{ fontSize: 11, color: TEXT3 }}>{u.email}</span>
                            <span style={{ fontSize: 12, fontWeight: 600, color }}>{dateLabel}{ago}</span>
                            <span style={{ fontSize: 11, color: TEXT1 }}>{describeActivity(kpi.activity, u.email)}</span>
                          </div>
                        );
                      })}
                      {kpi.trustees.length > 10 && (
                        <div style={{ fontSize: 11, color: TEXT3, fontStyle: 'italic', paddingTop: 10 }}>
                          {kpi.trustees.length - 10} more trustees — view all in Supabase
                        </div>
                      )}
                    </div>
                  )}
                </>
              )
            )}

            {/* Custom marae label */}
            {custom && (
              <div style={{ fontSize: 12, color: TEXT3, marginBottom: 4 }}>Prospect marae — no live environment yet.</div>
            )}

            {/* Trial dates + checklist — always */}
            <MaraeDatesAndChecklist
              prefix={prefix}
              checklist={checklist}
              trialDates={trialDates}
              setTrialDate={setTrialDate}
              openStepNote={openStepNote}
              setOpenStepNote={setOpenStepNote}
              stepNotes={stepNotes}
              saveStepNote={saveStepNote}
              toggleStep={toggleStep}
            />
          </Card>
        ))}

        {/* Add New Marae card / button */}
        {addingMarae ? (
          <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: 120 }}>
            <div style={{ fontSize: 12, color: TEXT3, marginBottom: 8 }}>Marae name</div>
            <input
              autoFocus
              value={newMaraeName}
              onChange={e => setNewMaraeName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addMarae(); if (e.key === 'Escape') { setAddingMarae(false); setNewMaraeName(''); } }}
              placeholder="e.g. Ngāti Hine"
              style={{ ...inStyle, marginBottom: 12, fontSize: 13 }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={addMarae} style={{ flex: 1, padding: '8px', background: GREEN, color: WHITE, border: 'none', borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Add
              </button>
              <button onClick={() => { setAddingMarae(false); setNewMaraeName(''); }} style={{ padding: '8px 14px', border: `1px solid ${BORDER}`, background: WHITE, borderRadius: 7, fontSize: 13, cursor: 'pointer', color: TEXT3 }}>
                Cancel
              </button>
            </div>
          </Card>
        ) : (
          <button
            onClick={() => setAddingMarae(true)}
            style={{ border: `2px dashed ${BORDER}`, borderRadius: 12, background: 'transparent', cursor: 'pointer', color: TEXT3, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 120, transition: 'border-color 0.15s' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = GREEN}
            onMouseLeave={e => e.currentTarget.style.borderColor = BORDER}
          >
            <span style={{ fontSize: 20, fontWeight: 300, lineHeight: 1 }}>+</span>
            <span>Add New Marae</span>
          </button>
        )}
      </div>

      {/* ── PIPELINE ───────────────────────────────────────────────────── */}
      <Card style={{ marginTop: 8, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <SectionTitle style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>Pipeline</SectionTitle>
          {!addingPipeline && (
            <button
              onClick={() => setAddingPipeline(true)}
              style={{ padding: '6px 14px', background: GREEN, color: WHITE, border: 'none', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              + Add Lead
            </button>
          )}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {['Marae', 'Contact', 'Status', 'Next Action', 'Next Action Date', '', ''].map((h, i) => (
                <th key={i} style={thStyle}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pipeline.length === 0 && !addingPipeline && (
              <tr>
                <td colSpan={7} style={{ ...tdStyle, color: TEXT3, fontStyle: 'italic' }}>No leads in pipeline.</td>
              </tr>
            )}
            {pipeline.map(row => {
              const statusColor = row.status === 'Warm' ? AMBER : row.status === 'Meeting Booked' ? GREEN : row.status === 'Cold' ? TEXT3 : '#4A6FA5';
              const notesOpen   = openNotesId === row.id;
              const hasNotes    = !!(row.notes && row.notes.trim());
              return (
                <React.Fragment key={row.id}>
                  <tr>
                    <td style={{ ...tdStyle, fontWeight: 500 }}>
                      <input
                        value={row.name || ''}
                        onChange={e => updatePipelineLead(row.id, 'name', e.target.value)}
                        style={{ ...inStyle, fontWeight: 500 }}
                      />
                    </td>
                    <td style={tdStyle}>
                      <input
                        value={row.contact || ''}
                        onChange={e => updatePipelineLead(row.id, 'contact', e.target.value)}
                        style={inStyle}
                      />
                    </td>
                    <td style={tdStyle}>
                      <select
                        value={row.status || 'Warm'}
                        onChange={e => updatePipelineLead(row.id, 'status', e.target.value)}
                        style={{ ...inStyle, color: statusColor, fontWeight: 600 }}
                      >
                        {PIPELINE_STATUSES.map(s => <option key={s}>{s}</option>)}
                      </select>
                    </td>
                    <td style={tdStyle}>
                      <input
                        value={row.next_action || ''}
                        onChange={e => updatePipelineLead(row.id, 'next_action', e.target.value)}
                        style={inStyle}
                      />
                    </td>
                    <td style={tdStyle}>
                      <input
                        type="date"
                        value={row.next_action_date || ''}
                        onChange={e => updatePipelineLead(row.id, 'next_action_date', e.target.value)}
                        style={inStyle}
                      />
                    </td>
                    <td style={{ ...tdStyle, width: 32, textAlign: 'center' }}>
                      <button
                        onClick={() => setOpenNotesId(notesOpen ? null : row.id)}
                        title={hasNotes ? 'View notes' : 'Add notes'}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 15, lineHeight: 1, position: 'relative', display: 'inline-block' }}
                      >
                        💬
                        {hasNotes && (
                          <span style={{ position: 'absolute', top: -1, right: -3, width: 7, height: 7, background: GREEN, borderRadius: '50%', border: '1.5px solid white' }} />
                        )}
                      </button>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', width: 28 }}>
                      <button
                        onClick={() => deletePipelineLead(row.id)}
                        style={{ background: 'none', border: 'none', color: TEXT3, fontSize: 16, cursor: 'pointer', lineHeight: 1, padding: 0 }}
                        title="Delete"
                      >×</button>
                    </td>
                  </tr>
                  {notesOpen && (
                    <tr>
                      <td colSpan={7} style={{ padding: '4px 0 14px', borderBottom: `1px solid ${BORDER}` }}>
                        <textarea
                          autoFocus
                          value={row.notes || ''}
                          onChange={e => updatePipelineLead(row.id, 'notes', e.target.value)}
                          placeholder="Add notes or updates for this lead..."
                          rows={3}
                          style={{ width: '100%', padding: '8px 10px', border: `1px solid ${BORDER}`, borderRadius: 7, fontSize: 12, color: TEXT1, background: CREAM, outline: 'none', resize: 'vertical', boxSizing: 'border-box', fontFamily: 'inherit', lineHeight: 1.5 }}
                        />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}

            {/* Inline add row */}
            {addingPipeline && (
              <tr>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input autoFocus value={newPipeline.name} onChange={e => setNewPipeline(p => ({ ...p, name: e.target.value }))} placeholder="Marae name" style={inStyle} />
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input value={newPipeline.contact} onChange={e => setNewPipeline(p => ({ ...p, contact: e.target.value }))} placeholder="Contact name" style={inStyle} />
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <select value={newPipeline.status} onChange={e => setNewPipeline(p => ({ ...p, status: e.target.value }))} style={inStyle}>
                    {PIPELINE_STATUSES.map(s => <option key={s}>{s}</option>)}
                  </select>
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input value={newPipeline.next_action} onChange={e => setNewPipeline(p => ({ ...p, next_action: e.target.value }))} placeholder="Next action" style={inStyle} />
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input type="date" value={newPipeline.next_action_date} onChange={e => setNewPipeline(p => ({ ...p, next_action_date: e.target.value }))} style={inStyle} onKeyDown={e => e.key === 'Enter' && addPipelineLead()} />
                </td>
                <td style={{ ...tdStyle, verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button onClick={addPipelineLead} style={{ padding: '5px 10px', background: GREEN, color: WHITE, border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Save</button>
                    <button onClick={() => { setAddingPipeline(false); setNewPipeline(BLANK_PIPELINE); }} style={{ padding: '5px 10px', border: `1px solid ${BORDER}`, background: WHITE, borderRadius: 6, fontSize: 12, cursor: 'pointer', color: TEXT3 }}>Cancel</button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {/* ── LOST LEADS ─────────────────────────────────────────────────── */}
      <Card style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <SectionTitle style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>Lost Leads</SectionTitle>
          {!addingLead && (
            <button
              onClick={() => setAddingLead(true)}
              style={{ padding: '6px 14px', background: GREEN, color: WHITE, border: 'none', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              + Add
            </button>
          )}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {['Marae', 'Date', 'Reason Declined', 'Lesson Learned', ''].map(h => (
                <th key={h} style={thStyle}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lostLeads.length === 0 && !addingLead && (
              <tr>
                <td colSpan={5} style={{ ...tdStyle, color: TEXT3, fontStyle: 'italic' }}>No lost leads recorded.</td>
              </tr>
            )}
            {lostLeads.map(row => (
              <tr key={row.id}>
                <td style={{ ...tdStyle, fontWeight: 500 }}>{row.name}</td>
                <td style={{ ...tdStyle, color: TEXT3, whiteSpace: 'nowrap' }}>{row.date || '—'}</td>
                <td style={tdStyle}>{row.reason}</td>
                <td style={tdStyle}>{row.lesson}</td>
                <td style={{ ...tdStyle, textAlign: 'right', width: 32 }}>
                  <button
                    onClick={() => deleteLostLead(row.id)}
                    style={{ background: 'none', border: 'none', color: TEXT3, fontSize: 16, cursor: 'pointer', lineHeight: 1, padding: 0 }}
                    title="Delete"
                  >×</button>
                </td>
              </tr>
            ))}

            {/* Inline add row */}
            {addingLead && (
              <tr>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input autoFocus value={newLead.name} onChange={e => setNewLead(l => ({ ...l, name: e.target.value }))} placeholder="Marae name" style={inStyle} />
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input type="date" value={newLead.date} onChange={e => setNewLead(l => ({ ...l, date: e.target.value }))} style={inStyle} />
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input value={newLead.reason} onChange={e => setNewLead(l => ({ ...l, reason: e.target.value }))} placeholder="Why they said no" style={inStyle} />
                </td>
                <td style={{ ...tdStyle, paddingRight: 8 }}>
                  <input value={newLead.lesson} onChange={e => setNewLead(l => ({ ...l, lesson: e.target.value }))} placeholder="What to do differently" style={inStyle} onKeyDown={e => e.key === 'Enter' && addLostLead()} />
                </td>
                <td style={{ ...tdStyle, verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button onClick={addLostLead} style={{ padding: '5px 10px', background: GREEN, color: WHITE, border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Save</button>
                    <button onClick={() => { setAddingLead(false); setNewLead(BLANK_LEAD); }} style={{ padding: '5px 10px', border: `1px solid ${BORDER}`, background: WHITE, borderRadius: 6, fontSize: 12, cursor: 'pointer', color: TEXT3 }}>Cancel</button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {/* ── FOOTER ─────────────────────────────────────────────────────── */}
      <div style={{ marginTop: 24, textAlign: 'center', fontSize: 11, color: TEXT3 }}>
        MaraeHub Founder View · Private · {new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}
      </div>

    </div>
  );
}
