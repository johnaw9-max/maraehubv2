import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { fetchXeroFinancials } from '../lib/xero';
import PrivacyPolicy from './PrivacyPolicy';
import RoleSetupModal from './RoleSetup';
import { fetchAssignableItems, fetchTrusteeDecisions, reassignItems } from '../lib/trusteeWorkload';
import { functionErrorMessage } from '../lib/functionErrorMessage';
import RecordsExport from './RecordsExport';
import PasswordInput from './PasswordInput';
import { copyText, signInMessage } from '../lib/copyText';

import { TrusteeHandoverModal } from './HandoverPackPanel';
const ROLE_NOTES_ON = process.env.REACT_APP_ROLE_NOTES === 'on';

const EMPTY_FORM = {
  marae_name: '', location: '', iwi: '', hapu: '', phone: '', email: '', website: '',
  payment_details: '',
  automation_level: 'assisted',
  reminders_paused: false,
  ai_drafting_enabled: false,
};

const ALL_TOOLS = [
  { key: 'maraehub',    emoji: '✅', name: 'MaraeHub',       job: 'Compliance & Governance',      who: 'Secretary' },
  { key: 'marae_online',emoji: '📅', name: 'Marae Online',   job: 'Bookings & Hire',               who: 'Bookings Coordinator' },
  { key: 'board_pro',   emoji: '📋', name: 'Board Pro',       job: 'Meeting Minutes & Reports',     who: 'Secretary' },
  { key: 'teams',       emoji: '💬', name: 'Microsoft Teams', job: 'Day-to-Day Communication',      who: 'All Trustees' },
  { key: 'sharepoint',  emoji: '📁', name: 'SharePoint',      job: 'Document Storage',              who: 'Secretary' },
  { key: 'xero',        emoji: '💰', name: 'Xero',            job: 'Accounting & Invoicing',        who: 'Treasurer' },
  { key: 'outlook',     emoji: '📧', name: 'Outlook',         job: 'Shared Email',                  who: 'Secretary' },
];

const XERO_ERROR_MESSAGES = {
  denied: 'You declined the Xero connection request.',
  missing_params: 'The connection attempt was incomplete — please try again.',
  invalid_state: 'The connection link expired or was invalid — please try connecting again.',
  token_exchange: 'Xero could not verify the connection — please try again.',
  tenant_lookup: 'Could not retrieve your Xero organisation details — please try again.',
  select_one_org: 'MaraeHub currently only supports connecting one Xero organisation at a time.',
  save_failed: 'The connection succeeded with Xero, but saving it failed — please try again.',
  needs_confirmation: 'A Xero connection already exists — reconnecting requires confirmation.',
  unexpected: 'Something unexpected went wrong — please try again.',
};

const GOOGLE_ERROR_MESSAGES = {
  denied: 'You declined the Google connection request.',
  missing_params: 'The connection attempt was incomplete — please try again.',
  invalid_state: 'The connection link expired or was invalid — please try connecting again.',
  token_exchange: 'Google could not verify the connection — please try again.',
  save_failed: 'The connection succeeded with Google, but saving it failed — please try again.',
  needs_confirmation: 'A Google Calendar connection already exists — reconnecting requires confirmation.',
  unexpected: 'Something unexpected went wrong — please try again.',
};

// The screen's own name where an app calls it something else (e.g. Maintenance Schedule).
const SCREEN_LABEL = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';

const NOTIF_LABELS = [
  { key: 'bookings',   icon: '📅', label: 'Booking Reminders',    desc: '48 hours before a confirmed booking' },
  { key: 'compliance', icon: '✅', label: SCREEN_LABEL === 'Compliance' ? 'Compliance Alerts' : SCREEN_LABEL + ' Alerts', desc: 'Items due within 30 days' },
  { key: 'grants',     icon: '💰', label: 'Grant Deadlines',       desc: 'Deadlines within 14 days' },
  { key: 'actions',    icon: '📝', label: 'Overdue Actions',       desc: 'Meeting actions overdue by 7+ days' },
  { key: 'goals',      icon: '🎯', label: 'Goal Status Changes',   desc: 'Goals marked At Risk or Completed' },
  { key: 'jobs_email', icon: '📋', label: 'My Jobs Email',         desc: 'One email a week, and one after a hui, listing your jobs' },
];

const SETTINGS_TABS = [
  { key: 'settings', label: 'Settings' },
  { key: 'privacy',  label: 'Privacy & Data' },
];

export default function MaraeSettings({ profile, isAdmin }) {
  const [activeSubTab, setActiveSubTab] = useState('settings');
  const [form, setForm] = useState(EMPTY_FORM);
  const [settingsId, setSettingsId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  // Marae Profile — entities, contacts, tools
  const [profileEntities, setProfileEntities] = useState([]);  // [{name, type, reg_number, ird_number, charities_number}]
  const [profileContacts, setProfileContacts] = useState({ chairman_email: '', secretary_email: '', phone: '', address: '', accountant: '', lawyer: '' });
  const [toolsConfig, setToolsConfig] = useState([]);           // array of tool keys
  const [subCommittees, setSubCommittees] = useState([]);       // [{name, lead, members}]
  const [customTools, setCustomTools] = useState([]);           // [{name, job, who}]
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState(false);

  // Xero connection state
  const [xeroStatus, setXeroStatus] = useState(null); // null = loading
  const [xeroBanner, setXeroBanner] = useState(null); // null | 'connected' | 'error'
  const [xeroBannerReason, setXeroBannerReason] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [xeroActionError, setXeroActionError] = useState('');

  // Google Calendar connection state (14yhc7knp50)
  const [googleStatus, setGoogleStatus] = useState(null); // null = loading
  const [googleBanner, setGoogleBanner] = useState(null); // null | 'connected' | 'error' | 'needs_confirmation'
  const [googleBannerReason, setGoogleBannerReason] = useState('');
  const [googleConnecting, setGoogleConnecting] = useState(false);
  const [googleDisconnecting, setGoogleDisconnecting] = useState(false);
  const [googleActionError, setGoogleActionError] = useState('');

  // Notification preferences
  const [notifPrefs, setNotifPrefs] = useState({ bookings: true, compliance: true, grants: true, actions: true, goals: true, jobs_email: true });
  const [notifSaving, setNotifSaving] = useState(false);
  const [notifSuccess, setNotifSuccess] = useState(false);

  // Trustee permissions state
  const [trustees, setTrustees] = useState([]);
  const [trusteePermsLoading, setTrusteePermsLoading] = useState(false);
  const [trusteePermsError, setTrusteePermsError] = useState('');
  const [trusteePermsSuccess, setTrusteePermsSuccess] = useState('');

  // Workflow templates, incl. the shared "Role Setup" template
  const [workflowTemplates, setWorkflowTemplates] = useState([]);

  // Entity assignments state
  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState('');
  const [togglingKey, setTogglingKey] = useState(null);

  // Entities
  const [entities, setEntities] = useState([]);
  const [entitiesLoading, setEntitiesLoading] = useState(false);
  const [entitiesError, setEntitiesError] = useState('');
  const [newEntityName, setNewEntityName] = useState('');
  const [addingEntity, setAddingEntity] = useState(false);
  const [editingEntityId, setEditingEntityId] = useState(null);
  const [editingEntityName, setEditingEntityName] = useState('');
  const [renamingEntity, setRenamingEntity] = useState(false);
  const [banningId, setBanningId] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetCustomPw, setResetCustomPw] = useState('');
  const [resetConfirmTarget, setResetConfirmTarget] = useState(null);
  const [messageCopied, setMessageCopied] = useState(false);
  const [resettingId, setResettingId] = useState(null);

  // Offboarding / handover (86d44q123, Steps 2-4)
  const [offboardTarget, setOffboardTarget] = useState(null);
  const [offboardItems, setOffboardItems] = useState([]);
  const [offboardLoading, setOffboardLoading] = useState(false);
  const [offboardReassignTo, setOffboardReassignTo] = useState('');
  const [offboardReassigning, setOffboardReassigning] = useState(false);
  const [offboardError, setOffboardError] = useState('');

  const [roleSetupTarget, setRoleSetupTarget] = useState(null);

  const [handoverTarget, setHandoverTarget] = useState(null);
  const [handoverItems, setHandoverItems] = useState([]);
  const [handoverDecisions, setHandoverDecisions] = useState([]);
  const [handoverLoading, setHandoverLoading] = useState(false);
  const [handoverNotes, setHandoverNotes] = useState('');
  const entityLimitReached = entities.length >= 3;

  // Invite trustee state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteSuccess, setInviteSuccess] = useState('');
  const [inviteError, setInviteError] = useState('');

  // Add trustee directly state
  const EMPTY_ADD = { fullName: '', email: '', title: '', permissionLevel: 'standard' };
  const [addForm, setAddForm]       = useState(EMPTY_ADD);
  const [addSaving, setAddSaving]   = useState(false);
  const [addError, setAddError]     = useState('');
  const [addSuccess, setAddSuccess] = useState(null);

  // Change password state
  const [pwNew, setPwNew]         = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwSaving, setPwSaving]   = useState(false);
  const [pwSuccess, setPwSuccess] = useState(false);
  const [pwError, setPwError]     = useState('');
  const [expandedInfo, setExpandedInfo] = useState(null);

  // Checklist template state
  const [templates, setTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [newItem, setNewItem] = useState('');
  const [addingItem, setAddingItem] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editLabel, setEditLabel] = useState('');
  const [templateError, setTemplateError] = useState('');

  useEffect(() => {
    fetchSettings();
    fetchTemplates();
    if (profile?.id) fetchNotifPrefs(profile.id);
    if (isAdmin) { fetchTrustees(); fetchAssignments(); fetchWorkflowTemplates(); }
    fetchEntities();
    fetchXeroStatus();
    fetchGoogleStatus();

    const params = new URLSearchParams(window.location.search);
    const xeroParam = params.get('xero');
    if (xeroParam === 'connected' || xeroParam === 'error') {
      setXeroBanner(xeroParam);
      setXeroBannerReason(params.get('reason') || '');
      window.history.replaceState(null, '', window.location.pathname);
    }

    const googleParam = params.get('google');
    if (googleParam === 'connected' || googleParam === 'error' || googleParam === 'needs_confirmation') {
      setGoogleBanner(googleParam);
      setGoogleBannerReason(params.get('reason') || '');
      window.history.replaceState(null, '', window.location.pathname);
      if (googleParam === 'connected') fetchGoogleStatus();
    }

    // Deep-link scroll target, e.g. #email-notifications from the "Manage
    // your email preferences" link in notify-trustees emails. Deferred a
    // tick so the section has actually rendered before scrolling to it.
    if (window.location.hash) {
      setTimeout(() => {
        document.querySelector(window.location.hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 0);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchXeroStatus() {
    const result = await fetchXeroFinancials();
    setXeroStatus(result);
  }

  async function handleConnectXero() {
    setConnecting(true);
    setXeroActionError('');
    const { data, error } = await supabase.functions.invoke('xero-callback?action=authorize', { method: 'GET' });
    if (error || !data?.authorizeUrl) {
      setXeroActionError('Could not start the Xero connection — please try again.');
      setConnecting(false);
      return;
    }
    window.location.href = data.authorizeUrl;
  }

  async function handleDisconnectXero() {
    if (!window.confirm('Disconnect from Xero? Board View and the Finance tab will switch back to MaraeHub\'s built-in finance module immediately. Your data in Xero itself is not affected, and you can reconnect at any time.')) return;
    setDisconnecting(true);
    setXeroActionError('');
    const { error } = await supabase.functions.invoke('xero-callback?action=disconnect', { method: 'POST' });
    setDisconnecting(false);
    if (error) {
      setXeroActionError('Could not disconnect — please try again.');
      return;
    }
    setXeroStatus({ status: 'not_connected' });
  }

  async function fetchGoogleStatus() {
    const { data, error } = await supabase.functions.invoke('google-calendar-callback?action=status', { method: 'GET' });
    if (error) { setGoogleStatus({ status: 'error' }); return; }
    setGoogleStatus(data?.connected ? { status: 'connected', googleEmail: data.googleEmail } : { status: 'not_connected' });
  }

  async function handleConnectGoogle() {
    setGoogleConnecting(true);
    setGoogleActionError('');
    const { data, error } = await supabase.functions.invoke('google-calendar-callback?action=authorize', { method: 'GET' });
    if (error || !data?.authorizeUrl) {
      setGoogleActionError('Could not start the Google Calendar connection — please try again.');
      setGoogleConnecting(false);
      return;
    }
    window.location.href = data.authorizeUrl;
  }

  async function handleDisconnectGoogle() {
    if (!window.confirm('Disconnect Google Calendar? Hui dates you have already synced will stay on your calendar, but future syncs will stop until you reconnect.')) return;
    setGoogleDisconnecting(true);
    setGoogleActionError('');
    const { error } = await supabase.functions.invoke('google-calendar-callback?action=disconnect', { method: 'POST' });
    setGoogleDisconnecting(false);
    if (error) {
      setGoogleActionError('Could not disconnect — please try again.');
      return;
    }
    setGoogleStatus({ status: 'not_connected' });
  }

  async function fetchNotifPrefs(userId) {
    const { data } = await supabase.from('profiles').select('notification_prefs').eq('id', userId).single();
    if (data?.notification_prefs) setNotifPrefs({ ...notifPrefs, ...data.notification_prefs });
  }

  async function saveNotifPrefs() {
    if (!profile?.id) return;
    setNotifSaving(true);
    await supabase.from('profiles').update({ notification_prefs: notifPrefs }).eq('id', profile.id);
    setNotifSaving(false);
    setNotifSuccess(true);
    setTimeout(() => setNotifSuccess(false), 3000);
  }

  async function fetchSettings() {
    setLoading(true);
    const { data } = await supabase.from('marae_settings').select('*').limit(1).single();
    if (data) {
      setSettingsId(data.id);
      setForm({
        marae_name: data.marae_name || '',
        location: data.location || '',
        iwi: data.iwi || '',
        hapu: data.hapu || '',
        phone: data.phone || '',
       email: data.email || '',
        website: data.website || '',
        payment_details: data.payment_details || '',
        automation_level: data.automation_level || 'assisted',
        reminders_paused: data.reminders_paused === true,
        ai_drafting_enabled: data.ai_drafting_enabled === true,
        gst_registered: data.gst_registered === true,
      });
      setProfileEntities(data.entities || []);
      setProfileContacts(data.contacts || { chairman_email: '', secretary_email: '', phone: '', address: '', accountant: '', lawyer: '' });
      setToolsConfig(data.tools_config || []);
      setSubCommittees(data.sub_committees || []);
      setCustomTools(data.custom_tools || []);
    }
    setLoading(false);
  }

  async function saveMaraeProfile() {
    setProfileSaving(true); setProfileSuccess(false);
    await supabase.from('marae_settings').update({
      entities: profileEntities,
      contacts: profileContacts,
      tools_config: toolsConfig,
      sub_committees: subCommittees,
      custom_tools: customTools,
      updated_at: new Date().toISOString(),
    }).eq('id', settingsId);
    setProfileSaving(false); setProfileSuccess(true);
    setTimeout(() => setProfileSuccess(false), 3000);
  }

  async function fetchTemplates() {
    setTemplatesLoading(true);
    const { data } = await supabase
      .from('checklist_templates')
      .select('*')
      .order('sort_order', { ascending: true });
    setTemplates(data || []);
    setTemplatesLoading(false);
  }

  async function handleSave() {
    if (!form.marae_name.trim()) { setError('Marae name is required'); return; }
    setSaving(true); setError(''); setSuccess(false);
    const payload = { ...form, updated_at: new Date().toISOString() };
    const { error } = settingsId
      ? await supabase.from('marae_settings').update(payload).eq('id', settingsId)
      : await supabase.from('marae_settings').insert(payload);
    if (error) { setError(error.message); setSaving(false); return; }
    setSuccess(true);
    setSaving(false);
    setTimeout(() => setSuccess(false), 3000);
  }

  async function handleAddItem() {
    if (!newItem.trim()) return;
    setAddingItem(true); setTemplateError('');
    const maxOrder = templates.length ? Math.max(...templates.map(t => t.sort_order || 0)) : 0;
    const { error } = await supabase.from('checklist_templates').insert({
      label: newItem.trim(),
      sort_order: maxOrder + 1,
      active: true,
    });
    if (error) { setTemplateError(error.message); setAddingItem(false); return; }
    setNewItem('');
    setAddingItem(false);
    fetchTemplates();
  }

  async function handleBulkAddItems(lines) {
    const clean = lines.map(l => l.trim()).filter(Boolean);
    if (!clean.length) return;
    setAddingItem(true); setTemplateError('');
    const maxOrder = templates.length ? Math.max(...templates.map(t => t.sort_order || 0)) : 0;
    const rows = clean.map((label, i) => ({ label, sort_order: maxOrder + i + 1, active: true }));
    const { error } = await supabase.from('checklist_templates').insert(rows);
    if (error) { setTemplateError(error.message); setAddingItem(false); return; }
    setNewItem('');
    setAddingItem(false);
    fetchTemplates();
  }

  async function handleSaveEdit(id) {
    if (!editLabel.trim()) return;
    await supabase.from('checklist_templates').update({ label: editLabel.trim() }).eq('id', id);
    setEditingId(null);
    setEditLabel('');
    fetchTemplates();
  }

  async function handleToggleActive(t) {
    await supabase.from('checklist_templates').update({ active: !t.active }).eq('id', t.id);
    fetchTemplates();
  }

  async function handleDeleteItem(id) {
    if (!window.confirm('Remove this checklist item?')) return;
    await supabase.from('checklist_templates').delete().eq('id', id);
    fetchTemplates();
  }

  async function handleMoveItem(idx, direction) {
    const next = [...templates];
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= next.length) return;
    const aOrder = next[idx].sort_order;
    const bOrder = next[swapIdx].sort_order;
    await Promise.all([
      supabase.from('checklist_templates').update({ sort_order: bOrder }).eq('id', next[idx].id),
      supabase.from('checklist_templates').update({ sort_order: aOrder }).eq('id', next[swapIdx].id),
    ]);
    fetchTemplates();
  }

  async function fetchTrustees() {
    setTrusteePermsLoading(true);
    const { data } = await supabase
      .from('profiles')
      .select('id, full_name, email, trustee_role, title')
      .eq('role', 'trustee')
      .order('full_name');
    setTrustees(data || []);
    setTrusteePermsLoading(false);
  }

  async function fetchWorkflowTemplates() {
    const { data } = await supabase.from('workflow_templates').select('id, name').eq('is_active', true);
    setWorkflowTemplates(data || []);
  }

  async function fetchAssignments() {
    setAssignmentsLoading(true);
    const { data } = await supabase.from('trustee_entities').select('profile_id, entity_id');
    setAssignments(data || []);
    setAssignmentsLoading(false);
  }

  async function toggleAssignment(trusteeId, entityId, isAssigned) {
    setAssignmentsError('');
    setTogglingKey(`${trusteeId}:${entityId}`);
    const { error } = isAssigned
      ? await supabase.from('trustee_entities').delete().eq('profile_id', trusteeId).eq('entity_id', entityId)
      : await supabase.from('trustee_entities').insert({ profile_id: trusteeId, entity_id: entityId });
    setTogglingKey(null);
    if (error) { setAssignmentsError(error.message); return; }
    fetchAssignments();
  }

  async function fetchEntities() {
    setEntitiesLoading(true);
    const { data } = await supabase
      .from('entities')
      .select('id, name')
      .order('name');
    setEntities(data || []);
    setEntitiesLoading(false);
  }

  async function createEntity() {
    const name = newEntityName.trim();
    if (!name) { setEntitiesError('Enter a name for the entity'); return; }
    setAddingEntity(true);
    setEntitiesError('');
    const { error } = await supabase.from('entities').insert({ name });
    if (error) { setEntitiesError(error.message); setAddingEntity(false); return; }
    setNewEntityName('');
    await fetchEntities();
    setAddingEntity(false);
  }

  function startRenameEntity(ent) {
    setEditingEntityId(ent.id);
    setEditingEntityName(ent.name);
    setEntitiesError('');
  }

  function cancelRenameEntity() {
    setEditingEntityId(null);
    setEditingEntityName('');
  }

  async function saveRenameEntity() {
    const name = editingEntityName.trim();
    if (!name) { setEntitiesError('Enter a name for the entity'); return; }
    setRenamingEntity(true);
    setEntitiesError('');
    const { error } = await supabase.from('entities').update({ name }).eq('id', editingEntityId);
    if (error) { setEntitiesError(error.message); setRenamingEntity(false); return; }
    setEditingEntityId(null);
    setEditingEntityName('');
    await fetchEntities();
    setRenamingEntity(false);
  }

  async function sendInvite() {
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) { setInviteError('Enter a valid email address'); return; }
    setInviting(true);
    setInviteError('');
    setInviteSuccess('');
    const { data, error } = await supabase.functions.invoke('invite-trustee', {
      body: { email, redirectTo: window.location.origin },
    });
    setInviting(false);
    if (error) { setInviteError(await functionErrorMessage(error, 'Failed to send invite')); return; }
    if (data?.error) { setInviteError(data.error); return; }
    if (data?.alreadyRegistered) {
      setInviteSuccess(`${email} already has an account — they can log in now. Check their role in the list below.`);
    } else {
      setInviteSuccess(`Invite sent to ${email}. They will appear below once they accept.`);
    }
    setInviteEmail('');
    fetchTrustees();
  }

  async function createTrustee() {
    const { fullName, email, title, permissionLevel } = addForm;
    if (!fullName.trim())            { setAddError('Full name is required'); return; }
    if (!email.trim() || !email.includes('@')) { setAddError('Enter a valid email address'); return; }
    setAddSaving(true); setAddError(''); setAddSuccess(null);
    const { data, error } = await supabase.functions.invoke('create-trustee', {
      body: { fullName: fullName.trim(), email: email.trim().toLowerCase(), title: title.trim(), permissionLevel },
    });
    setAddSaving(false);
    if (error) { setAddError(await functionErrorMessage(error, 'Failed to create account')); return; }
    if (data?.error) { setAddError(data.error); return; }
    setAddSuccess({ name: fullName.trim(), email: email.trim().toLowerCase(), tempPassword: data.tempPassword });
    setAddForm(EMPTY_ADD);
    fetchTrustees();
  }

  async function setTrusteeRole(trusteeId, newRole) {
    setTrusteePermsError('');
    if (newRole === 'standard' && trusteeId === profile?.id) {
      const adminCount = trustees.filter(t => t.trustee_role === 'admin').length;
      if (adminCount <= 1) {
        setTrusteePermsError('Cannot demote yourself — you are the only Admin Trustee. Promote another trustee first.');
        return;
      }
    }
    const { error } = await supabase.from('profiles').update({ trustee_role: newRole }).eq('id', trusteeId);
    if (error) { setTrusteePermsError(error.message); return; }
    fetchTrustees();
  }

  const [titleSaved, setTitleSaved] = useState('');
  async function saveTitle(trusteeId, value, before) {
    const next = (value || '').trim().slice(0, 80);
    if (next === (before || '')) return;
    setTrusteePermsError('');
    const { error } = await supabase.from('profiles').update({ title: next || null }).eq('id', trusteeId);
    if (error) { setTrusteePermsError('Could not save the title. Please try again.'); return; }
    setTitleSaved(trusteeId);
    fetchTrustees();
  }

  async function openOffboard(trustee) {
    setOffboardError('');
    setOffboardReassignTo('');
    setOffboardTarget(trustee);
    setOffboardLoading(true);
    const items = await fetchAssignableItems(trustee.full_name || '');
    setOffboardItems(items);
    setOffboardLoading(false);
  }

  async function confirmReassign() {
    if (!offboardReassignTo || offboardItems.length === 0) return;
    setOffboardReassigning(true);
    await reassignItems(offboardItems, offboardReassignTo);
    setOffboardReassigning(false);
    setOffboardItems([]);
  }

  async function confirmBan() {
    const trustee = offboardTarget;
    if (!trustee) return;
    setOffboardError('');
    setBanningId(trustee.id);
    const { data, error } = await supabase.functions.invoke('ban-trustee', {
      body: { trusteeId: trustee.id },
    });
    setBanningId(null);
    if (error) { setOffboardError(error.message || 'Failed to ban trustee'); return; }
    if (data?.error) { setOffboardError(data.error); return; }
    setTrusteePermsSuccess(`${trustee.full_name || trustee.email} has been banned and can no longer log in.`);
    setOffboardTarget(null);
    fetchTrustees();
  }

  function openResetModal(trustee) {
    setResetCustomPw('');
    setResetConfirmTarget(trustee);
  }

  async function copySignInMessage({ name, email, password }) {
    const ok = await copyText(signInMessage({ name, email, password, appUrl: window.location.origin }));
    if (ok) {
      setMessageCopied(true);
      setTimeout(() => setMessageCopied(false), 2500);
    }
  }

  async function confirmResetPassword() {
    const trustee = resetConfirmTarget;
    if (!trustee) return;
    setResettingId(trustee.id);
    setResetConfirmTarget(null);
    const { data, error } = await supabase.functions.invoke('reset-trustee-password', {
      body: { userId: trustee.id, customPassword: resetCustomPw.trim() || null },
    });
    setResettingId(null);
    if (error || data?.error) {
      setTrusteePermsSuccess('');
      alert(data?.error || error?.message || 'Failed to reset password');
      return;
    }
    setResetPassword(data.tempPassword);
    setResetTarget(trustee);
  }

  const [newPackTarget, setNewPackTarget] = useState(null);

  async function openHandover(trustee) {
    if (ROLE_NOTES_ON) { setNewPackTarget(trustee); return; }
    setHandoverNotes('');
    setHandoverTarget(trustee);
    setHandoverLoading(true);
    const [items, decisions] = await Promise.all([
      fetchAssignableItems(trustee.full_name || ''),
      fetchTrusteeDecisions(trustee.full_name || ''),
    ]);
    setHandoverItems(items);
    setHandoverDecisions(decisions);
    setHandoverLoading(false);
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPwError('');
    setPwSuccess(false);
    if (pwNew.length < 8)       { setPwError('Password must be at least 8 characters.'); return; }
    if (pwNew !== pwConfirm)    { setPwError('Passwords do not match.'); return; }
    setPwSaving(true);
    const { error } = await supabase.auth.updateUser({ password: pwNew });
    setPwSaving(false);
    if (error) { setPwError(error.message); return; }
    setPwNew('');
    setPwConfirm('');
    setPwSuccess(true);
    setTimeout(() => setPwSuccess(false), 4000);
  }

  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }

  if (loading) return <div className="loading">Loading settings...</div>;

  return (
    <div style={{ maxWidth: 860 }}>
      {/* Sub-tab navigation */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 24, borderBottom: '2px solid var(--border)', paddingBottom: 0 }}>
        {SETTINGS_TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setActiveSubTab(t.key)}
            style={{
              background: 'none', border: 'none', padding: '8px 18px',
              fontSize: 14, fontWeight: activeSubTab === t.key ? 600 : 400,
              color: activeSubTab === t.key ? 'var(--accent)' : 'var(--text3)',
              borderBottom: activeSubTab === t.key ? '2px solid var(--accent)' : '2px solid transparent',
              marginBottom: -2, cursor: 'pointer', transition: 'color 0.15s',
              fontFamily: activeSubTab === t.key ? 'Playfair Display, serif' : 'DM Sans, sans-serif',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeSubTab === 'privacy' && <PrivacyPolicy />}

      {activeSubTab === 'settings' && <>
      <div style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 22 }}>Settings</h2>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Manage your marae details and system configuration</p>
      </div>

      {/* ── CHECKLIST TEMPLATE ── */}
      <div className="panel">
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Exit Checklist Template
        </div>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>
          These items appear on the exit checklist for all completed bookings. Toggle items off to hide them without deleting.
        </p>

        {templateError && <div className="alert alert-error">{templateError}</div>}

        {templatesLoading ? <div className="loading">Loading...</div> : (
          <>
            {templates.length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 16 }}>No checklist items yet. Add your first item below.</div>
            )}

            {templates.map((t, idx) => (
              <div
                key={t.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px',
                  background: t.active ? 'var(--surface2)' : '#f9f9f9',
                  border: `1px solid ${t.active ? 'var(--border)' : '#e8e8e8'}`,
                  borderRadius: 8, marginBottom: 6, opacity: t.active ? 1 : 0.6,
                }}
              >
                {/* REORDER */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <button onClick={() => handleMoveItem(idx, -1)} disabled={idx === 0}
                    style={{ background: 'none', border: 'none', cursor: idx === 0 ? 'default' : 'pointer', fontSize: 10, color: 'var(--text3)', padding: '1px 4px', lineHeight: 1 }}>
                    ▲
                  </button>
                  <button onClick={() => handleMoveItem(idx, 1)} disabled={idx === templates.length - 1}
                    style={{ background: 'none', border: 'none', cursor: idx === templates.length - 1 ? 'default' : 'pointer', fontSize: 10, color: 'var(--text3)', padding: '1px 4px', lineHeight: 1 }}>
                    ▼
                  </button>
                </div>

                {/* LABEL / EDIT */}
                {editingId === t.id ? (
                  <input
                    className="form-input"
                    style={{ flex: 1, fontSize: 13 }}
                    value={editLabel}
                    onChange={e => setEditLabel(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleSaveEdit(t.id); if (e.key === 'Escape') { setEditingId(null); setEditLabel(''); } }}
                    autoFocus
                  />
                ) : (
                  <span style={{ flex: 1, fontSize: 13, textDecoration: t.active ? 'none' : 'line-through', color: t.active ? 'var(--text1)' : 'var(--text3)' }}>
                    {t.label}
                  </span>
                )}

                {/* ACTIONS */}
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {editingId === t.id ? (
                    <>
                      <button onClick={() => handleSaveEdit(t.id)} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 5, padding: '3px 8px', cursor: 'pointer' }}>Save</button>
                      <button onClick={() => { setEditingId(null); setEditLabel(''); }} style={{ fontSize: 11, color: 'var(--text3)', background: 'none', border: '1px solid var(--border)', borderRadius: 5, padding: '3px 8px', cursor: 'pointer' }}>Cancel</button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => { setEditingId(t.id); setEditLabel(t.label); }} style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 5, padding: '3px 8px', cursor: 'pointer' }}>Edit</button>
                      <button onClick={() => handleToggleActive(t)} style={{ fontSize: 11, color: 'var(--text2)', background: 'none', border: '1px solid var(--border)', borderRadius: 5, padding: '3px 8px', cursor: 'pointer' }}>
                        {t.active ? 'Hide' : 'Show'}
                      </button>
                      <button onClick={() => handleDeleteItem(t.id)} style={{ fontSize: 11, color: 'var(--danger)', background: 'none', border: '1px solid var(--border)', borderRadius: 5, padding: '3px 8px', cursor: 'pointer' }}>Remove</button>
                    </>
                  )}
                </div>
              </div>
            ))}

            {/* ADD NEW ITEM */}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <input
                className="form-input"
                style={{ flex: 1 }}
                placeholder="Add an item, or paste multiple lines at once"
                value={newItem}
                onChange={e => setNewItem(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleAddItem(); }}
                onPaste={e => {
                  const text = e.clipboardData.getData('text');
                  if (text.includes('\n')) {
                    e.preventDefault();
                    handleBulkAddItems(text.split('\n'));
                  }
                }}
              />
              <button
                className="btn-primary"
                onClick={handleAddItem}
                disabled={addingItem || !newItem.trim()}
                style={{ flexShrink: 0 }}
              >
                {addingItem ? 'Adding...' : '+ Add'}
              </button>
            </div>
          </>
        )}
      </div>

      {/* ── MARAE IDENTITY ── */}
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">✓ Settings saved successfully!</div>}

      <div className="panel" style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 20, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Marae Identity
        </div>

        <div className="form-group">
          <label className="form-label">Marae Name *</label>
          <input className="form-input" value={form.marae_name} onChange={e => setField('marae_name', e.target.value)} placeholder="e.g. Te Marae o Tainui" />
        </div>

        <div className="form-group">
          <label className="form-label">Location</label>
          <input className="form-input" value={form.location} onChange={e => setField('location', e.target.value)} placeholder="e.g. Manurewa, Auckland" />
        </div>

        <div className="grid-2">
          <div className="form-group">
            <label className="form-label">Iwi</label>
            <input className="form-input" value={form.iwi} onChange={e => setField('iwi', e.target.value)} placeholder="e.g. Tainui" />
          </div>
          <div className="form-group">
            <label className="form-label">Hapū</label>
            <input className="form-input" value={form.hapu} onChange={e => setField('hapu', e.target.value)} placeholder="e.g. Ngāti Whātua" />
          </div>
        </div>

        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, margin: '20px 0 16px', paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Contact Details
        </div>

        <div className="form-group">
          <label className="form-label">Phone</label>
          <input className="form-input" value={form.phone} onChange={e => setField('phone', e.target.value)} placeholder="e.g. 09 123 4567" />
        </div>

        <div className="form-group">
          <label className="form-label">Email</label>
          <input type="email" className="form-input" value={form.email} onChange={e => setField('email', e.target.value)} placeholder="e.g. kaitiaki@marae.co.nz" />
        </div>

        <div className="form-group">
          <label className="form-label">Website (optional)</label>
          <input className="form-input" value={form.website} onChange={e => setField('website', e.target.value)} placeholder="e.g. www.marae.co.nz" />
        </div>

        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, margin: '20px 0 16px', paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Payment Details
        </div>

        <div className="form-group">
          <label className="form-label">Payment Instructions</label>
          <textarea
            className="form-input"
            rows={3}
            value={form.payment_details}
            onChange={e => setField('payment_details', e.target.value)}
            placeholder="e.g. Bank account: 12-3456-7890123-00 (Te Marae o Tainui Trust)"
            style={{ resize: 'vertical' }}
          />
          <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>Shown on invoices so customers know how to pay the hire fee.</div>
        </div>

        <div style={{ marginTop: 8 }}>
          <button className="btn-primary" onClick={handleSave} disabled={saving} style={{ padding: '11px 28px', fontSize: 14 }}>
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* ── MARAE PROFILE ── entities, contacts, tools ── */}
      {isAdmin && (
      <div className="panel" style={{ marginTop: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          🏛️ Marae Profile
        </div>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 20 }}>
          Fill in once — this information flows through to Our Marae and is available to all trustees.
        </p>

        {/* ENTITIES */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Legal Entities</div>
          {profileEntities.map((ent, i) => (
            <div key={i} style={{ background: '#f8f9fa', borderRadius: 8, padding: 12, marginBottom: 10, position: 'relative' }}>
              <button onClick={() => setProfileEntities(e => e.filter((_, j) => j !== i))}
                style={{ position: 'absolute', top: 8, right: 8, background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: 'var(--text3)' }}>✕</button>
              <div className="grid-2" style={{ gap: 10 }}>
                <div className="form-group" style={{ marginBottom: 8 }}>
                  <label className="form-label">Entity Name</label>
                  <input className="form-input" value={ent.name} onChange={e => setProfileEntities(arr => arr.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="e.g. Terere Marae Inc." />
                </div>
                <div className="form-group" style={{ marginBottom: 8 }}>
                  <label className="form-label">Type</label>
                  <select className="form-input" value={ent.type} onChange={e => setProfileEntities(arr => arr.map((x, j) => j === i ? { ...x, type: e.target.value } : x))}>
                    <option value="incorporated_society">Incorporated Society</option>
                    <option value="charitable_trust">Charitable Trust</option>
                    <option value="land_trust">Land Trust</option>
                    <option value="trading_trust">Trading Trust</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Registration Number</label>
                  <input className="form-input" value={ent.reg_number || ''} onChange={e => setProfileEntities(arr => arr.map((x, j) => j === i ? { ...x, reg_number: e.target.value } : x))} placeholder="e.g. 123456" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Charities Number (if registered)</label>
                  <input className="form-input" value={ent.charities_number || ''} onChange={e => setProfileEntities(arr => arr.map((x, j) => j === i ? { ...x, charities_number: e.target.value } : x))} placeholder="e.g. CC12345" />
                </div>
              </div>
            </div>
          ))}
          <button className="btn-secondary" style={{ fontSize: 13 }}
            onClick={() => setProfileEntities(e => [...e, { name: '', type: 'incorporated_society', reg_number: '', charities_number: '' }])}>
            + Add Entity
          </button>
        </div>

        {/* PROFESSIONAL ADVISORS — accountant & lawyer only; phone/address/emails live in main Settings */}
        <div style={{ marginBottom: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Professional Advisors</div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10 }}>Marae phone, address and email are set in the main Settings section above.</p>
          <div className="grid-2" style={{ gap: 10 }}>
            <div className="form-group">
              <label className="form-label">Accountant</label>
              <input className="form-input" value={profileContacts.accountant || ''} onChange={e => setProfileContacts(c => ({ ...c, accountant: e.target.value }))} placeholder="Name & phone or email" />
            </div>
            <div className="form-group">
              <label className="form-label">Lawyer</label>
              <input className="form-input" value={profileContacts.lawyer || ''} onChange={e => setProfileContacts(c => ({ ...c, lawyer: e.target.value }))} placeholder="Name & phone or email" />
            </div>
          </div>
        </div>

        {/* TOOLS */}
        <div style={{ marginBottom: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Digital Tools We Use</div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>Tick the tools your marae uses — only these will show in Our Marae.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
            {ALL_TOOLS.map(t => {
              const on = toolsConfig.includes(t.key);
              return (
                <label key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, border: `1px solid ${on ? 'var(--brand)' : 'var(--border)'}`, background: on ? '#e8f4ef' : '#fff', cursor: 'pointer', fontSize: 13 }}>
                  <input type="checkbox" checked={on} onChange={() => setToolsConfig(tc => on ? tc.filter(k => k !== t.key) : [...tc, t.key])} style={{ accentColor: 'var(--brand)' }} />
                  <span>{t.emoji} {t.name}</span>
                </label>
              );
            })}
          </div>

          {/* OTHER / CUSTOM TOOLS */}
          <div style={{ marginTop: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, color: 'var(--text2)' }}>Other tools not in the list above:</div>
            {customTools.map((ct, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                <input
                  className="form-input"
                  value={ct.name}
                  onChange={e => setCustomTools(arr => arr.map((x, j) => j === i ? { ...x, name: e.target.value } : x))}
                  placeholder="Tool name (e.g. Zoom)"
                />
                <input
                  className="form-input"
                  value={ct.job || ''}
                  onChange={e => setCustomTools(arr => arr.map((x, j) => j === i ? { ...x, job: e.target.value } : x))}
                  placeholder="What it's used for"
                />
                <input
                  className="form-input"
                  value={ct.who || ''}
                  onChange={e => setCustomTools(arr => arr.map((x, j) => j === i ? { ...x, who: e.target.value } : x))}
                  placeholder="Managed by (e.g. Secretary)"
                />
                <button onClick={() => setCustomTools(arr => arr.filter((_, j) => j !== i))}
                  style={{ background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontWeight: 700 }}>✕</button>
              </div>
            ))}
            <button onClick={() => setCustomTools(arr => [...arr, { name: '', job: '', who: '' }])}
              style={{ marginTop: 4, fontSize: 13, padding: '6px 14px', borderRadius: 6, border: '1px dashed var(--brand)', background: 'transparent', color: 'var(--brand)', cursor: 'pointer' }}>
              + Add Another Tool
            </button>
          </div>
        </div>

        {/* SUB-COMMITTEES */}
        <div style={{ marginBottom: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Sub-Committees</div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>Add any sub-committees or working groups — these appear on the org chart.</p>
          {subCommittees.map((sc, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, marginBottom: 8, alignItems: 'center' }}>
              <input
                className="form-input"
                value={sc.name}
                onChange={e => setSubCommittees(arr => arr.map((x, j) => j === i ? { ...x, name: e.target.value } : x))}
                placeholder="e.g. Finance & Audit Committee"
              />
              <input
                className="form-input"
                value={sc.lead || ''}
                onChange={e => setSubCommittees(arr => arr.map((x, j) => j === i ? { ...x, lead: e.target.value } : x))}
                placeholder="Lead / Convenor (optional)"
              />
              <button onClick={() => setSubCommittees(arr => arr.filter((_, j) => j !== i))}
                style={{ background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontWeight: 700 }}>✕</button>
            </div>
          ))}
          <button onClick={() => setSubCommittees(arr => [...arr, { name: '', lead: '' }])}
            style={{ marginTop: 4, fontSize: 13, padding: '6px 14px', borderRadius: 6, border: '1px dashed var(--brand)', background: 'transparent', color: 'var(--brand)', cursor: 'pointer' }}>
            + Add Sub-Committee
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn-primary" onClick={saveMaraeProfile} disabled={profileSaving} style={{ padding: '11px 28px', fontSize: 14 }}>
            {profileSaving ? 'Saving...' : 'Save Marae Profile'}
          </button>
          {profileSuccess && <span style={{ color: 'var(--success)', fontSize: 13, fontWeight: 600 }}>✓ Saved</span>}
        </div>
      </div>
      )}

      {/* ── EMAIL NOTIFICATIONS ── */}
      <div id="email-notifications" className="panel" style={{ marginTop: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Email Notifications
        </div>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 20 }}>
          Choose which automated email reminders you receive. Emails are sent daily at 8:00am.
        </p>

        {notifSuccess && <div className="alert alert-success" style={{ marginBottom: 16 }}>✓ Notification preferences saved</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
          {NOTIF_LABELS.map(n => (
            <div
              key={n.key}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 18 }}>{n.icon}</span>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>{n.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 1 }}>{n.desc}</div>
                </div>
              </div>
              <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24, flexShrink: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={notifPrefs[n.key] !== false}
                  onChange={e => setNotifPrefs(p => ({ ...p, [n.key]: e.target.checked }))}
                  style={{ opacity: 0, width: 0, height: 0 }}
                />
                <span style={{
                  position: 'absolute', inset: 0, borderRadius: 24, transition: 'background 0.2s',
                  background: notifPrefs[n.key] !== false ? 'var(--brand)' : '#d0cbc4',
                }} />
                <span style={{
                  position: 'absolute', top: 3, left: notifPrefs[n.key] !== false ? 23 : 3,
                  width: 18, height: 18, background: '#fff', borderRadius: '50%',
                  transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                }} />
              </label>
            </div>
          ))}
        </div>

        <button className="btn-primary" onClick={saveNotifPrefs} disabled={notifSaving} style={{ fontSize: 14 }}>
          {notifSaving ? 'Saving...' : 'Save Notification Preferences'}
        </button>
      </div>

      {/* ── MARAE-WIDE REMINDER CONTROL (admin only) ── */}
      {isAdmin && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            Compliance & Overdue-Action Emails
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>
            Controls whether compliance, overdue-action and jobs emails go out to trustees at all, marae-wide. This is separate from the personal preferences above — those only apply once this is switched on.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>Send these emails</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 1 }}>
                {form.reminders_paused ? 'Currently off — no compliance, overdue-action or jobs emails are being sent.' : 'Currently on — these emails send as normal.'}
              </div>
            </div>
            <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24, flexShrink: 0, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!form.reminders_paused}
                onChange={async e => {
                  const enabled = e.target.checked;
                  setField('reminders_paused', !enabled);
                  if (!settingsId) return;
                  await supabase.from('marae_settings').update({ reminders_paused: !enabled }).eq('id', settingsId);
                }}
                style={{ opacity: 0, width: 0, height: 0 }}
              />
              <span style={{
                position: 'absolute', inset: 0, borderRadius: 24, transition: 'background 0.2s',
                background: !form.reminders_paused ? 'var(--brand)' : '#d0cbc4',
              }} />
              <span style={{
                position: 'absolute', top: 3, left: !form.reminders_paused ? 23 : 3,
                width: 18, height: 18, background: '#fff', borderRadius: '50%',
                transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
              }} />
            </label>
          </div>
        </div>
      )}

      {/* ── AI DRAFTING (admin only) ── */}
      {isAdmin && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            AI Drafting
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>
            When on, Committee Minutes, Grant Tracker and the Board Dashboard reports can use AI (Anthropic's Claude service, which may process information outside New Zealand) to generate draft content. What is sent depends on the feature: rough notes you type for minutes; grant details for grant drafts; a summary of your records, including names of people responsible and finance figures (administrators only), for reports. Please do not include sensitive personal, whānau, tangi or dispute details. See our <a href="/privacy" style={{ color: 'var(--brand)' }}>Privacy Policy</a> for details.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>Enable AI features</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 1 }}>
                {form.ai_drafting_enabled ? 'Currently on — AI is available in Committee Minutes, Grants and Board Dashboard reports.' : 'Currently off — AI features are disabled.'}
              </div>
            </div>
            <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24, flexShrink: 0, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!!form.ai_drafting_enabled}
                onChange={async e => {
                  const enabled = e.target.checked;
                  setField('ai_drafting_enabled', enabled);
                  if (!settingsId) return;
                  await supabase.from('marae_settings').update({ ai_drafting_enabled: enabled }).eq('id', settingsId);
                }}
                style={{ opacity: 0, width: 0, height: 0 }}
              />
              <span style={{
                position: 'absolute', inset: 0, borderRadius: 24, transition: 'background 0.2s',
                background: form.ai_drafting_enabled ? 'var(--brand)' : '#d0cbc4',
              }} />
              <span style={{
                position: 'absolute', top: 3, left: form.ai_drafting_enabled ? 23 : 3,
                width: 18, height: 18, background: '#fff', borderRadius: '50%',
                transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
              }} />
            </label>
          </div>
        </div>
      )}

      {/* ── GST REGISTRATION (admin only) ── */}
      {isAdmin && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            GST Registration
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>
            When on, Income and Expense entries in Finance get an optional GST Amount field, and Finance reports include a GST summary. Leave off if this marae isn't GST-registered.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>This marae is GST registered</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 1 }}>
                {form.gst_registered ? 'GST fields are shown in Finance.' : 'GST fields are currently hidden in Finance.'}
              </div>
            </div>
            <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24, flexShrink: 0, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.gst_registered}
                onChange={async e => {
                  const enabled = e.target.checked;
                  setField('gst_registered', enabled);
                  if (!settingsId) return;
                  await supabase.from('marae_settings').update({ gst_registered: enabled }).eq('id', settingsId);
                }}
                style={{ opacity: 0, width: 0, height: 0 }}
              />
              <span style={{
                position: 'absolute', inset: 0, borderRadius: 24, transition: 'background 0.2s',
                background: form.gst_registered ? 'var(--brand)' : '#d0cbc4',
              }} />
              <span style={{
                position: 'absolute', top: 3, left: form.gst_registered ? 23 : 3,
                width: 18, height: 18, background: '#fff', borderRadius: '50%',
                transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
              }} />
            </label>
          </div>
        </div>
      )}

      {/* ── CHANGE PASSWORD ── (automation level removed — not yet built) */}
      {false && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            Automation Level
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 8 }}>
            Choose how much MaraeHub does automatically. You can change this at any time.
          </p>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 20, fontStyle: 'italic' }}>
            Honest note: this preference does not change any behaviour yet. Every marae currently gets the same real automation (see "Live" below) no matter which option is selected — this is a preview of what each level will mean once that work is built.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
            {[
              {
                value: 'manual',
                icon: '🔴',
                title: "I'll do it myself",
                desc: 'Show me what needs doing — I will take it from there. Nothing happens without me.',
                info: {
                  summary: 'Nothing happens automatically. The platform shows you what needs doing — you decide when to act.',
                  examples: [
                    'Service reminder appears on Board View → you start the workflow manually',
                    'Compliance item due → you record the renewal manually',
                    'Booking approved → you enter the income in Finance manually',
                  ],
                  live: [
                    'Service reminders — appear on Board View, you start workflows manually',
                    'Compliance due dates — appear on Board View, you act manually',
                    'Booking approvals — you approve manually, finance record created automatically (this always happens)',
                    'Meeting actions — you create tasks manually from minutes',
                  ],
                  coming: [],
                },
              },
              {
                value: 'assisted',
                icon: '🟡',
                title: 'Ask me first',
                desc: 'Suggest what to do and I will approve before anything happens. Recommended for most marae.',
                info: {
                  summary: 'Before anything happens MaraeHub will ask your approval first. Recommended for most marae.',
                  examples: [
                    "Service reminder due → MaraeHub asks 'Shall I start the maintenance workflow?' → you click Approve",
                    'Compliance renewal due → MaraeHub suggests creating a task → you approve or dismiss',
                    'This is the safest option if you want to stay in control but reduce manual work',
                  ],
                  live: [],
                  coming: [
                    'Service reminder due → MaraeHub will ask "Shall I start the workflow?" → you approve',
                    'Compliance renewal due → MaraeHub suggests a task → you approve',
                    'Grant deadline approaching → MaraeHub suggests action → you approve',
                  ],
                  comingSoonPill: true,
                },
              },
              {
                value: 'automatic',
                icon: '🟢',
                title: 'Handle it for me',
                desc: 'Run reminders and notifications in the background. Best for experienced trustees who trust the platform.',
                info: {
                  summary: 'MaraeHub runs reminder emails and notifications in the background automatically. Workflow suggestions still show a one-click "Start Workflow" button rather than starting on their own — no automation level changes that today. Best for experienced trustees who trust the platform\'s suggestions.',
                  examples: [
                    'Service reminder due → "Start Workflow" suggestion appears → one click creates the workflow and its tasks',
                    'Booking approved → finance record created automatically',
                    'Compliance due → reminder email sent automatically to all trustees',
                  ],
                  live: [
                    'Booking confirmation email → sent to hirer automatically on approval',
                    'Compliance daily check → emails fire at 8am automatically',
                    'Grant escalating reminders → fire automatically at 30/14/7 days',
                    'Service reminder matches a workflow template → suggestion button appears, one click starts it',
                    'Finance income → auto-created on booking approval',
                    'Board View insights → update automatically on every page load',
                  ],
                  coming: [
                    'Service reminder due → workflow starts with no click needed at all — not yet built',
                  ],
                  morePill: true,
                },
              },
            ].map(opt => (
              <div
                key={opt.value}
                onClick={async () => {
                  if (!settingsId) return;
                  await supabase.from('marae_settings').update({ automation_level: opt.value }).eq('id', settingsId);
                  setForm(f => ({ ...f, automation_level: opt.value }));
                }}
                style={{
                  padding: '14px 16px',
                  borderRadius: 10, border: `2px solid ${form.automation_level === opt.value ? 'var(--brand)' : 'var(--border)'}`,
                  background: form.automation_level === opt.value ? 'var(--surface2)' : 'var(--surface)',
                  cursor: 'pointer', transition: 'all 0.15s',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span style={{ fontSize: 22, flexShrink: 0 }}>{opt.icon}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: form.automation_level === opt.value ? 'var(--brand)' : 'var(--text1)' }}>{opt.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3, lineHeight: 1.5 }}>{opt.desc}</div>
                    <button
                      onClick={e => { e.stopPropagation(); setExpandedInfo(expandedInfo === opt.value ? null : opt.value); }}
                      style={{ background: 'none', border: 'none', padding: '4px 0 0', fontSize: 11, color: 'var(--brand)', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', fontWeight: 600 }}
                    >
                      What does this mean? {expandedInfo === opt.value ? '▴' : '▾'}
                    </button>
                  </div>
                  {form.automation_level === opt.value && (
                    <span style={{ fontSize: 18, color: 'var(--brand)', flexShrink: 0 }}>✓</span>
                  )}
                </div>
                {expandedInfo === opt.value && (
                  <div onClick={e => e.stopPropagation()} style={{ marginTop: 8, fontSize: 12, color: 'var(--text1)', lineHeight: 1.6 }}>
                    {/* Summary + examples */}
                    <div style={{ padding: 10, background: '#E1F5EE', borderRadius: 6, marginBottom: 8 }}>
                      <div style={{ marginBottom: 8 }}>{opt.info.summary}</div>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>Examples:</div>
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {opt.info.examples.map((ex, i) => <li key={i} style={{ marginBottom: 3 }}>{ex}</li>)}
                      </ul>
                    </div>
                    {/* What this controls right now */}
                    <div style={{ padding: 10, background: '#C8EBD8', borderRadius: 6 }}>
                      <div style={{ fontWeight: 700, marginBottom: 8, color: 'var(--text1)' }}>What this controls in MaraeHub right now:</div>
                      {opt.info.live.length > 0 && (
                        <>
                          <div style={{ fontWeight: 700, color: '#0F6E56', marginBottom: 4 }}>Currently live</div>
                          <ul style={{ margin: '0 0 8px', paddingLeft: 18 }}>
                            {opt.info.live.map((item, i) => <li key={i} style={{ marginBottom: 3 }}>✅ {item}</li>)}
                          </ul>
                        </>
                      )}
                      {opt.info.coming.length > 0 && (
                        <>
                          <div style={{ fontWeight: 700, color: '#BA7517', marginBottom: 4 }}>Coming soon</div>
                          <ul style={{ margin: 0, paddingLeft: 18 }}>
                            {opt.info.coming.map((item, i) => <li key={i} style={{ marginBottom: 3 }}>🔜 {item}</li>)}
                          </ul>
                        </>
                      )}
                      {opt.info.live.length === 0 && opt.info.coming.length === 0 && (
                        <div style={{ color: 'var(--text3)' }}>Nothing runs automatically at this level — you are in full control.</div>
                      )}
                      {opt.info.comingSoonPill && (
                        <div style={{ marginTop: 10, display: 'inline-block', background: '#FDF3E3', border: '1px solid #E8C880', borderRadius: 20, padding: '3px 10px', fontSize: 11, fontWeight: 700, color: '#BA7517' }}>
                          🔜 Coming soon — Automation Engine in development
                        </div>
                      )}
                      {opt.info.morePill && (
                        <div style={{ marginTop: 10, display: 'inline-block', background: '#FDF3E3', border: '1px solid #E8C880', borderRadius: 20, padding: '3px 10px', fontSize: 11, fontWeight: 700, color: '#BA7517' }}>
                          🔜 More automations coming — Automation Engine in development
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── CHANGE PASSWORD ── */}
      <div className="panel" style={{ marginTop: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Change Password
        </div>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 20 }}>
          Set a new password for your account. Must be at least 8 characters.
        </p>
        <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {pwError   && <div className="alert alert-error">{pwError}</div>}
          {pwSuccess && <div className="alert alert-success">✓ Password updated successfully.</div>}
          <div className="form-group">
            <label className="form-label">New Password</label>
            <PasswordInput
              className="form-input"
              autoComplete="new-password"
              value={pwNew}
              onChange={e => setPwNew(e.target.value)}
              placeholder="At least 8 characters"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Confirm New Password</label>
            <PasswordInput
              className="form-input"
              autoComplete="new-password"
              value={pwConfirm}
              onChange={e => setPwConfirm(e.target.value)}
              placeholder="Repeat your new password"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={pwSaving} style={{ alignSelf: 'flex-start', fontSize: 14 }}>
            {pwSaving ? 'Saving...' : 'Update Password'}
          </button>
        </form>
      </div>

      {/* ── ENTITIES ── */}
      <div className="panel" style={{ marginTop: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Entities
        </div>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>
          Entities let you keep separate parts of your organisation (e.g. a kōhanga reo alongside the main trust) private from each other. Create them here, then select an entity when adding records in Compliance, Risk Register, or Finance to tag them.
        </p>

        {entityLimitReached && (
          <div className="alert alert-error" style={{ marginBottom: 12 }}>
            You've reached the maximum of 3 entities per marae. Rename an existing entity below if you need a different one.
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <input
            className="form-input"
            style={{ flex: 1 }}
            placeholder="Entity name..."
            value={newEntityName}
            onChange={e => { setNewEntityName(e.target.value); setEntitiesError(''); }}
            onKeyDown={e => { if (e.key === 'Enter') createEntity(); }}
            disabled={addingEntity || entityLimitReached}
          />
          <button
            className="btn-primary"
            onClick={createEntity}
            disabled={addingEntity || !newEntityName.trim() || entityLimitReached}
            style={{ flexShrink: 0, fontSize: 13 }}
          >
            {addingEntity ? 'Creating…' : '+ Add Entity'}
          </button>
        </div>
        {entitiesError && (
          <div className="alert alert-error" style={{ marginBottom: 12 }}>{entitiesError}</div>
        )}

        {entitiesLoading ? (
          <div className="loading">Loading entities...</div>
        ) : entities.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>No entities yet.</div>
        ) : (
          entities.map(ent => (
            <div key={ent.id} style={{
              display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
              background: 'var(--surface2)', border: '1px solid var(--border)',
              borderRadius: 8, marginBottom: 8,
            }}>
              {editingEntityId === ent.id ? (
                <>
                  <input
                    className="form-input"
                    style={{ flex: 1 }}
                    value={editingEntityName}
                    onChange={e => { setEditingEntityName(e.target.value); setEntitiesError(''); }}
                    onKeyDown={e => { if (e.key === 'Enter') saveRenameEntity(); if (e.key === 'Escape') cancelRenameEntity(); }}
                    disabled={renamingEntity}
                    autoFocus
                  />
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button className="btn-secondary" style={{ fontSize: 12, padding: '5px 12px' }} onClick={cancelRenameEntity} disabled={renamingEntity}>
                      Cancel
                    </button>
                    <button className="btn-primary" style={{ fontSize: 12, padding: '5px 12px' }} onClick={saveRenameEntity} disabled={renamingEntity || !editingEntityName.trim()}>
                      {renamingEntity ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: 'var(--text1)' }}>{ent.name}</div>
                  <button className="btn-secondary" style={{ fontSize: 12, padding: '5px 12px', flexShrink: 0 }} onClick={() => startRenameEntity(ent)}>
                    Edit
                  </button>
                </>
              )}
            </div>
          ))
        )}
      </div>

      {/* ── ENTITY ASSIGNMENTS (admin only) ── */}
      {isAdmin && entities.length > 0 && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            Entity Assignments
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 4 }}>
            Choose which entities each Standard Trustee can access. Admin Trustees see every entity automatically and don't need assignment. A trustee with no entities selected still sees shared, untagged records.
          </p>

          {assignmentsError && (
            <div className="alert alert-error" style={{ marginTop: 12, marginBottom: 12 }}>{assignmentsError}</div>
          )}

          <div style={{ marginTop: 16 }}>
            {(trusteePermsLoading || assignmentsLoading) ? (
              <div className="loading">Loading assignments...</div>
            ) : trustees.filter(t => t.trustee_role !== 'admin').length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text3)' }}>No Standard Trustees yet — all trustees are Admin and already see everything.</div>
            ) : (
              trustees.filter(t => t.trustee_role !== 'admin').map(t => (
                <div key={t.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                  background: 'var(--surface2)', border: '1px solid var(--border)',
                  borderRadius: 8, marginBottom: 8, flexWrap: 'wrap',
                }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: '50%', background: 'var(--brand)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13, fontWeight: 600, color: '#fff', flexShrink: 0,
                  }}>
                    {t.full_name ? t.full_name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : '?'}
                  </div>
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{t.full_name || '—'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>{t.email}</div>
                    {ROLE_NOTES_ON && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                        <input
                          key={`${t.id}-${t.title || ''}`}
                          className="form-input"
                          aria-label={`Title for ${t.full_name || t.email}`}
                          placeholder="Title, e.g. Secretary"
                          maxLength={80}
                          defaultValue={t.title || ''}
                          onBlur={e => saveTitle(t.id, e.target.value, t.title)}
                          style={{ maxWidth: 220, fontSize: 13, padding: '4px 8px' }}
                        />
                        {titleSaved === t.id && <span style={{ fontSize: 12, color: 'var(--text3)' }}>Saved.</span>}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
                    {entities.map(ent => {
                      const isAssigned = assignments.some(a => a.profile_id === t.id && a.entity_id === ent.id);
                      const key = `${t.id}:${ent.id}`;
                      return (
                        <button
                          key={ent.id}
                          onClick={() => toggleAssignment(t.id, ent.id, isAssigned)}
                          disabled={togglingKey === key}
                          style={{
                            fontSize: 12, padding: '5px 12px', borderRadius: 6,
                            cursor: togglingKey === key ? 'default' : 'pointer',
                            border: '1px solid var(--border)',
                            background: isAssigned ? 'var(--brand)' : 'var(--surface)',
                            color: isAssigned ? '#fff' : 'var(--text2)',
                            fontWeight: isAssigned ? 600 : 400,
                            opacity: togglingKey === key ? 0.6 : 1,
                          }}
                        >
                          {isAssigned ? '✓ ' : ''}{ent.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ── A COPY OF OUR RECORDS (admin only) ── */}
      {isAdmin && <RecordsExport maraeName={form.marae_name} entityId={entities[0]?.id} />}

      {/* ── TRUSTEE PERMISSIONS (admin only) ── */}
      {isAdmin && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 4, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            Trustee Permissions
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>
            Manage permission levels for all trustees. <strong>Admin Trustees</strong> have full access including Finance and booking approvals. <strong>Standard Trustees</strong> can view and edit modules but cannot approve bookings, access Finance, or change permissions.
          </p>

          {/* ── INVITE FORM ── */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <input
              className="form-input"
              style={{ flex: 1 }}
              type="email"
              placeholder="Email address to invite..."
              value={inviteEmail}
              onChange={e => { setInviteEmail(e.target.value); setInviteError(''); setInviteSuccess(''); }}
              onKeyDown={e => { if (e.key === 'Enter') sendInvite(); }}
              disabled={inviting}
            />
            <button
              className="btn-primary"
              onClick={sendInvite}
              disabled={inviting || !inviteEmail.trim()}
              style={{ flexShrink: 0, fontSize: 13 }}
            >
              {inviting ? 'Sending…' : '✉ Invite Trustee'}
            </button>
          </div>
          {inviteSuccess && (
            <div className="alert alert-success" style={{ marginBottom: 12 }}>{inviteSuccess}</div>
          )}
          {inviteError && (
            <div className="alert alert-error" style={{ marginBottom: 12 }}>{inviteError}</div>
          )}

          {/* ── ADD TRUSTEE DIRECTLY ── */}
          <div style={{ marginBottom: 20, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Add Trustee Directly</div>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 14 }}>
              Create a trustee account. A temporary password is made. Give it to them by phone or in person. They will choose their own password when they first sign in.
            </p>

            {addError && <div className="alert alert-error" style={{ marginBottom: 12 }}>{addError}</div>}

            {addSuccess && (
              <div style={{ background: '#e8f4ef', border: '1px solid #a8d8c0', borderLeft: '4px solid #2e7d52', borderRadius: 8, padding: '14px 16px', marginBottom: 14 }}>
                <div style={{ fontWeight: 700, color: '#1a4a3a', marginBottom: 8, fontSize: 13 }}>✓ Account created for {addSuccess.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 10 }}>Share these login details with the trustee:</div>
                <div style={{ fontFamily: 'monospace', fontSize: 13, background: '#fff', border: '1px solid #a8d8c0', borderRadius: 6, padding: '10px 14px', marginBottom: 8, lineHeight: 1.8 }}>
                  <div><strong>Email:</strong> {addSuccess.email}</div>
                  <div><strong>Temporary Password:</strong> {addSuccess.tempPassword}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copySignInMessage({ name: addSuccess.name, email: addSuccess.email, password: addSuccess.tempPassword })}
                  style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #a8d8c0', background: '#fff', color: '#1a4a3a', fontSize: 13, cursor: 'pointer', marginBottom: 8 }}
                >
                  {messageCopied ? '✓ Copied' : '📋 Copy message'}
                </button>
                <div style={{ fontSize: 11, color: 'var(--text3)' }}>They will be asked to choose their own password when they first sign in.</div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
              <div className="form-group">
                <label className="form-label">Full Name *</label>
                <input
                  className="form-input"
                  value={addForm.fullName}
                  onChange={e => setAddForm(f => ({ ...f, fullName: e.target.value }))}
                  placeholder="e.g. Hēni Smith"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Email Address *</label>
                <input
                  type="email"
                  className="form-input"
                  value={addForm.email}
                  onChange={e => setAddForm(f => ({ ...f, email: e.target.value }))}
                  placeholder="e.g. heni@example.co.nz"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Title / Role</label>
                <input
                  className="form-input"
                  value={addForm.title}
                  onChange={e => setAddForm(f => ({ ...f, title: e.target.value }))}
                  placeholder="e.g. Chairman, Secretary, Treasurer"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Permission Level</label>
                <select className="form-input" value={addForm.permissionLevel} onChange={e => setAddForm(f => ({ ...f, permissionLevel: e.target.value }))}>
                  <option value="standard">Standard</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>
            <button
              className="btn-primary"
              onClick={createTrustee}
              disabled={addSaving}
              style={{ fontSize: 13 }}
            >
              {addSaving ? 'Creating account…' : '+ Create Trustee Account'}
            </button>
          </div>

          {trusteePermsError && <div className="alert alert-error" style={{ marginBottom: 12 }}>{trusteePermsError}</div>}
          {trusteePermsSuccess && <div className="alert alert-success" style={{ marginBottom: 12 }}>{trusteePermsSuccess}</div>}

          {trusteePermsLoading ? (
            <div className="loading">Loading trustees...</div>
          ) : trustees.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text3)' }}>No trustees found.</div>
          ) : (
            (() => {
              return trustees.map(t => {
              const isYou = t.id === profile?.id;
              const isCurrentAdmin = t.trustee_role === 'admin';
              return (
                <div key={t.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                  background: 'var(--surface2)', border: '1px solid var(--border)',
                  borderRadius: 8, marginBottom: 8,
                }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: '50%', background: 'var(--brand)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13, fontWeight: 600, color: '#fff', flexShrink: 0,
                  }}>
                    {t.full_name ? t.full_name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : '?'}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>
                      {t.full_name || '—'}
                      {isYou && <span style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 6 }}>(You)</span>}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>{t.email}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      onClick={() => isCurrentAdmin ? setTrusteeRole(t.id, 'standard') : undefined}
                      style={{
                        fontSize: 12, padding: '5px 12px', borderRadius: 6,
                        cursor: isCurrentAdmin ? 'pointer' : 'default',
                        border: '1px solid var(--border)',
                        background: !isCurrentAdmin ? 'var(--brand)' : 'var(--surface)',
                        color: !isCurrentAdmin ? '#fff' : 'var(--text2)',
                        fontWeight: !isCurrentAdmin ? 600 : 400,
                      }}
                    >
                      Standard
                    </button>
                    <button
                      onClick={() => !isCurrentAdmin ? setTrusteeRole(t.id, 'admin') : undefined}
                      style={{
                        fontSize: 12, padding: '5px 12px', borderRadius: 6,
                        cursor: !isCurrentAdmin ? 'pointer' : 'default',
                        border: '1px solid var(--border)',
                        background: isCurrentAdmin ? 'var(--brand)' : 'var(--surface)',
                        color: isCurrentAdmin ? '#fff' : 'var(--text2)',
                        fontWeight: isCurrentAdmin ? 600 : 400,
                      }}
                    >
                      Admin
                    </button>
                    <button
                      onClick={() => openHandover(t)}
                      style={{
                        fontSize: 12, padding: '5px 12px', borderRadius: 6,
                        cursor: 'pointer', border: '1px solid var(--border)',
                        background: 'var(--surface)', color: 'var(--text2)', fontWeight: 400,
                      }}
                    >
                      Handover pack
                    </button>
                    <button
                      onClick={() => setRoleSetupTarget(t)}
                      style={{
                        fontSize: 12, padding: '5px 12px', borderRadius: 6,
                        cursor: 'pointer', border: '1px solid var(--border)',
                        background: 'var(--surface)', color: 'var(--text2)', fontWeight: 400,
                      }}
                    >
                      ⚙️ Role Setup
                    </button>
                    {!isYou && (
                      <>
                        <button
                          onClick={() => openResetModal(t)}
                          disabled={resettingId === t.id}
                          style={{
                            fontSize: 12, padding: '5px 12px', borderRadius: 6,
                            cursor: resettingId === t.id ? 'default' : 'pointer',
                            border: '1px solid var(--accent, #2563eb)',
                            background: 'var(--surface)',
                            color: 'var(--accent, #2563eb)',
                            fontWeight: 600,
                            opacity: resettingId === t.id ? 0.6 : 1,
                          }}
                        >
                          {resettingId === t.id ? 'Resetting…' : '🔑 Reset Password'}
                        </button>
                        <button
                          onClick={() => openOffboard(t)}
                          disabled={banningId === t.id}
                          style={{
                            fontSize: 12, padding: '5px 12px', borderRadius: 6,
                            cursor: banningId === t.id ? 'default' : 'pointer',
                            border: '1px solid var(--danger, #c0392b)',
                            background: 'var(--surface)',
                            color: 'var(--danger, #c0392b)',
                            fontWeight: 600,
                            opacity: banningId === t.id ? 0.6 : 1,
                          }}
                        >
                          {banningId === t.id ? 'Banning…' : 'Ban'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
              });
            })()
          )}
        </div>
      )}

      {/* ── ACCOUNTING INTEGRATION ── */}
      <div className="panel">
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Accounting Integration
        </div>
        {xeroBanner === 'connected' && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#e8f4ef', border: '1px solid #b8ddc8', borderRadius: 8, fontSize: 13, color: '#1a4a3a', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>✅</span>
            <span>Successfully connected to Xero.</span>
          </div>
        )}
        {xeroBanner === 'error' && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, fontSize: 13, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>⚠️</span>
            <span>{XERO_ERROR_MESSAGES[xeroBannerReason] || 'Could not connect to Xero — please try again.'}</span>
          </div>
        )}
        {xeroActionError && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, fontSize: 13, color: 'var(--danger)' }}>
            {xeroActionError}
          </div>
        )}

        {xeroStatus === null ? (
          <p style={{ fontSize: 13, color: 'var(--text3)' }}>Checking Xero connection status…</p>

        ) : xeroStatus.status === 'connected' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 22 }}>✅</span>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)' }}>Connected to Xero</div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>{xeroStatus.tenantName}</div>
              </div>
            </div>
            {isAdmin ? (
              <button onClick={handleDisconnectXero} disabled={disconnecting} className="btn-secondary" style={{ fontSize: 13, padding: '9px 18px' }}>
                {disconnecting ? 'Disconnecting…' : 'Disconnect'}
              </button>
            ) : (
              <span style={{ fontSize: 12, color: 'var(--text3)', fontStyle: 'italic' }}>Only admin trustees can disconnect</span>
            )}
          </div>

        ) : xeroStatus.status === 'error' ? (
          <div style={{ padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 13, color: 'var(--text3)' }}>⚠️ Unable to check Xero connection status.</span>
            <button onClick={() => fetchXeroFinancials(true).then(setXeroStatus)} className="btn-secondary" style={{ fontSize: 12, padding: '7px 14px' }}>
              Retry
            </button>
          </div>

        ) : isAdmin ? (
          <div style={{ padding: '16px 18px', background: '#e8eef8', border: '1px solid #b8cce8', borderRadius: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', marginBottom: 4 }}>🔗 Connect to Xero (recommended)</div>
            <p style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 12, lineHeight: 1.6 }}>
              Connect your marae's Xero account to sync real income, expenses, and bank data directly into Board View and the Finance tab. Switching to Xero later doesn't delete your existing MaraeHub finance records — you can keep using the built-in finance module instead if you prefer.
            </p>
            <button onClick={handleConnectXero} disabled={connecting} className="btn-primary" style={{ fontSize: 14, padding: '10px 22px' }}>
              {connecting ? 'Connecting…' : 'Connect to Xero'}
            </button>
          </div>

        ) : (
          <div style={{ padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
            <p style={{ fontSize: 13, color: 'var(--text3)', lineHeight: 1.6 }}>
              This marae isn't connected to Xero yet. Ask an admin trustee to set this up in Settings, or continue using MaraeHub's built-in finance module.
            </p>
          </div>
        )}
        <div style={{ marginTop: 16 }}>
          <button className="btn-primary" onClick={handleSave} disabled={saving} style={{ fontSize: 14 }}>
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* ── GOOGLE CALENDAR (14yhc7knp50) — personal, any trustee, not admin-gated ── */}
      <div className="panel" style={{ marginTop: 20 }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
          Google Calendar
        </div>
        {googleBanner === 'connected' && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#e8f4ef', border: '1px solid #b8ddc8', borderRadius: 8, fontSize: 13, color: '#1a4a3a', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>✅</span>
            <span>Successfully connected to Google Calendar.</span>
          </div>
        )}
        {(googleBanner === 'error' || googleBanner === 'needs_confirmation') && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, fontSize: 13, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>⚠️</span>
            <span>{GOOGLE_ERROR_MESSAGES[googleBanner === 'needs_confirmation' ? 'needs_confirmation' : googleBannerReason] || 'Could not connect to Google Calendar — please try again.'}</span>
          </div>
        )}
        {googleActionError && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 8, fontSize: 13, color: 'var(--danger)' }}>
            {googleActionError}
          </div>
        )}

        {googleStatus === null ? (
          <p style={{ fontSize: 13, color: 'var(--text3)' }}>Checking Google Calendar connection status…</p>

        ) : googleStatus.status === 'connected' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 22 }}>✅</span>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)' }}>Connected to Google Calendar</div>
                {googleStatus.googleEmail && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>{googleStatus.googleEmail}</div>}
              </div>
            </div>
            <button onClick={handleDisconnectGoogle} disabled={googleDisconnecting} className="btn-secondary" style={{ fontSize: 13, padding: '9px 18px' }}>
              {googleDisconnecting ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>

        ) : googleStatus.status === 'error' ? (
          <div style={{ padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 13, color: 'var(--text3)' }}>⚠️ Unable to check Google Calendar connection status.</span>
            <button onClick={fetchGoogleStatus} className="btn-secondary" style={{ fontSize: 12, padding: '7px 14px' }}>
              Retry
            </button>
          </div>

        ) : (
          <div style={{ padding: '16px 18px', background: '#e8eef8', border: '1px solid #b8cce8', borderRadius: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text1)', marginBottom: 4 }}>🔗 Connect Google Calendar</div>
            <p style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 12, lineHeight: 1.6 }}>
              Connect your own Google account to add hui dates to your personal calendar with one click, from any meeting in the Minutes tab. This connects only your own calendar — every trustee connects individually, and nothing is shared between accounts.
            </p>
            <p style={{ fontSize: 12, color: '#7a4f00', background: '#fdf0dc', border: '1px solid #f0d9a0', borderRadius: 6, padding: '10px 12px', marginBottom: 12, lineHeight: 1.5 }}>
              ⚠️ This feature is still in early access with Google while we complete their app review. It currently only works for specific accounts approved in advance — if you click Connect and see a Google page saying access is blocked, that's expected for now, not an error on your part. Contact your admin trustee if you'd like to be added.
            </p>
            <button onClick={handleConnectGoogle} disabled={googleConnecting} className="btn-primary" style={{ fontSize: 14, padding: '10px 22px' }}>
              {googleConnecting ? 'Connecting…' : 'Connect Google Calendar'}
            </button>
          </div>
        )}
      </div>
      </>}

      {offboardTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 560, padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>
                Offboard {offboardTarget.full_name || offboardTarget.email}
              </h2>
              <button onClick={() => setOffboardTarget(null)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
            </div>

            {offboardError && <div className="alert alert-error" style={{ marginBottom: 14 }}>{offboardError}</div>}

            {offboardLoading ? (
              <div className="loading">Checking assigned items…</div>
            ) : offboardItems.length === 0 ? (
              <p style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 18 }}>
                No open items are currently assigned to {offboardTarget.full_name || offboardTarget.email}.
              </p>
            ) : (
              <>
                <p style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 10 }}>
                  {offboardItems.length} open item{offboardItems.length !== 1 ? 's' : ''} currently assigned to {offboardTarget.full_name || offboardTarget.email}:
                </p>
                <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 16 }}>
                  {offboardItems.map(item => (
                    <div key={`${item.module}-${item.id}`} style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
                      <span style={{ color: 'var(--text3)', fontSize: 13 }}>{item.module}</span> — {item.label}
                      {item.overdue && <span style={{ color: 'var(--danger, #c0392b)', fontWeight: 600, marginLeft: 6 }}>overdue</span>}
                    </div>
                  ))}
                </div>

                <div className="form-group">
                  <label className="form-label">Reassign these items to</label>
                  <select className="form-input" value={offboardReassignTo} onChange={e => setOffboardReassignTo(e.target.value)}>
                    <option value="">— Leave unassigned / skip reassignment —</option>
                    {trustees.filter(t => t.id !== offboardTarget.id).map(t => (
                      <option key={t.id} value={t.full_name}>{t.full_name}</option>
                    ))}
                  </select>
                </div>
                <button
                  className="btn-secondary"
                  onClick={confirmReassign}
                  disabled={!offboardReassignTo || offboardReassigning}
                  style={{ fontSize: 14, marginBottom: 18 }}
                >
                  {offboardReassigning ? 'Reassigning…' : `Reassign ${offboardItems.length} item${offboardItems.length !== 1 ? 's' : ''}`}
                </button>
              </>
            )}

            <div style={{ display: 'flex', gap: 10, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
              <button className="btn-secondary" onClick={() => openHandover(offboardTarget)} style={{ fontSize: 14 }}>
                🖨️ Generate handover pack
              </button>
              <button
                onClick={confirmBan}
                disabled={banningId === offboardTarget.id}
                style={{ marginLeft: 'auto', background: 'var(--danger, #c0392b)', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: banningId === offboardTarget.id ? 'default' : 'pointer' }}
              >
                {banningId === offboardTarget.id ? 'Banning…' : 'Confirm Ban'}
              </button>
            </div>
          </div>
        </div>
      )}

      {resetConfirmTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, padding: 28, maxWidth: 420, width: '90%', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
            <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Reset Password</div>
            <p style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 16 }}>
              Set a new password for <strong>{resetConfirmTarget.full_name || resetConfirmTarget.email}</strong>.
              Leave blank to auto-generate one.
            </p>
            <input
              type="text"
              value={resetCustomPw}
              onChange={e => setResetCustomPw(e.target.value)}
              placeholder="Type a password, or leave blank to auto-generate"
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 14, marginBottom: 20, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text1)' }}
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setResetConfirmTarget(null)}
                style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontSize: 14, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                onClick={confirmResetPassword}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'var(--accent, #2563eb)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
              >
                Set Password
              </button>
            </div>
          </div>
        </div>
      )}

      {resetTarget && resetPassword && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, padding: 28, maxWidth: 420, width: '90%', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
            <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Password Reset</div>
            <p style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 16 }}>
              A new temporary password has been set for <strong>{resetTarget.full_name || resetTarget.email}</strong>. Give it to them by phone or in person. They will choose their own password when they next sign in.
            </p>
            <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 16px', fontFamily: 'monospace', fontSize: 16, fontWeight: 700, letterSpacing: 1, marginBottom: 20, textAlign: 'center', userSelect: 'all' }}>
              {resetPassword}
            </div>
            <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 20 }}>
              App URL: <strong>{window.location.origin}</strong>
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                      navigator.clipboard.writeText(resetPassword).catch(() => {
                        const el = document.createElement('textarea');
                        el.value = resetPassword;
                        document.body.appendChild(el);
                        el.select();
                        document.execCommand('copy');
                        document.body.removeChild(el);
                      });
                    } else {
                      const el = document.createElement('textarea');
                      el.value = resetPassword;
                      document.body.appendChild(el);
                      el.select();
                      document.execCommand('copy');
                      document.body.removeChild(el);
                    }
                  } catch(e) {}
                }}
                style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontSize: 14, cursor: 'pointer' }}
              >
                📋 Copy Password
              </button>
              <button
                onClick={() => copySignInMessage({ name: resetTarget.full_name, email: resetTarget.email, password: resetPassword })}
                style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text2)', fontSize: 14, cursor: 'pointer' }}
              >
                {messageCopied ? '✓ Copied' : '📋 Copy message'}
              </button>
              <button
                onClick={() => { setResetTarget(null); setResetPassword(''); }}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'var(--accent, #2563eb)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {roleSetupTarget && (
        <RoleSetupModal
          trustee={roleSetupTarget}
          templates={workflowTemplates}
          onClose={() => setRoleSetupTarget(null)}
        />
      )}

      {newPackTarget && <TrusteeHandoverModal trustee={newPackTarget} onClose={() => setNewPackTarget(null)} />}

      {handoverTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1001, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
          <style>{`
            @media print {
              body * { visibility: hidden; }
              #handover-print-area, #handover-print-area * { visibility: visible; }
              #handover-print-area { position: absolute; top: 0; left: 0; width: 100%; padding: 40px; }
              .no-print { display: none !important; }
            }
          `}</style>
          <div style={{ background: 'var(--surface)', borderRadius: 14, width: '100%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto', padding: 28, boxShadow: '0 8px 40px rgba(0,0,0,0.22)' }}>
            <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, margin: 0, color: 'var(--brand)' }}>Handover Pack</h2>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => window.print()} className="btn-primary" style={{ fontSize: 14 }}>🖨️ Print / Save as PDF</button>
                <button onClick={() => setHandoverTarget(null)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }}>✕</button>
              </div>
            </div>

            {handoverLoading ? (
              <div className="loading">Gathering handover context…</div>
            ) : (
              <div id="handover-print-area">
                <h1 style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, marginBottom: 4 }}>
                  Handover Pack — {handoverTarget.full_name || handoverTarget.email}
                </h1>
                <p style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 20 }}>
                  Prepared {new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}
                </p>

                <h3 style={{ fontSize: 16, marginBottom: 8 }}>Open items ({handoverItems.length})</h3>
                {handoverItems.length === 0 ? (
                  <p style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 20 }}>No open items currently assigned.</p>
                ) : (
                  <div style={{ marginBottom: 20 }}>
                    {handoverItems.map(item => (
                      <div key={`${item.module}-${item.id}`} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
                        <span style={{ color: 'var(--text3)', fontSize: 13 }}>{item.module}</span> — {item.label}
                        {item.dueDate && <span style={{ color: 'var(--text3)' }}> · due {new Date(item.dueDate + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                        {item.overdue && <span style={{ color: 'var(--danger, #c0392b)', fontWeight: 600, marginLeft: 6 }}>overdue</span>}
                      </div>
                    ))}
                  </div>
                )}

                <h3 style={{ fontSize: 16, marginBottom: 8 }}>Decisions involved in ({handoverDecisions.length})</h3>
                {handoverDecisions.length === 0 ? (
                  <p style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 20 }}>No resolutions linked to this trustee.</p>
                ) : (
                  <div style={{ marginBottom: 20 }}>
                    {handoverDecisions.map(r => (
                      <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
                        {r.resolution_number ? `${r.resolution_number} · ` : ''}{r.description} — passed {new Date(r.date_passed + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })} ({r.status})
                      </div>
                    ))}
                  </div>
                )}

                <h3 style={{ fontSize: 16, marginBottom: 8 }}>Notes for the incoming trustee</h3>
                <textarea
                  className="form-input"
                  value={handoverNotes}
                  onChange={e => setHandoverNotes(e.target.value)}
                  placeholder="Context, contacts, anything the next person should know that isn't captured above…"
                  style={{ width: '100%', minHeight: 100, fontSize: 14 }}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
