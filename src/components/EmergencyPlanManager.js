import React, { useState, useEffect, useRef } from 'react';
import { openStorageFile } from '../lib/storageLinks';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import { loadGoogleMapsScript } from '../lib/googleMapsLoader';
import FormError from './FormError';
import BuildingPlans from './BuildingPlans';
import HostingCapacity from './HostingCapacity';
import { CAPACITY_COLUMNS, capacityRows, capacityStatus } from '../lib/hostingCapacity';

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

// Fixed page order from the real official document (Waikato District
// Council / CDEM template) -- not alphabetical.
const HAZARD_ORDER = ['Landslide', 'Flood', 'Earthquake', 'Fire', 'Storm', 'Tsunami', 'Volcano', 'Pandemic', 'Man-Made Hazard', 'Water Contamination', 'Drought / Water Shortage', 'Heat / Hot weather'];

const CONTACT_LISTS = [
  { key: 'marae_contact',     label: 'Marae Contacts',     hint: 'The key contacts for our marae.' },
  { key: 'emergency_contact', label: 'Emergency Contacts', hint: 'Responsible for contacting five people each -- by phone or in person -- to make sure warnings reach the whole whānau and hapū.' },
];

const SKILL_LISTS = [
  { key: 'marae_operator', label: 'Marae Operators', hint: 'People who can set up and operate the marae in an emergency.' },
  { key: 'first_aider',    label: 'First Aiders',     hint: 'People who can perform first aid.' },
];

// Pre-listed in the source document. Extensible below via "+ Add another skill".
const SPECIALISED_SKILLS_FIXED = ['Doctor', 'Nurse', 'Engineer', 'Heavy vehicle driving licence'];

const EMPTY_HAZARD_FORM = { likely_impact: '', what_to_do: '' };

// Auto-links plain https:// URLs at render time without rendering raw HTML --
// this field is editable by any trustee via a plain textarea, so switching to
// dangerouslySetInnerHTML would be a real stored-XSS risk. Restricted to
// https?:// specifically (not any scheme) so javascript: URIs can never match.
function linkify(text) {
  if (!text) return text;
  const parts = text.split(/(https?:\/\/\S+)/g);
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const match = part.match(/^(.*?)([.,;:)\]]*)$/);
    const url = match[1];
    const trailing = match[2];
    return (
      <React.Fragment key={i}>
        <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>
        {trailing}
      </React.Fragment>
    );
  });
}
// printEmergencyGuide() is the first print function in this file to put
// free-text trustee-editable content (likely_impact, what_to_do, full_name)
// into a print window via document.write -- printEmergencyReadinessSummary()
// never needed this since it only interpolates hazard_type (a constrained
// enum) and counts/dates. Without escaping, a stored <script> or
// <img onerror=...> in a hazard's "what to do" field would execute as live
// HTML in the print window.
function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EMPTY_PERSON_FORM = { role_category: 'marae_contact', full_name: '', phone: '', entity_id: '', skill_type: '' };

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Hosting capacity block for the two printouts. Figures are the trustees' own,
// so the printout says so and shows when they were last confirmed.
function capacityPrintHtml(row) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
  const st = capacityStatus(row, today);
  if (st.recorded === 0) return '<h2>Hosting Capacity</h2><p class="note">Not yet recorded.</p>';
  const trs = capacityRows(row).map(r => `<tr><td>${escapeHtml(r.label)}</td><td style="text-align:right">${r.value ? escapeHtml(r.value) : '<span style="color:#a63020">Not recorded</span>'}</td></tr>`).join('');
  const confirmed = row.capacity_confirmed_on ? `, last confirmed ${fmtDate(row.capacity_confirmed_on)}` : ', with no confirmed date';
  return `<h2>Hosting Capacity</h2>
<table><tr><th>What</th><th style="text-align:right">Figure</th></tr>${trs}</table>
${row.capacity_notes ? `<p><strong>Notes:</strong> ${escapeHtml(row.capacity_notes).replace(/\n/g, '<br>')}</p>` : ''}
<p class="note">Figures entered by the trustees${confirmed}${st.stale ? ' (over a year ago, so check them)' : ''}. They are the marae's own figures, not a safety check.</p>`;
}

const EMPTY_EVENT_FORM = { event_date: new Date().toISOString().split('T')[0], event_name: '', description: '', people_served: '', duration_days: '', entity_id: '' };

// Deliberately POINTS, not routed lines -- a real evacuation route needs real
// path-tracing data nothing in this schema has. "Muster / Evacuation Point"
// marks a rally point, an honest simplification, not a substitute for one.
const POINT_TYPES = [
  { value: 'water_source', label: 'Water Source', color: 'blue' },
  { value: 'muster_point', label: 'Muster / Evacuation Point', color: 'orange' },
  { value: 'key_asset',    label: 'Key Asset', color: 'gray' },
  { value: 'other',        label: 'Other', color: 'purple' },
];
const EMPTY_POINT_FORM = { point_type: 'water_source', label: '', latitude: '', longitude: '', notes: '', entity_id: '' };

// Welfare Check list: whānau who may need checking on or help in an
// emergency (e.g. kaumātua). Private information about vulnerable people,
// so the needs are simple tick-boxes, never medical conditions or diagnoses.
const WELFARE_NEEDS = [
  { key: 'mobility',        label: 'Help moving around' },
  { key: 'power_equipment', label: 'Equipment that needs power' },
  { key: 'medication',      label: 'Regular medication' },
  { key: 'lives_alone',     label: 'Lives alone' },
  { key: 'hearing_sight',   label: 'Hearing or sight' },
  { key: 'transport',       label: 'Needs transport' },
  { key: 'other',           label: 'Other (see note)' },
];
const EMPTY_WELFARE_FORM = { full_name: '', phone: '', usual_location: '', needs: [], notes: '', checker_id: '', entity_id: '', consent_confirmed: false };

// Client-side only -- ships in the public bundle, same as any Maps
// JavaScript/Static API key (referrer-restricted in Google Cloud Console,
// not a secret like the Calendar OAuth credential). Real, honest limitation:
// until this is configured, the map simply doesn't render -- no broken
// image request, no silent failure.
function buildStaticMapUrl(lat, lng, points) {
  const key = process.env.REACT_APP_GOOGLE_MAPS_API_KEY;
  if (!key || lat == null || lng == null) return null;
  const markers = [
    `color:green|label:M|${lat},${lng}`,
    ...points
      .filter(p => p.latitude != null && p.longitude != null)
      .map(p => `color:${POINT_TYPES.find(t => t.value === p.point_type)?.color || 'purple'}|${p.latitude},${p.longitude}`),
  ].map(m => `markers=${encodeURIComponent(m)}`).join('&');
  return `https://maps.googleapis.com/maps/api/staticmap?center=${lat},${lng}&zoom=17&size=640x400&${markers}&key=${key}`;
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export default function EmergencyPlanManager() {
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState('history');
  const [entities, setEntities] = useState([]);

  // History
  const [settingsId, setSettingsId] = useState(null);
  const [maraeName, setMaraeName] = useState('');
  const [historyForm, setHistoryForm] = useState({ supported_by: '', history: '' });
  const [historySaving, setHistorySaving] = useState(false);

  // Hosting capacity (stays hidden until the database has the columns)
  const [capacity, setCapacity] = useState(null);
  const [capacityAvailable, setCapacityAvailable] = useState(false);

  // Hazards
  const [hazards, setHazards] = useState([]);
  const [showHazardModal, setShowHazardModal] = useState(false);
  const [editHazard, setEditHazard] = useState(null);
  const [hazardForm, setHazardForm] = useState(EMPTY_HAZARD_FORM);
  const [hazardSaving, setHazardSaving] = useState(false);

  // Contacts / Skilled People (both backed by emergency_plan_people)
  const [people, setPeople] = useState([]);
  const [showPersonModal, setShowPersonModal] = useState(false);
  const [editPerson, setEditPerson] = useState(null);
  const [personForm, setPersonForm] = useState(EMPTY_PERSON_FORM);
  const [skillTypeEditable, setSkillTypeEditable] = useState(true);
  const [personSaving, setPersonSaving] = useState(false);
  const [personError, setPersonError] = useState('');

  // Welfare Check (whānau who may need checking on in an emergency)
  const [welfare, setWelfare] = useState([]);
  const [showWelfareModal, setShowWelfareModal] = useState(false);
  const [editWelfare, setEditWelfare] = useState(null);
  const [welfareForm, setWelfareForm] = useState(EMPTY_WELFARE_FORM);
  const [welfareSaving, setWelfareSaving] = useState(false);
  const [welfareError, setWelfareError] = useState('');
  // Names + phones only, loaded when the Add form opens, so a trustee can
  // pick someone already in Contacts instead of typing them again. Nothing
  // else from Contacts is copied, and the welfare details stay in their own
  // private table.
  const [contactChoices, setContactChoices] = useState([]);

  // Response History (Post #13 -- real, dated proof of what the marae has
  // actually done, not just what it's prepared for)
  const [responseEvents, setResponseEvents] = useState([]);
  const [showEventModal, setShowEventModal] = useState(false);
  const [editEvent, setEditEvent] = useState(null);
  const [eventForm, setEventForm] = useState(EMPTY_EVENT_FORM);
  const [eventFile, setEventFile] = useState(null);
  const eventFileRef = useRef();
  const [eventSaving, setEventSaving] = useState(false);
  const [eventError, setEventError] = useState('');

  // Map (14yhc7kphv2 -- real trustee request, Option C: manual pin-drop,
  // no auto-geocoding, no routed evacuation lines)
  const [maraeLat, setMaraeLat] = useState(null);
  const [maraeLng, setMaraeLng] = useState(null);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationForm, setLocationForm] = useState({ latitude: '', longitude: '' });
  const [locationSaving, setLocationSaving] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [mapPoints, setMapPoints] = useState([]);
  const [showPointModal, setShowPointModal] = useState(false);
  const [editPoint, setEditPoint] = useState(null);
  const [pointForm, setPointForm] = useState(EMPTY_POINT_FORM);
  const [pointSaving, setPointSaving] = useState(false);
  const [pointError, setPointError] = useState('');

  // Location search (Places Autocomplete) -- additive to manual lat/lng
  // entry, not a replacement, since a rural marae may not be findable by
  // name or address in Google's Places data.
  const [placesReady, setPlacesReady] = useState(false);
  const searchInputRef = useRef(null);
  const autocompleteRef = useRef(null);
  const sessionTokenRef = useRef(null);

  useEffect(() => { fetchAll(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchAll() {
    setLoading(true);
    const [settingsRes, hazardsRes, peopleRes, entRes, eventsRes, pointsRes, welfareRes, capacityRes] = await Promise.all([
      supabase.from('marae_settings').select('id, marae_name, emergency_plan_history, emergency_plan_supported_by, latitude, longitude').limit(1).single(),
      supabase.from('emergency_plan_hazards').select('*'),
      supabase.from('emergency_plan_people').select('*').order('full_name'),
      supabase.from('entities').select('id, name').order('name'),
      supabase.from('emergency_response_events').select('*').order('event_date', { ascending: false }),
      supabase.from('emergency_map_points').select('*').order('created_at'),
      supabase.from('emergency_welfare_checks').select('*').order('full_name'),
      supabase.from('marae_settings').select(CAPACITY_COLUMNS.join(', ')).limit(1).single(),
    ]);
    if (settingsRes.data) {
      setSettingsId(settingsRes.data.id);
      setMaraeName(settingsRes.data.marae_name || 'This marae');
      setHistoryForm({
        supported_by: settingsRes.data.emergency_plan_supported_by || '',
        history: settingsRes.data.emergency_plan_history || '',
      });
      setMaraeLat(settingsRes.data.latitude);
      setMaraeLng(settingsRes.data.longitude);
    }
    const sortedHazards = (hazardsRes.data || []).slice().sort(
      (a, b) => HAZARD_ORDER.indexOf(a.hazard_type) - HAZARD_ORDER.indexOf(b.hazard_type)
    );
    setHazards(sortedHazards);
    setPeople(peopleRes.data || []);
    setEntities(entRes.data || []);
    setResponseEvents(eventsRes.data || []);
    setMapPoints(pointsRes.data || []);
    setWelfare(welfareRes.data || []);
    // A missing row (PGRST116) is fine. Any other error means the columns are not there yet.
    setCapacityAvailable(!capacityRes.error || capacityRes.error.code === 'PGRST116');
    setCapacity(capacityRes.data || null);
    setLoading(false);
  }

  // ── HISTORY ───────────────────────────────────────────────────────────────

  async function handleSaveHistory() {
    if (!settingsId) return;
    setHistorySaving(true);
    await supabase.from('marae_settings').update({
      emergency_plan_supported_by: historyForm.supported_by.trim() || null,
      emergency_plan_history: historyForm.history.trim() || null,
    }).eq('id', settingsId);
    setHistorySaving(false);
  }

  // ── HAZARDS ───────────────────────────────────────────────────────────────

  function openEditHazard(hazard) {
    setEditHazard(hazard);
    setHazardForm({ likely_impact: hazard.likely_impact || '', what_to_do: hazard.what_to_do || '' });
    setShowHazardModal(true);
  }

  async function handleSaveHazard() {
    if (!editHazard) return;
    setHazardSaving(true);
    const payload = {
      likely_impact: hazardForm.likely_impact.trim() || null,
      what_to_do: hazardForm.what_to_do.trim() || null,
    };
    const { error } = await supabase.from('emergency_plan_hazards').update(payload).eq('id', editHazard.id);
    if (!error) {
      setHazards(prev => prev.map(h => h.id === editHazard.id ? { ...h, ...payload } : h));
      setShowHazardModal(false);
    }
    setHazardSaving(false);
  }

  // ── PEOPLE (Contacts + Skilled People) ───────────────────────────────────────

  function openAddPerson(roleCategory, lockedSkillType = null) {
    setEditPerson(null);
    setPersonForm({ ...EMPTY_PERSON_FORM, role_category: roleCategory, skill_type: lockedSkillType || '' });
    setSkillTypeEditable(lockedSkillType === null);
    setPersonError('');
    setShowPersonModal(true);
  }

  function openEditPerson(person) {
    setEditPerson(person);
    setPersonForm({
      role_category: person.role_category,
      full_name: person.full_name || '',
      phone: person.phone || '',
      entity_id: person.entity_id || '',
      skill_type: person.skill_type || '',
    });
    setSkillTypeEditable(!(person.role_category === 'specialised_skill' && SPECIALISED_SKILLS_FIXED.includes(person.skill_type)));
    setPersonError('');
    setShowPersonModal(true);
  }

  async function handleSavePerson() {
    if (!personForm.full_name.trim()) { setPersonError('Name is required.'); return; }
    setPersonSaving(true); setPersonError('');
    const payload = {
      role_category: personForm.role_category,
      full_name: personForm.full_name.trim(),
      phone: personForm.phone.trim() || null,
      entity_id: personForm.entity_id || null,
      skill_type: personForm.role_category === 'specialised_skill' ? (personForm.skill_type.trim() || null) : null,
    };
    if (editPerson) {
      const { error } = await supabase.from('emergency_plan_people').update(payload).eq('id', editPerson.id);
      if (error) { setPersonError(error.message); setPersonSaving(false); return; }
    } else {
      const { error } = await supabase.from('emergency_plan_people').insert(payload);
      if (error) { setPersonError(error.message); setPersonSaving(false); return; }
    }
    await fetchAll();
    setShowPersonModal(false);
    setPersonSaving(false);
  }

  async function deletePerson(id) {
    if (!window.confirm('Remove this contact?')) return;
    await supabase.from('emergency_plan_people').delete().eq('id', id);
    setPeople(prev => prev.filter(p => p.id !== id));
  }

  // ── WELFARE CHECK ─────────────────────────────────────────────────────────
  // Private list of whānau who may need checking on or help in an emergency.
  // Trustees only (RLS). Audit entries log the action and record id, never
  // the person's name.

  function localToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async function openAddWelfare() {
    setEditWelfare(null);
    setWelfareForm(EMPTY_WELFARE_FORM);
    setWelfareError('');
    setContactChoices([]);
    setShowWelfareModal(true);
    const [profilesRes, contactsRes] = await Promise.all([
      supabase.from('profiles').select('id, full_name, phone'),
      supabase.from('contacts').select('id, full_name, phone'),
    ]);
    const choices = [...(profilesRes.data || []), ...(contactsRes.data || [])]
      .filter(c => (c.full_name || '').trim())
      .map(c => ({ key: c.id, full_name: c.full_name.trim(), phone: c.phone || '' }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
    setContactChoices(choices);
  }

  function openEditWelfare(w) {
    setEditWelfare(w);
    setWelfareForm({
      full_name: w.full_name || '',
      phone: w.phone || '',
      usual_location: w.usual_location || '',
      needs: w.needs || [],
      notes: w.notes || '',
      checker_id: w.checker_id || '',
      entity_id: w.entity_id || '',
      consent_confirmed: !!w.consent_confirmed,
    });
    setWelfareError('');
    setShowWelfareModal(true);
  }

  async function handleSaveWelfare() {
    if (!welfareForm.full_name.trim()) { setWelfareError('Name is required.'); return; }
    if (!welfareForm.consent_confirmed) { setWelfareError('Please confirm this person (or their whānau) knows they are on this list and has agreed.'); return; }
    setWelfareSaving(true); setWelfareError('');
    const payload = {
      full_name: welfareForm.full_name.trim(),
      phone: welfareForm.phone.trim() || null,
      usual_location: welfareForm.usual_location.trim() || null,
      needs: welfareForm.needs,
      notes: welfareForm.notes.trim() || null,
      checker_id: welfareForm.checker_id || null,
      entity_id: welfareForm.entity_id || null,
      consent_confirmed: true,
    };
    const { data, error } = editWelfare
      ? await supabase.from('emergency_welfare_checks').update(payload).eq('id', editWelfare.id).select('id').single()
      : await supabase.from('emergency_welfare_checks').insert(payload).select('id').single();
    if (error) { setWelfareError(error.message); setWelfareSaving(false); return; }
    logAudit({
      entityId: payload.entity_id,
      action: editWelfare ? 'update' : 'create',
      resourceType: 'welfare_list',
      resourceId: data?.id || editWelfare?.id,
    });
    await fetchAll();
    setShowWelfareModal(false);
    setWelfareSaving(false);
  }

  async function markWelfareChecked(w) {
    const today = localToday();
    const { error } = await supabase.from('emergency_welfare_checks').update({ last_checked: today }).eq('id', w.id);
    if (error) { alert(error.message); return; }
    logAudit({ entityId: w.entity_id, action: 'update', resourceType: 'welfare_list', resourceId: w.id, metadata: { checked: today } });
    setWelfare(prev => prev.map(x => x.id === w.id ? { ...x, last_checked: today } : x));
  }

  async function deleteWelfare(w) {
    if (!window.confirm('Remove this person from the welfare list?')) return;
    const { error } = await supabase.from('emergency_welfare_checks').delete().eq('id', w.id);
    if (error) { alert(error.message); return; }
    logAudit({ entityId: w.entity_id, action: 'delete', resourceType: 'welfare_list', resourceId: w.id });
    setWelfare(prev => prev.filter(x => x.id !== w.id));
  }

  // Deliberately separate from Print Emergency Guide and the Readiness
  // Summary: this one names vulnerable people, so it only prints on its own,
  // from this tab, with a confidentiality note.
  function printWelfareList() {
    const checkerName = id => id ? (people.find(p => p.id === id)?.full_name || '') : '';
    const needLabel = k => WELFARE_NEEDS.find(n => n.key === k)?.label || k;
    const rows = sortedWelfare.map(w => `<tr>
<td><strong>${escapeHtml(w.full_name)}</strong></td>
<td>${escapeHtml(w.phone) || '—'}</td>
<td>${escapeHtml(w.usual_location) || '—'}</td>
<td>${(w.needs || []).map(k => escapeHtml(needLabel(k))).join(', ') || '—'}${w.notes ? `<br><span style="color:#666">${escapeHtml(w.notes)}</span>` : ''}</td>
<td>${escapeHtml(checkerName(w.checker_id)) || '—'}</td>
<td>${w.last_checked ? escapeHtml(fmtDate(w.last_checked)) : 'Not yet'}</td>
</tr>`).join('');
    const win = window.open('', '_blank');
    if (!win) { alert('Your browser blocked the print window. Please allow pop-ups for this site and try again.'); return; }
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Welfare Check List — ${escapeHtml(maraeName)}</title>
<style>
  body{font-family:Arial,sans-serif;max-width:900px;margin:30px auto;padding:0 20px;color:#222}
  h1{font-size:22px;color:#1a4a3a}
  table{width:100%;border-collapse:collapse;margin:12px 0;font-size:13px}
  th{text-align:left;padding:6px 8px;background:#f0f0f0;font-size:12px}
  td{padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top}
  .warn{border:2px solid #b00020;padding:10px 14px;font-size:13px;margin:12px 0;color:#b00020;font-weight:bold}
</style></head><body>
<h1>Welfare Check List — ${escapeHtml(maraeName)}</h1>
<p style="color:#666;font-size:13px">Printed ${new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
<div class="warn">CONFIDENTIAL. This list has private information about whānau. Keep it somewhere safe, share it only with trustees and checkers who need it, and shred old copies when you reprint.</div>
<table>
<tr><th>Name</th><th>Phone</th><th>Where to find them</th><th>Help needed</th><th>Checked by</th><th>Last checked</th></tr>
${rows || '<tr><td colspan="6">No one on the list yet</td></tr>'}
</table>
<p style="font-size:11px;color:#999;margin-top:24px">Generated by MaraeHub · maraehub.co.nz</p>
</body></html>`);
    win.document.close();
    win.print();
  }

  // ── RESPONSE HISTORY ──────────────────────────────────────────────────────

  function openAddEvent() {
    setEditEvent(null);
    setEventForm(EMPTY_EVENT_FORM);
    setEventFile(null);
    setEventError('');
    setShowEventModal(true);
  }

  function openEditEvent(event) {
    setEditEvent(event);
    setEventForm({
      event_date: event.event_date || '',
      event_name: event.event_name || '',
      description: event.description || '',
      people_served: event.people_served != null ? String(event.people_served) : '',
      duration_days: event.duration_days != null ? String(event.duration_days) : '',
      entity_id: event.entity_id || '',
    });
    setEventFile(null);
    setEventError('');
    setShowEventModal(true);
  }

  async function handleSaveEvent() {
    if (!eventForm.event_name.trim()) { setEventError('Event name is required.'); return; }
    if (!eventForm.description.trim()) { setEventError('Description is required.'); return; }
    if (!eventForm.event_date) { setEventError('Date is required.'); return; }
    setEventSaving(true); setEventError('');

    let document_url = null, document_name = null;
    if (editEvent) {
      document_url = editEvent.document_url || null;
      document_name = editEvent.document_name || null;
    }
    if (eventFile) {
      const path = `evidence/${Date.now()}-${eventFile.name.replace(/\s+/g, '_')}`;
      const { error: upErr } = await supabase.storage.from('emergency-response-evidence').upload(path, eventFile);
      if (!upErr) {
        document_url = path;
        document_name = eventFile.name;
      }
    }

    const payload = {
      event_date: eventForm.event_date,
      event_name: eventForm.event_name.trim(),
      description: eventForm.description.trim(),
      people_served: eventForm.people_served === '' ? null : parseInt(eventForm.people_served, 10),
      duration_days: eventForm.duration_days === '' ? null : parseInt(eventForm.duration_days, 10),
      entity_id: eventForm.entity_id || null,
      document_url, document_name,
    };
    const { error } = editEvent
      ? await supabase.from('emergency_response_events').update(payload).eq('id', editEvent.id)
      : await supabase.from('emergency_response_events').insert(payload);
    if (error) { setEventError(error.message); setEventSaving(false); return; }
    logAudit({
      entityId: payload.entity_id,
      action: eventFile ? 'upload' : (editEvent ? 'update' : 'create'),
      resourceType: 'incident',
      resourceId: editEvent?.id,
      resourceName: payload.event_name,
      metadata: { event_date: payload.event_date, document_name: payload.document_name },
    });
    await fetchAll();
    setShowEventModal(false);
    setEventSaving(false);
  }

  async function openSignedUrl(bucket, fileRef) {
    const r = await openStorageFile(supabase, bucket, fileRef);
    if (!r.ok) alert(r.message);
  }

  async function deleteEvent(id) {
    if (!window.confirm('Remove this response record? This is real evidence of what the marae has done — consider carefully before deleting.')) return;
    const ev = responseEvents.find(e => e.id === id);
    await supabase.from('emergency_response_events').delete().eq('id', id);
    logAudit({
      entityId: ev?.entity_id,
      action: 'delete',
      resourceType: 'incident',
      resourceId: id,
      resourceName: ev?.event_name,
    });
    setResponseEvents(prev => prev.filter(e => e.id !== id));
  }

  // ── MAP: MARAE LOCATION ──────────────────────────────────────────────────

  function openEditLocation() {
    setLocationForm({
      latitude: maraeLat != null ? String(maraeLat) : '',
      longitude: maraeLng != null ? String(maraeLng) : '',
    });
    setLocationError('');
    setEditingLocation(true);
  }

  // Attach Places Autocomplete only while the location form is open, and
  // only if a real key is configured -- no key means no search bar, manual
  // entry still works as it always did.
  useEffect(() => {
    if (!editingLocation) return;
    let cancelled = false;
    loadGoogleMapsScript().then(maps => {
      if (cancelled || !searchInputRef.current) return;
      setPlacesReady(true);
      sessionTokenRef.current = new maps.places.AutocompleteSessionToken();
      const autocomplete = new maps.places.Autocomplete(searchInputRef.current, {
        fields: ['geometry', 'name', 'place_id'],
        sessionToken: sessionTokenRef.current,
      });
      autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace();
        const loc = place?.geometry?.location;
        if (loc) {
          setLocationForm(f => ({ ...f, latitude: String(loc.lat()), longitude: String(loc.lng()) }));
          setLocationError('');
        } else {
          setLocationError('Could not get a location for that address -- try again or enter coordinates manually below.');
        }
        // Selecting a place ends this billing session -- a fresh token
        // starts the next one, so a second search isn't lumped into the
        // same (already-billed) session as the first.
        sessionTokenRef.current = new maps.places.AutocompleteSessionToken();
        autocomplete.set('sessionToken', sessionTokenRef.current);
      });
      autocompleteRef.current = autocomplete;
    }).catch(() => setPlacesReady(false));

    return () => {
      cancelled = true;
      if (autocompleteRef.current && window.google?.maps) {
        window.google.maps.event.clearInstanceListeners(autocompleteRef.current);
      }
      autocompleteRef.current = null;
      setPlacesReady(false);
    };
  }, [editingLocation]);

  async function handleSaveLocation() {
    const lat = parseFloat(locationForm.latitude);
    const lng = parseFloat(locationForm.longitude);
    if (isNaN(lat) || lat < -90 || lat > 90) { setLocationError('Enter a valid latitude between -90 and 90.'); return; }
    if (isNaN(lng) || lng < -180 || lng > 180) { setLocationError('Enter a valid longitude between -180 and 180.'); return; }
    if (!settingsId) return;
    setLocationSaving(true); setLocationError('');
    const { error } = await supabase.from('marae_settings').update({ latitude: lat, longitude: lng }).eq('id', settingsId);
    if (error) { setLocationError(error.message); setLocationSaving(false); return; }
    setMaraeLat(lat);
    setMaraeLng(lng);
    setEditingLocation(false);
    setLocationSaving(false);
  }

  // ── MAP: POINTS ───────────────────────────────────────────────────────────

  function openAddPoint() {
    setEditPoint(null);
    setPointForm(EMPTY_POINT_FORM);
    setPointError('');
    setShowPointModal(true);
  }

  function openEditPoint(point) {
    setEditPoint(point);
    setPointForm({
      point_type: point.point_type || 'water_source',
      label: point.label || '',
      latitude: point.latitude != null ? String(point.latitude) : '',
      longitude: point.longitude != null ? String(point.longitude) : '',
      notes: point.notes || '',
      entity_id: point.entity_id || '',
    });
    setPointError('');
    setShowPointModal(true);
  }

  async function handleSavePoint() {
    if (!pointForm.label.trim()) { setPointError('Label is required.'); return; }
    const lat = parseFloat(pointForm.latitude);
    const lng = parseFloat(pointForm.longitude);
    if (isNaN(lat) || lat < -90 || lat > 90) { setPointError('Enter a valid latitude between -90 and 90.'); return; }
    if (isNaN(lng) || lng < -180 || lng > 180) { setPointError('Enter a valid longitude between -180 and 180.'); return; }
    setPointSaving(true); setPointError('');
    const payload = {
      point_type: pointForm.point_type,
      label: pointForm.label.trim(),
      latitude: lat,
      longitude: lng,
      notes: pointForm.notes.trim() || null,
      entity_id: pointForm.entity_id || null,
    };
    const { error } = editPoint
      ? await supabase.from('emergency_map_points').update(payload).eq('id', editPoint.id)
      : await supabase.from('emergency_map_points').insert(payload);
    if (error) { setPointError(error.message); setPointSaving(false); return; }
    await fetchAll();
    setShowPointModal(false);
    setPointSaving(false);
  }

  async function deletePoint(id) {
    if (!window.confirm('Remove this map point?')) return;
    await supabase.from('emergency_map_points').delete().eq('id', id);
    setMapPoints(prev => prev.filter(p => p.id !== id));
  }

  // ── EMERGENCY READINESS SUMMARY (Post #13) ──────────────────────────────
  // Deliberately factual and non-AI-generated, matching the Finance
  // module's AGM Report/Trial Balance pattern, not the AI Compliance
  // Report pattern -- content meant to support a real external funding
  // application needs to be verifiably factual, not AI-paraphrased.
  // Assets are deliberately excluded: there's no real category or field to
  // reliably filter "emergency-relevant" assets (generators/tanks are just
  // free-text names inside the broad "Equipment" category), so an
  // automated pull would be a fragile guess, not a real fact.

  async function printEmergencyReadinessSummary() {
    const { data: complianceItems } = await supabase
      .from('compliance_items')
      .select('name, due_date, last_checked_date, document_url')
      .eq('category', 'emergency_preparedness');

    const documentedHazards = hazards.filter(h => (h.likely_impact || '').trim() || (h.what_to_do || '').trim());
    const skillCounts = SKILL_LISTS.map(l => ({ label: l.label, count: people.filter(p => p.role_category === l.key).length }));
    const contactCounts = CONTACT_LISTS.map(l => ({ label: l.label, count: people.filter(p => p.role_category === l.key).length }));
    const specialisedCount = people.filter(p => p.role_category === 'specialised_skill').length;

    const compRows = (complianceItems || []).map(c => `
      <tr>
        <td>${c.name}</td>
        <td>${c.last_checked_date ? fmtDate(c.last_checked_date) : '<span style="color:#a63020">Not yet checked</span>'}</td>
        <td>${c.document_url ? 'Yes' : 'No'}</td>
      </tr>`).join('');

    const eventRows = responseEvents.map(e => `
      <tr>
        <td style="white-space:nowrap">${fmtDate(e.event_date)}</td>
        <td>${e.event_name}</td>
        <td>${e.description}</td>
        <td style="text-align:right">${e.people_served != null ? e.people_served : '—'}</td>
        <td style="text-align:right">${e.duration_days != null ? e.duration_days : '—'}</td>
        <td>${e.document_url && !e.document_url.startsWith('http') ? '📎 Attached' : e.document_url ? `<a href="${e.document_url}" target="_blank" rel="noopener noreferrer">Evidence</a>` : '—'}</td>
      </tr>`).join('');

    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>Emergency Readiness Summary — ${maraeName}</title>
<style>
  body{font-family:Georgia,serif;max-width:900px;margin:40px auto;color:#222;line-height:1.6}
  h1{font-size:24px;border-bottom:2px solid #1a4a3a;padding-bottom:8px}
  h2{font-size:16px;margin-top:28px;color:#1a4a3a}
  table{width:100%;border-collapse:collapse;margin:12px 0;font-size:13px}
  th{text-align:left;padding:6px 8px;background:#f0f0f0;font-size:12px}
  td{padding:6px 8px;border-bottom:1px solid #eee}
  .note{font-size:12px;color:#888;font-style:italic;margin:4px 0 12px}
</style>
</head><body>
<h1>Emergency Readiness Summary — ${maraeName}</h1>
<p style="color:#666;font-size:13px">Prepared ${new Date().toLocaleDateString('en-NZ',{day:'numeric',month:'long',year:'numeric'})} · a factual record of what is genuinely documented, not an assessment of overall readiness</p>

<h2>History</h2>
<p>${historyForm.history ? historyForm.history.replace(/\n/g, '<br>') : '<span style="color:#a63020">Not yet recorded.</span>'}</p>

<h2>Hazards Considered (${documentedHazards.length} of ${hazards.length})</h2>
<p class="note">This lists which hazard types have Likely Impact / What To Do content recorded. That content is shared regional civil-defence guidance, not written specifically for this marae — this summary reports only whether it has been reviewed and recorded, not the content itself.</p>
<table><tr><th>Hazard Type</th></tr>${documentedHazards.map(h => `<tr><td>${h.hazard_type}</td></tr>`).join('')}</table>

<h2>Skilled People &amp; Contacts</h2>
<table>
  <tr><th>Role</th><th style="text-align:right">Count</th></tr>
  ${skillCounts.map(s => `<tr><td>${s.label}</td><td style="text-align:right">${s.count}</td></tr>`).join('')}
  <tr><td>Specialised Skills</td><td style="text-align:right">${specialisedCount}</td></tr>
  ${contactCounts.map(c => `<tr><td>${c.label}</td><td style="text-align:right">${c.count}</td></tr>`).join('')}
</table>

${capacityPrintHtml(capacity)}

<h2>Emergency Preparedness Compliance (${(complianceItems || []).length} items)</h2>
<table><tr><th>Item</th><th>Last Checked</th><th>Evidence on File</th></tr>${compRows || '<tr><td colspan="3">No items recorded</td></tr>'}</table>

<h2>Response History (${responseEvents.length} recorded)</h2>
<p class="note">Real, dated instances of this marae actually responding to or supporting the community during an emergency — not preparedness, actual service.</p>
<table>
  <tr><th>Date</th><th>Event</th><th>What we did</th><th style="text-align:right">People Served</th><th style="text-align:right">Duration (days)</th><th>Evidence</th></tr>
  ${eventRows || '<tr><td colspan="6">No events recorded</td></tr>'}
</table>

<p class="note" style="margin-top:20px">This summary does not draw on the Assets Register, because equipment there is free text and an automated figure would be a guess. The Hosting Capacity figures above are entered by the trustees.</p>
<p style="font-size:11px;color:#999;margin-top:24px">Generated by MaraeHub · maraehub.co.nz</p>
</body></html>`);
    win.document.close();
    win.print();
  }

  // Real, actionable guide for use during an outage -- unlike
  // printEmergencyReadinessSummary() above, this prints the actual hazard
  // guidance text (likely_impact/what_to_do), not just which hazards have
  // been documented. Deliberately no data fetch of its own -- reuses
  // whatever is already loaded, matching the read-only, print-in-advance
  // scope this was built for (86d43pxzb-adjacent, per-marae offline access
  // investigation, 2026-09-12).
  function printEmergencyGuide() {
    const entityName = id => id ? (entities.find(e => e.id === id)?.name || null) : null;
    const documentedHazards = hazards.filter(h => (h.likely_impact || '').trim() || (h.what_to_do || '').trim());

    const hazardBlocks = documentedHazards.map(h => {
      const ent = entityName(h.entity_id);
      return `
<h2>${escapeHtml(h.hazard_type)}${ent ? ` <span style="font-weight:normal;color:#666">(${escapeHtml(ent)})</span>` : ''}</h2>
${h.likely_impact?.trim() ? `<p><strong>Likely Impact:</strong> ${escapeHtml(h.likely_impact).replace(/\n/g, '<br>')}</p>` : ''}
${h.what_to_do?.trim() ? `<p><strong>What To Do:</strong> ${escapeHtml(h.what_to_do).replace(/\n/g, '<br>')}</p>` : ''}`;
    }).join('');

    const peopleRows = list => list.map(p => {
      const ent = entityName(p.entity_id);
      return `<tr><td>${escapeHtml(p.full_name)}${ent ? ` <span style="color:#888">(${escapeHtml(ent)})</span>` : ''}</td><td>${escapeHtml(p.phone) || '—'}</td></tr>`;
    }).join('');

    const contactSections = CONTACT_LISTS.map(l => {
      const rows = peopleRows(people.filter(p => p.role_category === l.key));
      return `<h2>${escapeHtml(l.label)}</h2><table><tr><th>Name</th><th>Phone</th></tr>${rows || '<tr><td colspan="2">None recorded</td></tr>'}</table>`;
    }).join('');

    const skillSections = SKILL_LISTS.map(l => {
      const rows = peopleRows(people.filter(p => p.role_category === l.key));
      return `<h2>${escapeHtml(l.label)}</h2><table><tr><th>Name</th><th>Phone</th></tr>${rows || '<tr><td colspan="2">None recorded</td></tr>'}</table>`;
    }).join('');

    const specialised = people.filter(p => p.role_category === 'specialised_skill');
    const specialisedRows = specialised.map(p => {
      const ent = entityName(p.entity_id);
      return `<tr><td>${escapeHtml(p.full_name)}${ent ? ` <span style="color:#888">(${escapeHtml(ent)})</span>` : ''}</td><td>${escapeHtml(p.skill_type) || '—'}</td><td>${escapeHtml(p.phone) || '—'}</td></tr>`;
    }).join('');
    const specialisedSection = `<h2>Specialised Skills</h2><table><tr><th>Name</th><th>Skill</th><th>Phone</th></tr>${specialisedRows || '<tr><td colspan="3">None recorded</td></tr>'}</table>`;

    const mapUrl = buildStaticMapUrl(maraeLat, maraeLng, mapPoints);
    const pointRows = mapPoints.map(p => {
      const typeInfo = POINT_TYPES.find(t => t.value === p.point_type);
      const ent = entityName(p.entity_id);
      return `<tr><td>${escapeHtml(p.label)}${ent ? ` <span style="color:#888">(${escapeHtml(ent)})</span>` : ''}</td><td>${escapeHtml(typeInfo?.label || p.point_type)}</td><td>${p.latitude}, ${p.longitude}</td></tr>`;
    }).join('');
    const mapSection = (maraeLat != null && maraeLng != null) ? `
<h2>Map</h2>
${mapUrl ? `<img src="${mapUrl}" alt="Map of marae location and marked points" style="width:100%;max-width:640px;display:block;margin:8px 0">` : ''}
<table><tr><th>Point</th><th>Type</th><th>Coordinates</th></tr>${pointRows || '<tr><td colspan="3">No points marked</td></tr>'}</table>
<p class="note">Points are hand-added by trustees. "Muster / Evacuation Point" marks a rally point, not a routed evacuation path.</p>` : '';

    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>Emergency Guide — ${escapeHtml(maraeName)}</title>
<style>
  body{font-family:Georgia,serif;max-width:900px;margin:40px auto;color:#222;line-height:1.6}
  h1{font-size:24px;border-bottom:2px solid #1a4a3a;padding-bottom:8px}
  h2{font-size:16px;margin-top:24px;color:#1a4a3a}
  table{width:100%;border-collapse:collapse;margin:10px 0;font-size:13px}
  th{text-align:left;padding:6px 8px;background:#f0f0f0;font-size:12px}
  td{padding:6px 8px;border-bottom:1px solid #eee}
  p{font-size:14px}
  .note{font-size:12px;color:#888;font-style:italic;margin:4px 0 12px}
</style>
</head><body>
<h1>Emergency Guide — ${escapeHtml(maraeName)}</h1>
<p style="color:#666;font-size:13px">Generated ${new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}</p>

${hazardBlocks || '<p class="note">No hazard guidance has been recorded yet.</p>'}
${mapSection}

${capacityPrintHtml(capacity)}

${contactSections}
${skillSections}
${specialisedSection}

<p class="note" style="margin-top:24px">MaraeHub needs power and internet to load. Print this guide or save it somewhere accessible without either, and keep it up to date by reprinting after any changes to hazards or contacts.</p>
<p style="font-size:11px;color:#999;margin-top:24px">Generated by MaraeHub · maraehub.co.nz</p>
</body></html>`);
    win.document.close();
    win.print();
  }

  function PersonRow({ person }) {
    const entityName = person.entity_id ? entities.find(e => e.id === person.entity_id)?.name : null;
    return (
      <div className="panel" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {person.skill_type && <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--brand)', marginRight: 10 }}>{person.skill_type}:</span>}
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)' }}>{person.full_name}</span>
          {person.phone && <span style={{ fontSize: 14, color: 'var(--text3)', marginLeft: 10 }}>{person.phone}</span>}
          {entityName && <span style={{ fontSize: 14, color: 'var(--text3)', marginLeft: 10 }}>· {entityName}</span>}
        </div>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          <button onClick={() => openEditPerson(person)} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontWeight: 600 }}>
            Edit
          </button>
          <button onClick={() => deletePerson(person.id)} style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}>Delete</button>
        </div>
      </div>
    );
  }

  function AddSlotRow({ label, onClick }) {
    return (
      <button
        onClick={onClick}
        style={{
          width: '100%', textAlign: 'left', background: 'var(--surface2)', border: '1px dashed var(--border)',
          borderRadius: 8, padding: '10px 14px', cursor: 'pointer', fontSize: 14, color: 'var(--text3)',
          fontFamily: 'DM Sans, sans-serif',
        }}
      >
        + Add {label}
      </button>
    );
  }

  function renderPersonList(list) {
    const rows = people.filter(p => p.role_category === list.key);
    return (
      <div key={list.key}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 10, gap: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text1)' }}>{list.label}</div>
            <div style={{ fontSize: 14, color: 'var(--text3)' }}>{list.hint}</div>
          </div>
          <button className="btn-primary" onClick={() => openAddPerson(list.key)} style={{ fontSize: 14, flexShrink: 0 }}>
            + Add
          </button>
        </div>
        {rows.length === 0 ? (
          <div className="empty-state"><div className="emoji">📞</div><div>No {list.label.toLowerCase()} added yet</div></div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {rows.map(person => <PersonRow key={person.id} person={person} />)}
          </div>
        )}
      </div>
    );
  }

  if (loading) return <div className="loading">Loading emergency plan...</div>;

  // ── RENDER ────────────────────────────────────────────────────────────────

  // Welfare list: people who have never been checked, or checked longest ago, first
  const sortedWelfare = welfare.slice().sort((a, b) => (a.last_checked || '').localeCompare(b.last_checked || '') || (a.full_name || '').localeCompare(b.full_name || ''));
  const specialisedSkillsPeople = people.filter(p => p.role_category === 'specialised_skill');
  const customSpecialisedSkills = specialisedSkillsPeople.filter(p => !SPECIALISED_SKILLS_FIXED.includes(p.skill_type));

  return (
    <div>

      {/* ── SECTION TOGGLE + SUMMARY EXPORT ─────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', width: 'fit-content', flexWrap: 'wrap' }}>
          {[
            { key: 'history',        label: '📜 History' },
            { key: 'hazards',        label: '⚠️ Hazards' },
            { key: 'warnings',       label: '📡 How We\'ll Be Warned' },
            { key: 'skilled_people', label: '👷 Skilled People' },
            { key: 'contacts',       label: '📞 Contacts' },
            { key: 'capacity',       label: '🏠 Can We Host?' },
            { key: 'welfare',        label: '🤝 Welfare Check' },
            { key: 'response_history', label: '📖 Response History' },
            { key: 'map',              label: '🗺️ Map' },
            { key: 'building',         label: '🏛️ Building Plan' },
          ].map((s, i, arr) => (
            <button
              key={s.key}
              onClick={() => setSection(s.key)}
              style={{
                padding: '9px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
                background: section === s.key ? 'var(--brand)' : 'var(--surface)',
                color: section === s.key ? '#fff' : 'var(--text2)',
                border: 'none', borderRight: i < arr.length - 1 ? '1px solid var(--border)' : 'none',
                fontFamily: 'DM Sans, sans-serif', whiteSpace: 'nowrap',
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button className="btn-secondary" onClick={printEmergencyGuide} style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
          📋 Print Emergency Guide
        </button>
        <button className="btn-secondary" onClick={printEmergencyReadinessSummary} style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
          🖨️ Emergency Readiness Summary
        </button>
      </div>

      {/* ── HISTORY ───────────────────────────────────────────────────────── */}
      {section === 'history' && (
        <div className="panel" style={{ padding: 20 }}>
          <div className="form-group">
            <label className="form-label">This plan will be supported by</label>
            <input
              className="form-input"
              value={historyForm.supported_by}
              onChange={e => setHistoryForm(f => ({ ...f, supported_by: e.target.value }))}
              placeholder="e.g. Waikato District Council Civil Defence Emergency Management"
            />
          </div>
          <div className="form-group">
            <label className="form-label">History of the Marae</label>
            <textarea
              className="form-input"
              rows={10}
              value={historyForm.history}
              onChange={e => setHistoryForm(f => ({ ...f, history: e.target.value }))}
              placeholder="Tell the story of the marae..."
              style={{ resize: 'vertical' }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button onClick={handleSaveHistory} className="btn-primary" disabled={historySaving}>
              {historySaving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {/* ── HAZARDS ───────────────────────────────────────────────────────── */}
      {section === 'hazards' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {hazards.map(hazard => (
            <div key={hazard.id} className="panel" style={{ padding: '14px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)', marginBottom: 6 }}>{hazard.hazard_type}</div>
                  <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 3 }}>
                    <strong>Likely Impact:</strong> {hazard.likely_impact ? linkify(hazard.likely_impact) : <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>Not yet set</span>}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text2)' }}>
                    <strong>What to do:</strong> {hazard.what_to_do ? linkify(hazard.what_to_do) : <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>Not yet set</span>}
                  </div>
                </div>
                <button
                  onClick={() => openEditHazard(hazard)}
                  style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600, flexShrink: 0 }}
                >
                  Edit
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── HOW WE'LL BE WARNED (static reference, no data entry) ───────────── */}
      {section === 'warnings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px', fontSize: 14, color: 'var(--text1)' }}>
            <strong>WE WON'T get a WARNING</strong> for an earthquake or a landslide.
          </div>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px', fontSize: 14, color: 'var(--text1)' }}>
            <strong>WE MIGHT get some WARNING</strong> of flooding, pandemic, forest or scrub fire, volcanic ash, or tsunami.
          </div>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px', fontSize: 14, color: 'var(--text1)' }}>
            <strong>FOR A TSUNAMI</strong> generated far away from New Zealand, we could get as much as 14 hours warning.
          </div>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px', fontSize: 14, color: 'var(--text1)' }}>
            We will get a <strong>FLOOD WARNING</strong> from either Civil Defence, the Emergency Response Team, or a member of the community.
          </div>
          <div style={{ background: '#fce8e8', border: '1px solid #f5b8b8', borderLeft: '4px solid #8b0000', borderRadius: 8, padding: '14px 16px' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#8b0000', marginBottom: 4 }}>WE WILL GET WARNINGS FROM A NUMBER OF SOURCES</div>
            <div style={{ fontSize: 14, color: '#a63020' }}>These will come from the radio, tv, sirens, text messages, email, social media, or a phone call.</div>
          </div>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px', fontSize: 14, color: 'var(--text1)' }}>
            Your local Civil Defence group may also use apps such as the <strong>Red Cross Hazards App</strong> to share emergency updates and warnings. Ask your local group which ones it uses.
            <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>
              Source: <a href="https://civildefence.govt.nz/cdem-sector/consistent-messages/readiness" target="_blank" rel="noopener noreferrer">Civil Defence: get prepared to respond to an emergency</a> (the page shows no date)
            </div>
          </div>
        </div>
      )}

      {/* ── SKILLED PEOPLE ────────────────────────────────────────────────── */}
      {section === 'skilled_people' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {SKILL_LISTS.map(renderPersonList)}

          <div>
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text1)' }}>Specialised Skills</div>
              <div style={{ fontSize: 14, color: 'var(--text3)' }}>People with specialised skills -- doctor, nurse, engineer, heavy vehicle licence, and any others.</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {SPECIALISED_SKILLS_FIXED.map(skillType => {
                const person = specialisedSkillsPeople.find(p => p.skill_type === skillType);
                return person
                  ? <PersonRow key={skillType} person={person} />
                  : <AddSlotRow key={skillType} label={skillType} onClick={() => openAddPerson('specialised_skill', skillType)} />;
              })}
              {customSpecialisedSkills.map(person => <PersonRow key={person.id} person={person} />)}
            </div>
            <button
              onClick={() => openAddPerson('specialised_skill')}
              className="btn-secondary"
              style={{ fontSize: 14, marginTop: 10 }}
            >
              + Add another skill
            </button>
          </div>
        </div>
      )}

      {/* ── CONTACTS ──────────────────────────────────────────────────────── */}
      {section === 'contacts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {CONTACT_LISTS.map(renderPersonList)}
        </div>
      )}

      {/* ── WELFARE CHECK ─────────────────────────────────────────────────────
          Whānau who may need checking on or help in an emergency (e.g.
          kaumātua). Private: trustees only, tick-box needs, consent
          required, printed separately from the Emergency Guide. */}
      {/* ── CAN WE HOST? ──────────────────────────────────────────────────── */}
      {section === 'capacity' && (
        <HostingCapacity
          settingsId={settingsId}
          row={capacity}
          available={capacityAvailable}
          onSaved={saved => setCapacity(prev => ({ ...(prev || {}), ...saved }))}
        />
      )}

      {section === 'welfare' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 14, color: 'var(--text3)', maxWidth: 600 }}>
              Whānau who may need checking on or help in an emergency, like kaumātua living alone. Add someone only when they, or their whānau, know and agree. Record what help they need, not medical details. Only trustees can see this list.
            </div>
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              <button className="btn-secondary" onClick={printWelfareList} style={{ fontSize: 14 }}>🖨️ Print list</button>
              <button className="btn-primary" onClick={openAddWelfare} style={{ fontSize: 14 }}>+ Add Person</button>
            </div>
          </div>
          {sortedWelfare.length === 0 ? (
            <div className="empty-state"><div className="emoji">🤝</div><div>No one on the welfare list yet</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sortedWelfare.map(w => {
                const entityName = w.entity_id ? entities.find(e => e.id === w.entity_id)?.name : null;
                const checker = w.checker_id ? people.find(p => p.id === w.checker_id) : null;
                return (
                  <div key={w.id} className="panel" style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text1)', marginBottom: 4 }}>
                          {w.full_name}
                          {w.phone && <span style={{ fontWeight: 400, color: 'var(--text3)', marginLeft: 10 }}>{w.phone}</span>}
                          {entityName && <span style={{ fontWeight: 400, color: 'var(--text3)', marginLeft: 10 }}>· {entityName}</span>}
                        </div>
                        {w.usual_location && <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 4 }}>📍 {w.usual_location}</div>}
                        {(w.needs || []).length > 0 && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                            {w.needs.map(k => (
                              <span key={k} style={{ fontSize: 12, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, padding: '2px 10px', color: 'var(--text2)' }}>
                                {WELFARE_NEEDS.find(n => n.key === k)?.label || k}
                              </span>
                            ))}
                          </div>
                        )}
                        {w.notes && <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 4 }}>{w.notes}</div>}
                        <div style={{ fontSize: 13, color: 'var(--text3)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                          <span>👤 Checked by: {checker ? checker.full_name : 'not assigned'}</span>
                          <span style={{ color: w.last_checked ? 'var(--text3)' : 'var(--danger)' }}>🕒 Last checked: {w.last_checked ? fmtDate(w.last_checked) : 'not yet'}</span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
                        <button onClick={() => markWelfareChecked(w)} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontWeight: 600 }}>
                          ✓ Checked today
                        </button>
                        <button onClick={() => openEditWelfare(w)} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontWeight: 600 }}>
                          Edit
                        </button>
                        <button onClick={() => deleteWelfare(w)} style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}>Delete</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── RESPONSE HISTORY (Post #13) ──────────────────────────────────────
          Real, dated proof of what the marae has actually done -- kept
          deliberately separate from Compliance's Incident Register, which
          is framed entirely as an adverse-event/H&S log. */}
      {section === 'response_history' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14, gap: 12 }}>
            <div style={{ fontSize: 14, color: 'var(--text3)', maxWidth: 560 }}>
              Real, dated instances of this marae actually responding to or supporting the community during an emergency — sheltering people, providing meals, welfare checks. This is proof of service, not preparedness, and belongs here rather than the Incident Register.
            </div>
            <button className="btn-primary" onClick={openAddEvent} style={{ fontSize: 14, flexShrink: 0 }}>
              + Add Record
            </button>
          </div>
          {responseEvents.length === 0 ? (
            <div className="empty-state"><div className="emoji">📖</div><div>No response history recorded yet</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {responseEvents.map(event => (
                <div key={event.id} className="panel" style={{ padding: '14px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)', marginBottom: 4 }}>
                        {event.event_name} <span style={{ fontWeight: 400, color: 'var(--text3)' }}>· {fmtDate(event.event_date)}</span>
                      </div>
                      <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 6 }}>{event.description}</div>
                      <div style={{ fontSize: 13, color: 'var(--text3)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                        {event.people_served != null && <span>👥 ~{event.people_served} people served</span>}
                        {event.duration_days != null && <span>📅 {event.duration_days} day{event.duration_days !== 1 ? 's' : ''}</span>}
                        {event.document_url && <button onClick={() => openSignedUrl('emergency-response-evidence', event.document_url)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', fontSize: 13, padding: 0 }}>📎 Evidence</button>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button onClick={() => openEditEvent(event)} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontWeight: 600 }}>
                        Edit
                      </button>
                      <button onClick={() => deleteEvent(event.id)} style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}>Delete</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── MAP ───────────────────────────────────────────────────────────── */}
      {section === 'building' && <BuildingPlans entities={entities} />}

      {section === 'map' && (
        <div>
          <div style={{ fontSize: 14, color: 'var(--text3)', maxWidth: 640, marginBottom: 20 }}>
            A simple map of the marae's real location, with key emergency features marked. Points are added by hand — nothing here is automatically located. "Muster / Evacuation Point" marks a rally point, not a routed evacuation path.
          </div>

          {/* Marae location */}
          <div className="panel" style={{ padding: '16px 18px', marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)', marginBottom: 10 }}>Marae Location</div>
            {editingLocation ? (
              <div>
                <FormError message={locationError} />
                <div className="form-group">
                  <label className="form-label">Search for your marae</label>
                  <input
                    ref={searchInputRef}
                    className="form-input"
                    placeholder={placesReady ? "Type your marae's name or address..." : 'Search not available — Google Maps API key not configured'}
                    disabled={!placesReady}
                  />
                </div>
                {!placesReady && (
                  <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 8 }}>
                    Search isn't available yet. You can still set your location manually below.
                  </div>
                )}
                <div style={{ fontSize: 12, color: 'var(--text3)', fontWeight: 600, margin: '10px 0 8px' }}>
                  {placesReady ? 'Or enter coordinates manually' : 'Enter coordinates manually'}
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Latitude</label>
                    <input className="form-input" value={locationForm.latitude} onChange={e => setLocationForm(f => ({ ...f, latitude: e.target.value }))} placeholder="e.g. -37.0082" style={{ width: 160 }} />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Longitude</label>
                    <input className="form-input" value={locationForm.longitude} onChange={e => setLocationForm(f => ({ ...f, longitude: e.target.value }))} placeholder="e.g. 174.8860" style={{ width: 160 }} />
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 14 }}>
                  Find your coordinates: right-click your marae's location on Google Maps, then click the numbers shown — they copy straight to your clipboard.
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={() => setEditingLocation(false)} className="btn-secondary">Cancel</button>
                  <button onClick={handleSaveLocation} className="btn-primary" disabled={locationSaving}>
                    {locationSaving ? 'Saving...' : 'Save Location'}
                  </button>
                </div>
              </div>
            ) : maraeLat != null && maraeLng != null ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ fontSize: 14, color: 'var(--text2)', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span>{maraeLat}, {maraeLng}</span>
                  <a href={`https://www.google.com/maps?q=${maraeLat},${maraeLng}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: 'var(--brand)', fontWeight: 600 }}>
                    View on Google Maps
                  </a>
                </div>
                <button onClick={openEditLocation} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontWeight: 600 }}>
                  Edit
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ fontSize: 14, color: 'var(--text3)' }}>Marae location not set yet.</div>
                <button className="btn-primary" onClick={openEditLocation} style={{ fontSize: 14 }}>Set Location</button>
              </div>
            )}
          </div>

          {/* Static map preview */}
          {maraeLat != null && maraeLng != null && (
            (() => {
              const mapUrl = buildStaticMapUrl(maraeLat, maraeLng, mapPoints);
              return mapUrl ? (
                <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)', marginBottom: 20 }}>
                  <img src={mapUrl} alt="Map of marae location and marked emergency points" style={{ width: '100%', display: 'block' }} />
                </div>
              ) : (
                <div className="panel" style={{ padding: '14px 16px', marginBottom: 20, fontSize: 13, color: 'var(--text3)' }}>
                  Map preview not available — Google Maps API key not configured.
                </div>
              );
            })()
          )}

          {/* Points list */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)' }}>Marked Points</div>
            <button className="btn-primary" onClick={openAddPoint} style={{ fontSize: 14 }}>+ Add Point</button>
          </div>
          {mapPoints.length === 0 ? (
            <div className="empty-state"><div className="emoji">🗺️</div><div>No points added yet</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {mapPoints.map(point => {
                const typeInfo = POINT_TYPES.find(t => t.value === point.point_type);
                const entityName = point.entity_id ? entities.find(e => e.id === point.entity_id)?.name : null;
                return (
                  <div key={point.id} className="panel" style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text1)', marginBottom: 4 }}>
                          {point.label} <span style={{ fontWeight: 400, color: 'var(--text3)' }}>· {typeInfo?.label || point.point_type}</span>
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--text3)' }}>
                          {point.latitude}, {point.longitude}
                          {entityName && ` · ${entityName}`}
                        </div>
                        {point.notes && <div style={{ fontSize: 14, color: 'var(--text2)', marginTop: 6 }}>{point.notes}</div>}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button onClick={() => openEditPoint(point)} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontWeight: 600 }}>
                          Edit
                        </button>
                        <button onClick={() => deletePoint(point.id)} style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: '1px solid #f0b8b0', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}>Delete</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── POINT MODAL ──────────────────────────────────────────────────── */}
      {showPointModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 480, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editPoint ? 'Edit Point' : 'Add Point'}
              </h2>
              <button onClick={() => setShowPointModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <FormError message={pointError} />

            <div className="form-group">
              <label className="form-label">Type</label>
              <select className="form-input" value={pointForm.point_type} onChange={e => setPointForm(f => ({ ...f, point_type: e.target.value }))}>
                {POINT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Label *</label>
              <input className="form-input" value={pointForm.label} onChange={e => setPointForm(f => ({ ...f, label: e.target.value }))} placeholder="e.g. Rainwater tank, north side" />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label">Latitude *</label>
                <input className="form-input" value={pointForm.latitude} onChange={e => setPointForm(f => ({ ...f, latitude: e.target.value }))} placeholder="e.g. -37.0082" />
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label">Longitude *</label>
                <input className="form-input" value={pointForm.longitude} onChange={e => setPointForm(f => ({ ...f, longitude: e.target.value }))} placeholder="e.g. 174.8860" />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Notes</label>
              <textarea className="form-input" rows={2} value={pointForm.notes} onChange={e => setPointForm(f => ({ ...f, notes: e.target.value }))} style={{ resize: 'vertical' }} />
            </div>
            {entities.length > 0 && (
              <div className="form-group">
                <label className="form-label">Entity</label>
                <select className="form-input" value={pointForm.entity_id} onChange={e => setPointForm(f => ({ ...f, entity_id: e.target.value }))}>
                  <option value="">— Shared (all entities) —</option>
                  {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                </select>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowPointModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSavePoint} className="btn-primary" disabled={pointSaving}>
                {pointSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── HAZARD MODAL ──────────────────────────────────────────────────── */}
      {showHazardModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 520, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editHazard?.hazard_type}
              </h2>
              <button onClick={() => setShowHazardModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <div className="form-group">
              <label className="form-label">Likely Impact</label>
              <textarea className="form-input" rows={3} value={hazardForm.likely_impact} onChange={e => setHazardForm(f => ({ ...f, likely_impact: e.target.value }))} style={{ resize: 'vertical' }} />
            </div>
            <div className="form-group">
              <label className="form-label">What to do</label>
              <textarea className="form-input" rows={3} value={hazardForm.what_to_do} onChange={e => setHazardForm(f => ({ ...f, what_to_do: e.target.value }))} style={{ resize: 'vertical' }} />
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowHazardModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSaveHazard} className="btn-primary" disabled={hazardSaving}>
                {hazardSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── PERSON MODAL ──────────────────────────────────────────────────── */}
      {showPersonModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 480, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editPerson ? 'Edit Contact' : 'Add Contact'}
              </h2>
              <button onClick={() => setShowPersonModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <FormError message={personError} />

            {personForm.role_category === 'specialised_skill' && (
              <div className="form-group">
                <label className="form-label">Skill</label>
                <input
                  className="form-input"
                  value={personForm.skill_type}
                  disabled={!skillTypeEditable}
                  onChange={e => setPersonForm(f => ({ ...f, skill_type: e.target.value }))}
                  placeholder="e.g. Welder, Chainsaw operator"
                  style={!skillTypeEditable ? { background: 'var(--surface2)', color: 'var(--text3)' } : undefined}
                />
              </div>
            )}
            <div className="form-group">
              <label className="form-label">Name *</label>
              <input className="form-input" value={personForm.full_name} onChange={e => setPersonForm(f => ({ ...f, full_name: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input className="form-input" value={personForm.phone} onChange={e => setPersonForm(f => ({ ...f, phone: e.target.value }))} />
            </div>
            {entities.length > 0 && (
              <div className="form-group">
                <label className="form-label">Entity</label>
                <select className="form-input" value={personForm.entity_id} onChange={e => setPersonForm(f => ({ ...f, entity_id: e.target.value }))}>
                  <option value="">— Shared (all entities) —</option>
                  {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                </select>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowPersonModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSavePerson} className="btn-primary" disabled={personSaving}>
                {personSaving ? 'Saving...' : editPerson ? 'Save Changes' : 'Add Contact'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── WELFARE MODAL ─────────────────────────────────────────────────── */}
      {showWelfareModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 560, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editWelfare ? 'Edit Welfare Record' : 'Add to Welfare List'}
              </h2>
              <button onClick={() => setShowWelfareModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <FormError message={welfareError} />

            {!editWelfare && contactChoices.length > 0 && (
              <div className="form-group">
                <label className="form-label">Pick from Contacts (optional)</label>
                <select
                  className="form-input"
                  value=""
                  onChange={e => {
                    const c = contactChoices.find(x => x.key === e.target.value);
                    if (c) setWelfareForm(f => ({ ...f, full_name: c.full_name, phone: c.phone }));
                  }}
                >
                  <option value="">— Choose someone already in Contacts —</option>
                  {contactChoices.map(c => <option key={c.key} value={c.key}>{c.full_name}</option>)}
                </select>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Fills in their name and phone only. The welfare details below are kept in this private list, not in Contacts.</div>
              </div>
            )}

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Name *</label>
                <input className="form-input" value={welfareForm.full_name} onChange={e => setWelfareForm(f => ({ ...f, full_name: e.target.value }))} />
              </div>
              <div className="form-group">
                <label className="form-label">Phone</label>
                <input className="form-input" value={welfareForm.phone} onChange={e => setWelfareForm(f => ({ ...f, phone: e.target.value }))} />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Where to find them</label>
              <input className="form-input" value={welfareForm.usual_location} onChange={e => setWelfareForm(f => ({ ...f, usual_location: e.target.value }))} placeholder="e.g. 12 Marae Rd, blue house at the end of the road" />
            </div>
            <div className="form-group">
              <label className="form-label">Help they may need</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {WELFARE_NEEDS.map(n => (
                  <label key={n.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text2)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={welfareForm.needs.includes(n.key)}
                      onChange={e => setWelfareForm(f => ({ ...f, needs: e.target.checked ? [...f.needs, n.key] : f.needs.filter(k => k !== n.key) }))}
                    />
                    {n.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Short note</label>
              <textarea className="form-input" rows={2} value={welfareForm.notes} onChange={e => setWelfareForm(f => ({ ...f, notes: e.target.value }))} placeholder="e.g. Whānau next door has a key. Please don't record medical conditions or diagnoses." style={{ resize: 'vertical' }} />
            </div>
            <div className="form-group">
              <label className="form-label">Who will check on them?</label>
              <select className="form-input" value={welfareForm.checker_id} onChange={e => setWelfareForm(f => ({ ...f, checker_id: e.target.value }))}>
                <option value="">— Not assigned yet —</option>
                {people.filter(p => p.role_category === 'emergency_contact').map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Pick from your Emergency Contacts. Add them on the Contacts tab first if they are not listed.</div>
            </div>
            {entities.length > 0 && (
              <div className="form-group">
                <label className="form-label">Entity</label>
                <select className="form-input" value={welfareForm.entity_id} onChange={e => setWelfareForm(f => ({ ...f, entity_id: e.target.value }))}>
                  <option value="">— Shared (all entities) —</option>
                  {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                </select>
              </div>
            )}
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 14, color: 'var(--text1)', cursor: 'pointer', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px' }}>
              <input type="checkbox" style={{ marginTop: 3 }} checked={welfareForm.consent_confirmed} onChange={e => setWelfareForm(f => ({ ...f, consent_confirmed: e.target.checked }))} />
              <span>This person (or their whānau) knows they are on this list and has agreed. *</span>
            </label>

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowWelfareModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSaveWelfare} className="btn-primary" disabled={welfareSaving}>
                {welfareSaving ? 'Saving...' : editWelfare ? 'Save Changes' : 'Add Person'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── RESPONSE EVENT MODAL ──────────────────────────────────────────── */}
      {showEventModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 560, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                {editEvent ? 'Edit Response Record' : 'Add Response Record'}
              </h2>
              <button onClick={() => setShowEventModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            <FormError message={eventError} />

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Date *</label>
                <input type="date" className="form-input" value={eventForm.event_date} onChange={e => setEventForm(f => ({ ...f, event_date: e.target.value }))} />
              </div>
              <div className="form-group">
                <label className="form-label">Event Name *</label>
                <input className="form-input" value={eventForm.event_name} onChange={e => setEventForm(f => ({ ...f, event_name: e.target.value }))} placeholder="e.g. Cyclone Vaianu" />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">What did the marae do? *</label>
              <textarea className="form-input" rows={3} value={eventForm.description} onChange={e => setEventForm(f => ({ ...f, description: e.target.value }))} placeholder="e.g. Sheltered whānau overnight, provided meals, ran welfare checks" style={{ resize: 'vertical' }} />
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Approx. People Served</label>
                <input type="number" min="0" className="form-input" value={eventForm.people_served} onChange={e => setEventForm(f => ({ ...f, people_served: e.target.value }))} placeholder="e.g. 40" />
              </div>
              <div className="form-group">
                <label className="form-label">Duration (days)</label>
                <input type="number" min="0" className="form-input" value={eventForm.duration_days} onChange={e => setEventForm(f => ({ ...f, duration_days: e.target.value }))} placeholder="e.g. 3" />
              </div>
            </div>
            {entities.length > 0 && (
              <div className="form-group">
                <label className="form-label">Entity</label>
                <select className="form-input" value={eventForm.entity_id} onChange={e => setEventForm(f => ({ ...f, entity_id: e.target.value }))}>
                  <option value="">— Shared (all entities) —</option>
                  {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                </select>
              </div>
            )}
            <div className="form-group">
              <label className="form-label">Evidence</label>
              <input type="file" ref={eventFileRef} style={{ display: 'none' }} accept=".pdf,.jpg,.jpeg,.png" onChange={e => setEventFile(e.target.files[0] || null)} />
              <button type="button" onClick={() => eventFileRef.current?.click()} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 16px', fontSize: 13, cursor: 'pointer', color: 'var(--text2)' }}>
                {eventFile ? `📎 ${eventFile.name}` : editEvent?.document_name ? `📎 ${editEvent.document_name} (replace)` : '📎 Choose evidence (photo, media coverage, letter)'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowEventModal(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSaveEvent} className="btn-primary" disabled={eventSaving}>
                {eventSaving ? 'Saving...' : editEvent ? 'Save Changes' : 'Add Record'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
