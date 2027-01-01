// OurMarae.js — "Our Marae" trustee reference page
// Shows: team, tools, upcoming meetings, and pointers to Minutes and Documents (one home for each fact)
// Tested on Terere first — designed to work for every marae instance.

import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import OrgChart from './OrgChart';
import { summariseMaintenance } from '../lib/maintenanceSummary';
import { formatDay } from '../lib/complianceEvidence';
import ComplianceTracker from './ComplianceTracker';
import RoleNotes from './RoleNotes';
import { pickYoursToDo } from '../lib/yoursToDo';

// Maintenance and compliance summary card. Switched on per app with REACT_APP_OUR_MARAE_COMPLIANCE_CARD=on.
const COMPLIANCE_CARD = process.env.REACT_APP_OUR_MARAE_COMPLIANCE_CARD === 'on';
const SCHEDULE_NAME = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';

// "Yours to do": the few jobs and compliance items that have this trustee as the owner.
// Switched on per app with REACT_APP_YOURS_TO_DO=on (test app first). Read only.
const YOURS_TO_DO_ON = process.env.REACT_APP_YOURS_TO_DO === 'on';

// Role notes and handover pack. Switched on per app with REACT_APP_ROLE_NOTES=on.
const ROLE_NOTES_ON = process.env.REACT_APP_ROLE_NOTES === 'on';

const TEAL = 'var(--brand)';

const SECTION = ({ icon, title, children }) => (
  <div style={{ marginBottom: 28 }}>
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10,
      borderBottom: `2px solid ${TEAL}`, paddingBottom: 8, marginBottom: 16,
    }}>
      <span style={{ fontSize: 20 }}>{icon}</span>
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: TEAL }}>{title}</h2>
    </div>
    {children}
  </div>
);

const CARD = ({ children, style }) => (
  <div style={{
    background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10,
    padding: '14px 18px', marginBottom: 10, boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
    ...style,
  }}>
    {children}
  </div>
);

const PILL = ({ label, color, bg }) => (
  <span style={{
    fontSize: 11, fontWeight: 600, padding: '2px 10px', borderRadius: 20,
    background: bg || '#e8f4ef', color: color || '#1a4a3a', whiteSpace: 'nowrap',
  }}>{label}</span>
);

const ALL_TOOLS = {
  maraehub:    { emoji: '✅', name: 'MaraeHub',       job: 'Compliance & Governance',   who: 'Secretary',              notFor: 'Bookings',              textColor: '#1a4a3a' },
  marae_online:{ emoji: '📅', name: 'Marae Online',   job: 'Bookings & Hire',            who: 'Bookings Coordinator',   notFor: 'Compliance, minutes',   textColor: '#1a4a8a' },
  board_pro:   { emoji: '📋', name: 'Board Pro',       job: 'Meeting Minutes & Reports',  who: 'Secretary',              notFor: 'Compliance, bookings',  textColor: '#6b42a8' },
  teams:       { emoji: '💬', name: 'Microsoft Teams', job: 'Day-to-Day Communication',   who: 'All Trustees',           notFor: 'Official records',      textColor: '#7a4f00' },
  sharepoint:  { emoji: '📁', name: 'SharePoint',      job: 'Document Storage',           who: 'Secretary',              notFor: 'Chat, compliance',      textColor: '#a63020' },
  xero:        { emoji: '💰', name: 'Xero',            job: 'Accounting & Invoicing',     who: 'Treasurer',              notFor: 'Compliance, bookings',  textColor: '#1a6a4a' },
  outlook:     { emoji: '📧', name: 'Outlook',         job: 'Shared Email',               who: 'Secretary',              notFor: 'Task tracking',         textColor: '#1a4a8a' },
};

const ENTITY_TYPE_LABELS = {
  incorporated_society: 'Incorporated Society',
  charitable_trust: 'Charitable Trust',
  land_trust: 'Land Trust',
  trading_trust: 'Trading Trust',
  other: 'Entity',
};

const ROLE_COLORS = {
  'admin':     { label: 'Admin',     bg: '#e8f4ef', color: '#1a4a3a' },
  'trustee':   { label: 'Trustee',   bg: '#e8eef8', color: '#1a4a8a' },
  'community': { label: 'Community', bg: '#f0ecf8', color: '#6b42a8' },
};

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
}

function isUpcoming(dateStr) {
  if (!dateStr) return false;
  return new Date(dateStr) >= new Date(new Date().toDateString());
}

export default function OurMarae({ isAdmin, onNavigate, myName }) {
  const [profiles, setProfiles] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showChart, setShowChart] = useState(!ROLE_NOTES_ON);

  const [maraeName, setMaraeName] = useState('Our Marae');
  const [entities, setEntities] = useState([]);
  const [contacts, setContacts] = useState({});   // advisors only: accountant, lawyer
  const [maraePhone, setMaraePhone] = useState('');
  const [maraeEmail, setMaraeEmail] = useState('');
  const [maraeLocation, setMaraeLocation] = useState('');
  const [toolsConfig, setToolsConfig] = useState([]);
  const [subCommittees, setSubCommittees] = useState([]);
  const [customTools, setCustomTools] = useState([]);
  const [complianceItems, setComplianceItems] = useState(null);

  useEffect(() => {
    if (!COMPLIANCE_CARD) return;
    supabase.from('compliance_items').select('name, due_date, last_checked_date, not_applicable_at')
      .then(({ data }) => setComplianceItems(data || []));
  }, []);

  const [mine, setMine] = useState(null);
  useEffect(() => {
    if (!YOURS_TO_DO_ON || !myName) return;
    let cancelled = false;
    Promise.all([
      supabase.from('tasks').select('title, due_date, status, assigned_to, parent_task_id, workflow_instance_id').neq('status', 'completed').neq('status', 'cancelled'),
      supabase.from('compliance_items').select('name, due_date, last_checked_date, not_applicable_at, responsible_name'),
    ]).then(([t, c]) => {
      if (cancelled || t.error || c.error) return;
      setMine(pickYoursToDo({ tasks: t.data, complianceItems: c.data, myName }));
    });
    return () => { cancelled = true; };
  }, [myName]);

  useEffect(() => {
    async function load() {
      const [{ data: prof }, { data: meet }, { data: docs }, { data: settings }] = await Promise.all([
        supabase.from('profiles').select('full_name, role, email, title').neq('role', 'community').order('role'),
        supabase.from('meetings').select('id, title, meeting_date, meeting_type, chairperson, secretary, attendees, apologies, minutes').order('meeting_date', { ascending: false }),
        supabase.from('documents').select('id, title, category, file_url, file_name, notes, created_at').is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('marae_settings').select('*').limit(1).single(),
      ]);
      // System accounts (e.g. support-admin@maraehub.local) are not people; keep them off the team list and chart.
      setProfiles((prof || []).filter(p => !/@maraehub\.local$/i.test(p.email || '')));
      setMeetings(meet || []);
      setDocuments(docs || []);
      if (settings?.marae_name) setMaraeName(settings.marae_name);
      if (settings?.entities) setEntities(settings.entities || []);
      if (settings?.contacts) setContacts(settings.contacts || {});
      if (settings?.phone) setMaraePhone(settings.phone);
      if (settings?.email) setMaraeEmail(settings.email);
      if (settings?.location) setMaraeLocation(settings.location);
      if (settings?.tools_config) setToolsConfig(settings.tools_config || []);
      if (settings?.sub_committees) setSubCommittees(settings.sub_committees || []);
      if (settings?.custom_tools) setCustomTools(settings.custom_tools || []);
      setLoading(false);
    }
    load();
  }, []);

  const upcoming = meetings.filter(m => isUpcoming(m.meeting_date)).sort((a, b) => new Date(a.meeting_date) - new Date(b.meeting_date));
  const past = meetings.filter(m => !isUpcoming(m.meeting_date)).slice(0, 3);

  if (loading) return (
    <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>
      Loading {maraeName}…
    </div>
  );

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '24px 16px' }}>

      {/* Header */}
      <div style={{ marginBottom: 28, padding: '20px 24px', background: TEAL, borderRadius: 12, color: '#fff' }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>🏛️ {maraeName}</h1>
        <p style={{ margin: '6px 0 0', opacity: 0.85, fontSize: 14 }}>
          Your trustee reference page — team, tools, meetings and documents.
        </p>
        {isAdmin && (
          <p style={{ margin: '8px 0 0', opacity: 0.7, fontSize: 12 }}>
            ✏️ Admin: update this page in <strong>Settings → Marae Profile</strong>
          </p>
        )}
      </div>

      {/* YOURS TO DO */}
      {YOURS_TO_DO_ON && mine && (
        <SECTION icon="✅" title="Yours to do">
          <CARD>
            {mine.items.length === 0 ? (
              <div style={{ fontSize: 15, color: '#1a4a3a', fontWeight: 600 }}>All clear. Nothing is waiting on you.</div>
            ) : (
              <>
                {mine.items.map((it, i) => (
                  <div key={it.kind + it.name + i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: i ? '1px solid #eef0ee' : 'none' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>{it.name}</div>
                      <div style={{ fontSize: 13, color: it.overdue ? '#d9534f' : '#555', fontWeight: it.overdue ? 700 : 500 }}>
                        {it.due_date ? (it.overdue ? 'Overdue, was due ' : 'Due ') + formatDay(it.due_date) : 'No date yet'}
                      </div>
                    </div>
                    {onNavigate && (
                      <button type="button" className="btn" style={{ minHeight: 40, flexShrink: 0 }}
                        onClick={() => (it.kind === 'compliance' ? onNavigate('compliance', { search: it.name }) : onNavigate('tasks'))}>
                        Open
                      </button>
                    )}
                  </div>
                ))}
                {mine.total > mine.items.length && (
                  <div style={{ fontSize: 13, color: '#555', marginTop: 6 }}>And {mine.total - mine.items.length} more.</div>
                )}
              </>
            )}
          </CARD>
        </SECTION>
      )}

      {/* MAINTENANCE AND COMPLIANCE AT A GLANCE */}
      {COMPLIANCE_CARD && complianceItems && complianceItems.length > 0 && (() => {
        const { counts, next } = summariseMaintenance(complianceItems);
        const cell = (n, label, color) => (
          <div style={{ flex: '1 1 110px', textAlign: 'center', padding: '10px 6px', background: '#f8faf9', borderRadius: 8 }}>
            <div style={{ fontSize: 24, fontWeight: 800, color }}>{n}</div>
            <div style={{ fontSize: 13, color: '#555' }}>{label}</div>
          </div>
        );
        return (
          <SECTION icon="🔧" title="Maintenance and Compliance">
            <CARD>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {cell(counts.current, 'Current', '#2e7d52')}
                {cell(counts.dueSoon, 'Due soon', '#c8902a')}
                {cell(counts.overdue, 'Overdue', '#d9534f')}
                {cell(counts.notRecorded, 'Nothing recorded yet', '#777')}
              </div>
              {next.length > 0 && (
                <div style={{ fontSize: 14, marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>Next to look at</div>
                  {next.map(n => (
                    <div key={n.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
                      <span>{n.name}</span>
                      <span style={{ whiteSpace: 'nowrap', color: n.status === 'overdue' ? '#d9534f' : '#555', fontWeight: n.status === 'overdue' ? 700 : 500 }}>
                        {n.status === 'overdue' ? 'Overdue, was due ' : 'Due '}{formatDay(n.due_date)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {onNavigate && (
                <button type="button" onClick={() => onNavigate('compliance')}
                  style={{ fontSize: 14, fontWeight: 600, color: TEAL, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  {SCHEDULE_NAME === 'Compliance' ? 'See what was done and when, and what is next due →' : 'Open the ' + SCHEDULE_NAME + ' →'}
                </button>
              )}
            </CARD>
          </SECTION>
        );
      })()}

      {/* ORG CHART */}
      <SECTION icon="🗂️" title="Organisational Structure">
        {ROLE_NOTES_ON && (
          <p style={{ fontSize: 14, color: 'var(--text3)', margin: '0 0 10px' }}>
            The same people are listed under Our Team.{' '}
            <button type="button" className="btn-secondary" onClick={() => setShowChart(v => !v)}>{showChart ? 'Hide chart' : 'Show chart'}</button>
          </p>
        )}
        {showChart && (
          <OrgChart
            maraeName={maraeName}
            entities={entities}
            subCommittees={subCommittees}
            trustees={profiles}
          />
        )}
      </SECTION>

      {/* OUR TEAM */}
      <SECTION icon="👥" title="Our Team">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
          {profiles.length === 0 && <p style={{ color: 'var(--text2)', fontSize: 14 }}>No trustees found.</p>}
          {profiles.map((p, i) => {
            const rc = ROLE_COLORS[p.role] || ROLE_COLORS.trustee;
            return (
              <CARD key={i}>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 2 }}>{p.full_name || '—'}</div>
                {p.title && (
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--brand)', marginBottom: 4 }}>{p.title}</div>
                )}
                {!p.title && <PILL label={rc.label} bg={rc.bg} color={rc.color} />}
                {p.email && (
                  <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 6, wordBreak: 'break-all' }}>
                    {p.email}
                  </div>
                )}
              </CARD>
            );
          })}
        </div>
      </SECTION>

      {/* ENTITIES */}
      {entities.length > 0 && (
        <SECTION icon="🏛️" title="Our Legal Entities">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
            {entities.map((ent, i) => (
              <CARD key={i}>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 2 }}>{ent.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 8 }}>{ENTITY_TYPE_LABELS[ent.type] || ent.type}</div>
                {ent.reg_number && <div style={{ fontSize: 12, marginBottom: 2 }}>📄 Reg: <strong>{ent.reg_number}</strong></div>}
                {ent.charities_number && <div style={{ fontSize: 12 }}>💛 Charities: <strong>{ent.charities_number}</strong></div>}
              </CARD>
            ))}
          </div>
        </SECTION>
      )}

      {/* KEY CONTACTS — built from single sources; no duplicate storage */}
      {(() => {
        const hasAny = maraePhone || maraeEmail || maraeLocation || contacts.accountant || contacts.lawyer;
        if (!hasAny) return null;
        return (
          <SECTION icon="📞" title="Key Contacts">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
              {maraePhone    && <CARD><div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 2 }}>Main Phone</div><div style={{ fontSize: 13, fontWeight: 600 }}>{maraePhone}</div></CARD>}
              {maraeEmail    && <CARD><div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 2 }}>General Email</div><div style={{ fontSize: 13, fontWeight: 600, wordBreak: 'break-all' }}>{maraeEmail}</div></CARD>}
              {maraeLocation && <CARD><div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 2 }}>Location</div><div style={{ fontSize: 13, fontWeight: 600 }}>{maraeLocation}</div></CARD>}
              {contacts.accountant && <CARD><div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 2 }}>Accountant</div><div style={{ fontSize: 13, fontWeight: 600 }}>{contacts.accountant}</div></CARD>}
              {contacts.lawyer     && <CARD><div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 2 }}>Lawyer</div><div style={{ fontSize: 13, fontWeight: 600 }}>{contacts.lawyer}</div></CARD>}
            </div>
          </SECTION>
        );
      })()}

      {/* ROLE NOTES — switched on per app with REACT_APP_ROLE_NOTES=on (test app first) */}
      {ROLE_NOTES_ON && (
        <SECTION icon="📝" title="Role notes">
          <RoleNotes isAdmin={isAdmin} />
        </SECTION>
      )}

      {/* OUR TOOLS — hidden from non-admins until the marae has set some up */}
      {(isAdmin || toolsConfig.length > 0 || customTools.length > 0) && (
      <SECTION icon="🛠️" title="Our Digital Tools — Right Tool, Right Job">
        {toolsConfig.length === 0 && customTools.length === 0 ? (
          <CARD><p style={{ margin: 0, color: 'var(--text2)', fontSize: 14 }}>No tools configured yet — Admin can set this up in Settings → Marae Profile.</p></CARD>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
            {toolsConfig.map(key => {
              const t = ALL_TOOLS[key]; if (!t) return null;
              return (
                <CARD key={key} style={{ borderTop: `4px solid ${t.textColor}` }}>
                  <div style={{ fontSize: 20, marginBottom: 6 }}>{t.emoji}</div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: t.textColor, marginBottom: 2 }}>{t.name}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{t.job}</div>
                  <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 6 }}>Managed by: <strong>{t.who}</strong></div>
                  <div style={{ fontSize: 11, color: '#a63020' }}>✗ Not for: {t.notFor}</div>
                </CARD>
              );
            })}
            {customTools.filter(ct => ct.name).map((ct, i) => (
              <CARD key={`custom-${i}`} style={{ borderTop: '4px solid #64748b' }}>
                <div style={{ fontSize: 20, marginBottom: 6 }}>🔧</div>
                <div style={{ fontWeight: 700, fontSize: 15, color: '#334155', marginBottom: 2 }}>{ct.name}</div>
                {ct.job && <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{ct.job}</div>}
                {ct.who && <div style={{ fontSize: 12, color: 'var(--text2)' }}>Managed by: <strong>{ct.who}</strong></div>}
              </CARD>
            ))}
          </div>
        )}
      </SECTION>
      )}

      {/* UPCOMING MEETINGS */}
      <SECTION icon="📅" title="Upcoming Meetings">
        {upcoming.length === 0 ? (
          <CARD><p style={{ margin: 0, color: 'var(--text2)', fontSize: 14 }}>No upcoming meetings recorded. Add them in the Minutes section.</p></CARD>
        ) : (
          upcoming.map((m, i) => (
            <CARD key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{m.title}</div>
                <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 2 }}>{formatDate(m.meeting_date)}</div>
              </div>
              <PILL label={m.meeting_type || 'Meeting'} />
            </CARD>
          ))
        )}
      </SECTION>

      {/* RECENT MEETINGS — a short pointer only; full minutes live in the Minutes tab (one home) */}
      <SECTION icon="📋" title="Recent Meetings">
        {past.length === 0 ? (
          <CARD><p style={{ margin: 0, color: 'var(--text2)', fontSize: 14 }}>No past meetings yet. Add them in the Minutes section.</p></CARD>
        ) : (
          <>
            {past.map((m) => (
              <CARD key={m.id}>
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: onNavigate ? 'pointer' : 'default', flexWrap: 'wrap', gap: 8 }}
                  onClick={() => onNavigate && onNavigate('minutes', { meetingId: m.id })}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{m.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
                      {formatDate(m.meeting_date)}
                      {m.chairperson && ` · Chair: ${m.chairperson}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <PILL label={m.meeting_type || 'Meeting'} />
                    {onNavigate && <span style={{ fontSize: 13, color: TEAL, fontWeight: 600 }}>Open minutes →</span>}
                  </div>
                </div>
              </CARD>
            ))}
            {onNavigate && (
              <button type="button" onClick={() => onNavigate('minutes')}
                style={{ fontSize: 13, color: TEAL, fontWeight: 600, background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
                All minutes →
              </button>
            )}
          </>
        )}
      </SECTION>

      {/* DOCUMENTS — a pointer only; the files live in the Documents tab (one home) */}
      <SECTION icon="📁" title="Documents">
        <CARD style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 14, color: 'var(--text2)' }}>
            {documents.length === 0
              ? 'No documents uploaded yet.'
              : `${documents.length} document${documents.length === 1 ? '' : 's'} stored for your marae.`}
          </div>
          {onNavigate && (
            <button type="button" onClick={() => onNavigate('documents')}
              style={{ fontSize: 13, color: TEAL, fontWeight: 600, background: 'none', border: 'none', padding: 0, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              Open Documents →
            </button>
          )}
        </CARD>
      </SECTION>

      {/* ONE-TIME (at the bottom, folded away by default) QUESTIONS ABOUT THE MARAE (which duties apply). Renders nothing once all are answered. */}
      <ComplianceTracker questionsOnly />

    </div>
  );
}
