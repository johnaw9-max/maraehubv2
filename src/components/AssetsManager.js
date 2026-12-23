import { usePersistedOpen } from '../lib/usePersistedOpen';
import React, { useState, useEffect } from 'react';
import { recordCompletion } from '../lib/complianceCompletions';
import { supabase } from '../lib/supabase';
import { ensureTask, ensureUpcomingTask, closeLinkedTask } from '../lib/taskSync';
import { matchWorkflowTemplate } from '../lib/workflowEngine';
import useProfiles from '../lib/useProfiles';
import { isAssetInPoorCondition } from '../lib/assetCondition';
import SourceHuiLink from './SourceHuiLink';
import SearchBox from './SearchBox';
import { matchesQuery } from '../lib/listSearch';
import RecordSchedule from './RecordSchedule';
import AssetDocuments from './AssetDocuments';
import ServiceDates from './ServiceDates';
import { lifeCycle, STAGE_LABEL } from '../lib/assetLifeCycle';
import AssetPinNote from './AssetPinNote';

// Non-assets (first aid kits, test and tag, extinguishers...) get their own board next to assets,
// and every record shows its linked checks, history and proof. REACT_APP_NON_ASSETS=on.
const NON_ASSETS = process.env.REACT_APP_NON_ASSETS === 'on';
// One set-up step: a recurring service on an asset also creates its Maintenance Schedule item. REACT_APP_TASK_CYCLE=on.
const TASK_CYCLE = process.env.REACT_APP_TASK_CYCLE === 'on';

const CATEGORIES = ['Building', 'Equipment', 'Vehicle', 'Technology', 'Grounds', 'Inventory', 'Other'];
const INVENTORY_CATEGORIES = ['Linen', 'Crockery', 'Kitchen', 'Other'];
const CONDITIONS = ['excellent', 'good', 'fair', 'poor', 'critical'];
const CONDITION_STYLE = {
  excellent: { color: '#0F6E56', bg: '#E6F4F0' },
  good:      { color: '#1a6a3a', bg: '#e8f4ef' },
  fair:      { color: '#BA7517', bg: '#FDF3E3' },
  poor:      { color: '#A32D2D', bg: '#FAEAE7' },
  critical:  { color: '#fff',    bg: '#6B0000' },
};
const RECURRING_LABELS = { none: 'One-time', monthly: 'Monthly', quarterly: 'Quarterly', biannual: '6-monthly', annual: 'Annual', '2years': '2-yearly' };
const RECURRING_MONTHS = { monthly: 1, quarterly: 3, biannual: 6, annual: 12, '2years': 24 };
const ICONS = { Building: '🏛️', Equipment: '🔧', Vehicle: '🚐', Technology: '💻', Grounds: '🌿', Inventory: '📦', 'Non-asset': '🧯', Other: '📁' };
const EMPTY_FORM = { name: '', category: 'Building', location: '', condition: 'good', value: '', notes: '', purchase_date: '', purchase_cost: '', lifespan_years: '', replacement_cost: '', inventory_category: 'Linen', quantity: '', last_stocktake: '', entity_id: '', linked_document_id: '', last_service: '', next_service: '' };
const EMPTY_REMINDER = { type: '', due_date: '', recurring: 'annual', owner: '', notes: '' };

export default function AssetsManager({ onStartWorkflow }) {
  const [restOpen, toggleRest] = usePersistedOpen('assets_rest', false);
  const allProfiles = useProfiles();
  const trustees = allProfiles.filter(p => p.role === 'trustee');
  const [assets, setAssets] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [entities, setEntities] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [editReminderId, setEditReminderId] = useState(null);
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [detailTab, setDetailTab] = useState('service');
  const [form, setForm] = useState(EMPTY_FORM);
  const [reminderForm, setReminderForm] = useState(EMPTY_REMINDER);
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState(null);
  const [scheduleByAsset, setScheduleByAsset] = useState({}); // assetId -> { last, next } from its Maintenance Schedule items
  const [error, setError] = useState('');
  const [view, setView] = useState('assets'); // 'assets' | 'inventory'
  const [entityFilter, setEntityFilter] = useState('all');
  const [assetSearch, setAssetSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState(new Set());

  useEffect(() => { fetchAll(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the open record in step with the latest data after an edit.
  useEffect(() => {
    setSelectedAsset(prev => (prev ? (assets.find(a => a.id === prev.id) || prev) : prev));
  }, [assets]);

  async function fetchAll() {
    setLoading(true);
    const [assetRes, reminderRes, tplRes, entRes, docsRes] = await Promise.all([
      supabase.from('assets').select('*').order('created_at', { ascending: false }),
      supabase.from('service_reminders').select('*').order('due_date', { ascending: true }),
      supabase.from('workflow_templates').select('id, name').order('name'),
      supabase.from('entities').select('id, name').order('name'),
      supabase.from('documents').select('id, title, category').is('deleted_at', null).order('title'),
    ]);
    const assetData = assetRes.data || [];
    const reminderData = reminderRes.data || [];
    const tplData = tplRes.data || [];
    setAssets(assetData);
    setReminders(reminderData);
    setTemplates(tplData);
    setEntities(entRes.data || []);
    setDocuments(docsRes.data || []);
    setLoading(false);
    // A reminder that has its own Maintenance Schedule item gets its task from that item, so there is one task, not two.
    let taskReminders = reminderData;
    if (TASK_CYCLE) {
      const { data: sched } = await supabase.from('compliance_items').select('asset_id, due_date, last_checked_date').not('asset_id', 'is', null).is('not_applicable_at', null);
      const map = {};
      (sched || []).forEach(i => {
        const m = map[i.asset_id] || (map[i.asset_id] = { last: null, next: null });
        if (i.last_checked_date && (!m.last || i.last_checked_date > m.last)) m.last = i.last_checked_date;
        if (i.due_date && (!m.next || i.due_date < m.next)) m.next = i.due_date;
      });
      setScheduleByAsset(map);
      const { data: linkedItems } = await supabase.from('compliance_items').select('linked_service_reminder_id').not('linked_service_reminder_id', 'is', null);
      const linkedIds = new Set((linkedItems || []).map(i => i.linked_service_reminder_id));
      taskReminders = reminderData.filter(r => !linkedIds.has(r.id));
    }
    createOverdueTasks(assetData, taskReminders, tplData);
    createUpcomingTasks(assetData, taskReminders, tplData);
  }

  async function createOverdueTasks(assetData, reminderData, tplData) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = new Date().toISOString().split('T')[0];
    const assetMap = {};
    assetData.forEach(a => { assetMap[a.id] = a.name; });
    const overdue = reminderData.filter(r =>
      r.due_date && new Date(r.due_date + 'T12:00:00') < today
    );
    for (const r of overdue) {
      if (matchWorkflowTemplate(r.type, tplData)) continue;
      const assetName = assetMap[r.asset_id] || 'Asset';
      await ensureTask({
        title: `SERVICE: ${assetName} — ${r.type}`,
        description: `Asset service reminder overdue. Due: ${r.due_date}. Schedule maintenance immediately. [source_id:${r.id}]`,
        assigned_to: null,
        due_date: todayStr,
        priority: 'High',
      });
    }
  }

  async function createUpcomingTasks(assetData, reminderData, tplData) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const in30 = new Date(today); in30.setDate(in30.getDate() + 30);
    const assetMap = {};
    assetData.forEach(a => { assetMap[a.id] = a.name; });
    const upcoming = reminderData.filter(r =>
      r.due_date &&
      new Date(r.due_date + 'T12:00:00') >= today &&
      new Date(r.due_date + 'T12:00:00') <= in30
    );
    for (const r of upcoming) {
      if (matchWorkflowTemplate(r.type, tplData)) continue;
      const assetName = assetMap[r.asset_id] || 'Asset';
      await ensureUpcomingTask({
        sourceId: r.id,
        sourceType: 'service',
        name: `${assetName} — ${r.type}`,
        description: `Asset service reminder due soon. Schedule maintenance before the due date.`,
        assigned_to: null,
        due_date: r.due_date,
        windowDays: 30,
      });
    }
  }

  function getAssetReminders(assetId) {
    return reminders.filter(r => r.asset_id === assetId);
  }

  function getDaysUntil(dateStr) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d = new Date(dateStr + 'T12:00:00');
    return Math.round((d - today) / (1000 * 60 * 60 * 24));
  }

  function getReminderStatus(r) {
    const days = getDaysUntil(r.due_date);
    if (days < 0) return 'overdue';
    if (days <= 30) return 'due-soon';
    return 'ok';
  }

  function formatDate(d) {
    if (!d) return '—';
    return new Date(d + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function lifecycleDays(a) {
    if (!a.replacement_date) return null;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.round((new Date(a.replacement_date + 'T12:00:00') - today) / (1000 * 60 * 60 * 24));
  }

  function lifecycleColor(days) {
    if (days === null) return 'var(--text3)';
    if (days < 730)  return 'var(--danger)';
    if (days < 1825) return 'var(--warning)';
    return 'var(--success)';
  }

  function lifecycleLabel(days) {
    if (days === null) return null;
    if (days < 0) return `${Math.abs(days)}d overdue`;
    if (days < 730) return `${Math.round(days / 30)}mo`;
    return `${(days / 365).toFixed(1)}yr`;
  }

  function openAdd() { setForm({ ...EMPTY_FORM, category: view === 'inventory' ? 'Inventory' : (view === 'non_assets' ? 'Non-asset' : 'Building') }); setEditId(null); setError(''); setShowModal(true); }

  function openEdit(a) {
    setForm({
      name: a.name, category: a.category, location: a.location || '',
      condition: a.condition || '', value: a.value || '', notes: a.notes || '',
      purchase_date: a.purchase_date || '', purchase_cost: a.purchase_cost || '',
      lifespan_years: a.lifespan_years || '', replacement_cost: a.replacement_cost || '',
      inventory_category: a.inventory_category || 'Linen',
      quantity: a.quantity != null ? String(a.quantity) : '',
      last_stocktake: a.last_stocktake || '',
      entity_id: a.entity_id || '',
      linked_document_id: a.linked_document_id || '',
      last_service: a.last_service || '', next_service: a.next_service || '',
    });
    setEditId(a.id); setError(''); setShowModal(true);
  }

  async function handleSave() {
    if (!form.name.trim()) { setError(form.category === 'Non-asset' ? 'Please give the service or check a name' : 'Asset name is required'); return; }
    setSaving(true); setError('');
    const isInventory = form.category === 'Inventory';
    const isNon = form.category === 'Non-asset';
    const payload = {
      name: form.name, category: form.category, location: form.location,
      condition: form.condition || null, notes: form.notes,
      value:            !isInventory && !isNon && form.value            ? parseFloat(form.value)            : null,
      purchase_cost:    !isInventory && !isNon && form.purchase_cost    ? parseFloat(form.purchase_cost)    : null,
      lifespan_years:   !isInventory && !isNon && form.lifespan_years   ? parseInt(form.lifespan_years)     : null,
      replacement_cost: !isInventory && !isNon && form.replacement_cost ? parseFloat(form.replacement_cost) : null,
      purchase_date:    !isInventory && !isNon ? (form.purchase_date || null) : null,
      inventory_category: isInventory ? form.inventory_category : null,
      quantity:           isInventory && form.quantity !== '' ? parseInt(form.quantity) : null,
      last_stocktake:     isInventory && form.last_stocktake  ? form.last_stocktake  : null,
      entity_id: form.entity_id || null,
      linked_document_id: form.linked_document_id || null,
      ...(NON_ASSETS && !isInventory ? { last_service: form.last_service || null, next_service: form.next_service || null } : {}),
    };
    const { error } = editId
      ? await supabase.from('assets').update(payload).eq('id', editId)
      : await supabase.from('assets').insert(payload);
    if (error) { setError(error.message); setSaving(false); return; }
    setShowModal(false); fetchAll(); setSaving(false);
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this asset and all its reminders?')) return;
    await supabase.from('service_reminders').delete().eq('asset_id', id);
    await supabase.from('assets').delete().eq('id', id);
    if (selectedAsset?.id === id) setSelectedAsset(null);
    fetchAll();
  }

  function toggleExpand(id) {
    setExpandedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function openReminders(asset) { setDetailTab('service'); setSelectedAsset(asset); }
  function closeReminders() { setSelectedAsset(null); }

  function openAddReminder() { setReminderForm(EMPTY_REMINDER); setEditReminderId(null); setError(''); setShowReminderModal(true); }

  function openEditReminder(r) {
    setReminderForm({ type: r.type || '', due_date: r.due_date, recurring: r.recurring, owner: r.owner || '', notes: r.notes || '' });
    setEditReminderId(r.id); setError(''); setShowReminderModal(true);
  }

  async function handleSaveReminder() {
    if (!reminderForm.type.trim() || !reminderForm.due_date) { setError('Service type and date are required'); return; }
    setSaving(true); setError('');
    const payload = {
      type: reminderForm.type.trim(),
      due_date: reminderForm.due_date,
      recurring: reminderForm.recurring,
      owner: reminderForm.owner || null,
      notes: reminderForm.notes.trim(),
    };
    let error;
    if (TASK_CYCLE) {
      const months = RECURRING_MONTHS[payload.recurring] || null;
      const itemName = `${selectedAsset.name} — ${payload.type}`;
      if (editReminderId) {
        ({ error } = await supabase.from('service_reminders').update(payload).eq('id', editReminderId));
        if (!error) {
          await supabase.from('compliance_items')
            .update({ name: itemName, due_date: payload.due_date, renewal_months: months, updated_at: new Date().toISOString() })
            .eq('linked_service_reminder_id', editReminderId);
        }
      } else {
        const res = await supabase.from('service_reminders').insert({ ...payload, asset_id: selectedAsset.id }).select('id').single();
        error = res.error;
        if (!error && res.data && months) {
          await supabase.from('compliance_items').insert({
            name: itemName, category: 'other', classification: 'task', due_date: payload.due_date,
            renewal_months: months, responsible_name: payload.owner, asset_id: selectedAsset.id,
            linked_service_reminder_id: res.data.id,
          });
        }
      }
    } else {
      ({ error } = editReminderId
        ? await supabase.from('service_reminders').update(payload).eq('id', editReminderId)
        : await supabase.from('service_reminders').insert({ ...payload, asset_id: selectedAsset.id }));
    }
    if (error) { setError(error.message); setSaving(false); return; }
    setShowReminderModal(false); setSaving(false); fetchAll();
  }

  async function handleMarkServiced(r) {
    // Sync BEFORE the delete/update below -- specifically, if
    // r.recurring === 'none', the reminder row is about to be deleted,
    // and this table's ON DELETE SET NULL would clear
    // compliance_items.linked_service_reminder_id as part of that same
    // delete. Looking the link up after the delete would find nothing.
    await syncLinkedComplianceItem(r.id);

    // Close the linked overdue task if this reminder was serviced from its
    // own screen instead of from the Task Board -- same shape as
    // ComplianceTracker.handleMarkDone and Meeting Actions' save() (14yhc7kv4t3).
    await closeLinkedTask(r.id);

    if (r.recurring === 'none') {
      await supabase.from('service_reminders').delete().eq('id', r.id);
    } else {
      const months = RECURRING_MONTHS[r.recurring] || 12;
      const next = new Date(r.due_date + 'T12:00:00');
      next.setMonth(next.getMonth() + months);
      const nextDate = next.toISOString().split('T')[0];
      await supabase.from('service_reminders').update({ due_date: nextDate }).eq('id', r.id);
    }
    if (NON_ASSETS && r.asset_id) {
      const d = new Date();
      const todayLocal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const upd = { last_service: todayLocal };
      if (r.recurring !== 'none') {
        const nx = new Date(r.due_date + 'T12:00:00');
        nx.setMonth(nx.getMonth() + (RECURRING_MONTHS[r.recurring] || 12));
        upd.next_service = `${nx.getFullYear()}-${String(nx.getMonth() + 1).padStart(2, '0')}-${String(nx.getDate()).padStart(2, '0')}`;
      }
      await supabase.from('assets').update(upd).eq('id', r.asset_id);
    }
    fetchAll();
  }

  // Assets -> Maintenance -> Compliance link (86d44k695). Reverse
  // direction of ComplianceTracker.js's syncLinkedServiceReminder() --
  // if a compliance item was linked to this reminder, advance IT using
  // its own renewal_months, not this reminder's recurring cadence, same
  // "each side keeps its own configured cadence" reasoning.
  async function syncLinkedComplianceItem(reminderId) {
    const { data: item } = await supabase
      .from('compliance_items').select('id, renewal_months').eq('linked_service_reminder_id', reminderId).maybeSingle();
    if (!item) return;
    const iso = d => (TASK_CYCLE ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : d.toISOString().split('T')[0]);
    const todayStr = iso(new Date());
    const updates = { last_checked_date: todayStr, updated_at: new Date().toISOString() };
    if (item.renewal_months) {
      const next = new Date();
      next.setMonth(next.getMonth() + item.renewal_months);
      updates.due_date = iso(next);
    }
    await supabase.from('compliance_items').update(updates).eq('id', item.id);
    await recordCompletion({ itemId: item.id, doneOn: todayStr });
  }

  async function handleDeleteReminder(id) {
    if (!window.confirm('Delete this reminder?')) return;
    await supabase.from('service_reminders').delete().eq('id', id);
    fetchAll();
  }

  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }
  function setRField(k, v) { setReminderForm(f => ({ ...f, [k]: v })); }

  function printStocktake() {
    const items = displayedAssets;
    const entityName = entityFilter === 'all' ? 'All Entities' : (entities.find(e => e.id === entityFilter)?.name || 'Unknown Entity');
    const rows = items.map(a => `
      <tr>
        <td>${a.name}</td>
        <td>${a.inventory_category || '—'}</td>
        <td>${a.location || '—'}</td>
        <td style="text-transform:capitalize">${a.condition || '—'}</td>
        <td style="text-align:center">${a.quantity != null ? a.quantity : '—'}</td>
        <td>${a.last_stocktake ? new Date(a.last_stocktake + 'T12:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
        <td style="text-align:center">&nbsp;</td>
        <td>&nbsp;</td>
      </tr>`).join('');
    const html = `<!DOCTYPE html><html><head><title>Inventory Stocktake</title>
      <style>
        body { font-family: Arial, sans-serif; font-size: 12px; padding: 24px; }
        h1 { font-size: 18px; margin: 0 0 4px; }
        .hdr { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
        .meta p { margin: 3px 0; }
        .sign p { margin: 6px 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; }
        th, td { border: 1px solid #bbb; padding: 5px 8px; text-align: left; }
        th { background: #f0f0f0; font-weight: 600; font-size: 11px; }
      </style></head>
      <body>
        <div class="hdr">
          <div class="meta">
            <h1>Inventory Stocktake List</h1>
            <p>Date: ${new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            <p>Entity: ${entityName}</p>
            <p>${items.length} item${items.length !== 1 ? 's' : ''}</p>
          </div>
          <div class="sign">
            <p>Completed by: ___________________________</p>
            <p>Booking / occasion: ___________________________</p>
            <p>&#9675;&nbsp;Before booking &nbsp;&nbsp; &#9675;&nbsp;After booking</p>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Item</th><th>Category</th><th>Location</th>
              <th>Condition</th><th>On Hand</th><th>Last Stocktake</th>
              <th>Counted Qty</th><th>Notes</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </body></html>`;
    const w = window.open('', '_blank');
    if (w) { w.document.write(html); w.document.close(); w.print(); }
  }

  // Alerts — all overdue/due-soon across all assets
  const alerts = reminders.filter(r => getReminderStatus(r) !== 'ok');

  // Workflow suggestions — overdue/due-soon reminders that match a workflow template
  const assetNameMap = {};
  assets.forEach(a => { assetNameMap[a.id] = a.name; });
  const workflowSuggestions = reminders
    .filter(r => getReminderStatus(r) !== 'ok')
    .map(r => {
      const tpl = matchWorkflowTemplate(r.type, templates);
      if (!tpl) return null;
      return { reminder: r, template: tpl, assetName: assetNameMap[r.asset_id] || 'Asset', isOverdue: getReminderStatus(r) === 'overdue' };
    })
    .filter(Boolean);

  if (selectedAsset) {
    const assetReminders = getAssetReminders(selectedAsset.id);
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <button className="btn-secondary" onClick={closeReminders} style={{ padding: '8px 15px', fontSize: 14 }}>← Back</button>
          <div>
            <h2 style={{ fontSize: 20 }}>{ICONS[selectedAsset.category]} {selectedAsset.name}</h2>
            <p style={{ fontSize: 14, color: 'var(--text3)', marginTop: 2 }}>{selectedAsset.category === 'Non-asset' ? 'Service' : selectedAsset.category} · {selectedAsset.location || 'No location'}</p>
          </div>
        </div>

        <AssetPinNote assetId={selectedAsset.id} />

        {NON_ASSETS && (
          <>
            <ServiceDates asset={selectedAsset} nextFromReminders={assetReminders.map(r => r.due_date).filter(Boolean).sort()[0] || null} onChanged={fetchAll} />
            <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 16, width: 'fit-content' }}>
              {[['service', 'Service'], ['documents', 'Documents']].map(([k, label], i) => (
                <button key={k} onClick={() => setDetailTab(k)} style={{
                  padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
                  background: detailTab === k ? 'var(--brand)' : 'var(--surface)', color: detailTab === k ? '#fff' : 'var(--text2)',
                  border: 'none', borderRight: i < 1 ? '1px solid var(--border)' : 'none', fontFamily: 'DM Sans, sans-serif',
                }}>{label}</button>
              ))}
            </div>
            {detailTab === 'documents' && <AssetDocuments asset={selectedAsset} />}
            {detailTab === 'service' && <RecordSchedule asset={selectedAsset} />}
          </>
        )}

        {(!NON_ASSETS || detailTab === 'service') && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 16, fontWeight: 600 }}>Service Reminders</div>
            <button className="btn-accent" onClick={openAddReminder} style={{ padding: '8px 15px', fontSize: 14 }}>+ Add Reminder</button>
          </div>

          {assetReminders.length === 0 ? (
            <div className="empty-state">
              <div className="emoji">🔔</div>
              <div>No reminders set yet.</div>
              <button className="btn-primary" style={{ marginTop: 12 }} onClick={openAddReminder}>+ Add First Reminder</button>
            </div>
          ) : (
            assetReminders.map(r => {
              const status = getReminderStatus(r);
              const days = getDaysUntil(r.due_date);
              const daysText = days < 0 ? `${Math.abs(days)} days overdue` : days === 0 ? 'Due today' : `${days} days away`;
              const matchedTpl = matchWorkflowTemplate(r.type, templates);
              return (
                <div key={r.id} style={{
                  borderRadius: 8, padding: '12px 14px', marginBottom: 10, border: '1px solid',
                  background: status === 'overdue' ? '#faeae7' : status === 'due-soon' ? '#fdf0dc' : 'var(--surface2)',
                  borderColor: status === 'overdue' ? '#f0b8b0' : status === 'due-soon' ? '#f5d08a' : 'var(--border)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 6 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{r.type}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => openEditReminder(r)} style={{ padding: '2px 8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', fontSize: 12 }}>Edit</button>
                      <button onClick={() => handleDeleteReminder(r.id)} style={{ padding: '2px 8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text3)', fontSize: 12 }}>Delete</button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 12, fontSize: 14, flexWrap: 'wrap', marginBottom: r.notes ? 6 : 0 }}>
                    <span style={{ fontWeight: 600, color: status === 'overdue' ? 'var(--danger)' : status === 'due-soon' ? 'var(--warning)' : 'var(--success)' }}>
                      📅 {formatDate(r.due_date)} ({daysText})
                    </span>
                    <span style={{ color: 'var(--text3)' }}>🔄 {RECURRING_LABELS[r.recurring] || 'Annual'}</span>
                  </div>
                  {r.notes && <div style={{ fontSize: 14, color: 'var(--text2)', fontStyle: 'italic', marginBottom: 8 }}>{r.notes}</div>}
                  {(status === 'overdue' || status === 'due-soon') && matchedTpl && onStartWorkflow && (
                    <button
                      onClick={() => onStartWorkflow({
                        templateId: matchedTpl.id,
                        workflowName: `${matchedTpl.name} — ${selectedAsset.name}`,
                        sourceName: `${selectedAsset.name} — ${r.type} due ${r.due_date}`,
                        triggerType: 'service_reminder',
                      })}
                      style={{ background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', marginTop: 4, marginRight: 8 }}>
                      ⚙️ Start {matchedTpl.name} Workflow →
                    </button>
                  )}
                  {status === 'overdue' && (
                    <button onClick={() => handleMarkServiced(r)}
                      style={{ background: 'var(--success)', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', marginTop: 4 }}>
                      ✓ Mark as Serviced
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
        )}

        {showReminderModal && (
          <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowReminderModal(false)}>
            <div className="modal">
              <div className="modal-title">{editReminderId ? 'Edit Service Reminder' : 'Add Service Reminder'}</div>
              {error && <div className="alert alert-error">{error}</div>}
              <div className="form-group">
                <label className="form-label">Service Type *</label>
                <input className="form-input" value={reminderForm.type} onChange={e => setRField('type', e.target.value)} placeholder="e.g. Annual WOF, Oil change, Filter replacement" />
              </div>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">Next Due Date *</label>
                  <input type="date" className="form-input" value={reminderForm.due_date} onChange={e => setRField('due_date', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Recurring</label>
                  <select className="form-input" value={reminderForm.recurring} onChange={e => setRField('recurring', e.target.value)}>
                    <option value="none">One-time only</option>
                    <option value="monthly">Every month</option>
                    <option value="quarterly">Every 3 months</option>
                    <option value="biannual">Every 6 months</option>
                    <option value="annual">Every year</option>
                    <option value="2years">Every 2 years</option>
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Owner (Responsible Trustee)</label>
                <select className="form-input" value={reminderForm.owner} onChange={e => setRField('owner', e.target.value)}>
                  <option value="">— Select trustee —</option>
                  {trustees.map(t => <option key={t.full_name} value={t.full_name}>{t.full_name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Notes (optional)</label>
                <input className="form-input" value={reminderForm.notes} onChange={e => setRField('notes', e.target.value)} placeholder="e.g. Contact Hemi's Plumbing, check all filters" />
              </div>
              <div className="modal-actions">
                <button className="btn-secondary" onClick={() => setShowReminderModal(false)}>Cancel</button>
                <button className="btn-primary" onClick={handleSaveReminder} disabled={saving}>{saving ? 'Saving...' : editReminderId ? 'Save Changes' : 'Save Reminder'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const inventoryItems  = assets.filter(a => a.category === 'Inventory');
  const nonAssetItems   = assets.filter(a => a.category === 'Non-asset');
  const physicalItems   = assets.filter(a => a.category !== 'Inventory' && a.category !== 'Non-asset');
  const zeroStockItems  = inventoryItems.filter(a => a.quantity != null && a.quantity === 0);
  const searchingAssets = assetSearch.trim().length > 0;
  const viewAssets = view === 'inventory' ? inventoryItems : view === 'non_assets' ? nonAssetItems : physicalItems;
  const displayedAssets = viewAssets
    .filter(a => entityFilter === 'all' || a.entity_id === entityFilter || a.entity_id === null)
    .filter(a => matchesQuery([a.name, a.category, a.location, a.notes], assetSearch));
  const assetNeedsAttention = a => {
    const rem = getAssetReminders(a.id);
    const isInv = a.category === 'Inventory';
    if (isInv) return a.quantity != null && a.quantity === 0;
    return rem.some(r => ['overdue', 'due-soon'].includes(getReminderStatus(r)));
  };
  const needsAssets = displayedAssets.filter(assetNeedsAttention);
  const restAssets = displayedAssets.filter(a => !assetNeedsAttention(a));

  const renderAssetRow = a => {
              const isInv = a.category === 'Inventory';
              const aReminders = getAssetReminders(a.id);
              const overdue = aReminders.filter(r => getReminderStatus(r) === 'overdue').length;
              const dueSoon = aReminders.filter(r => getReminderStatus(r) === 'due-soon').length;
              const isZeroStock = isInv && a.quantity != null && a.quantity === 0;
              const isExpanded = expandedIds.has(a.id);
              const condStyle = a.condition ? (CONDITION_STYLE[a.condition] || CONDITION_STYLE.good) : { color: 'var(--text3)', bg: 'var(--surface2)' };
              const dotColor = overdue > 0 ? 'var(--danger)' : dueSoon > 0 ? 'var(--warning)' : null;
              const entityName = a.entity_id ? entities.find(e => e.id === a.entity_id)?.name : null;
    return (
                <div key={a.id} className="panel" style={{ padding: 0, overflow: 'visible' }}>
                  <div
                    onClick={() => toggleExpand(a.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', cursor: 'pointer' }}
                  >
                    <div style={{ fontSize: 18, flexShrink: 0 }}>{ICONS[a.category] || '📦'}</div>
                    <div style={{ flex: '1 1 180px', minWidth: 0, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {a.name}
                    </div>
                    <div style={{ flex: '1 1 200px', minWidth: 0, fontSize: 14, color: 'var(--text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {isInv ? (a.inventory_category || 'Inventory') : (a.category === 'Non-asset' ? 'Service' : a.category)} · {a.location || 'No location'}
                    </div>
                    {entityName && (
                      <span style={{ fontSize: 12, borderRadius: 20, padding: '3px 10px', fontWeight: 600, color: 'var(--text2)', background: 'var(--surface2)', border: '1px solid var(--border)', flexShrink: 0 }}>
                        {entityName}
                      </span>
                    )}
                    <span style={{ fontSize: 14, borderRadius: 20, padding: '3px 10px', fontWeight: 700, color: condStyle.color, background: condStyle.bg, flexShrink: 0 }}>
                      {a.condition ? a.condition.charAt(0).toUpperCase() + a.condition.slice(1) : 'Not assessed'}
                    </span>
                    <div style={{ width: 130, textAlign: 'right', fontSize: 14, fontWeight: 600, flexShrink: 0, color: isZeroStock ? 'var(--danger)' : 'inherit' }}>
                      {isInv
                        ? (isZeroStock ? '⚠ Out of stock' : `${a.quantity != null ? a.quantity : '—'} on hand`)
                        : (a.value ? `$${Number(a.value).toLocaleString()}` : '—')}
                    </div>
                    <div style={{ flexShrink: 0, fontSize: 13, fontWeight: 700, color: dotColor || 'inherit', whiteSpace: 'nowrap' }}>
                      {!isInv && dotColor && (overdue > 0 ? 'Overdue' : 'Due soon')}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text2)', flexShrink: 0 }}>{isExpanded ? '▾' : '▸'}</div>
                  </div>

                  {isExpanded && (
                    <div style={{ padding: '0 14px 14px 44px', borderTop: '1px solid var(--border)' }}>
                      {isInv ? (
                        <div style={{ fontSize: 14, color: 'var(--text2)', margin: '10px 0 8px' }}>
                          <span style={{ color: 'var(--text3)' }}>Last stocktake: </span>{a.last_stocktake ? formatDate(a.last_stocktake) : '—'}
                        </div>
                      ) : (
                        <div style={{ marginTop: 10 }}>
                          {overdue > 0 && <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', background: '#faeae7', borderRadius: 6, padding: '5px 10px', marginBottom: 8, display: 'inline-block' }}>⚠ {overdue} overdue reminder{overdue > 1 ? 's' : ''}</div>}
                          {dueSoon > 0 && overdue === 0 && <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--warning)', background: '#fdf0dc', borderRadius: 6, padding: '5px 10px', marginBottom: 8, display: 'inline-block' }}>🔔 {dueSoon} due soon</div>}
                          <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 8 }}>
                            <span style={{ color: 'var(--text3)' }}>Reminders: </span>{aReminders.length}
                          </div>
                          {a.replacement_date && (() => {
                            const days = lifecycleDays(a);
                            const col  = lifecycleColor(days);
                            const lbl  = lifecycleLabel(days);
                            return (
                              <div style={{ fontSize: 14, marginBottom: 8 }}>
                                <span style={{ color: 'var(--text3)' }}>Replace by: </span>
                                <span style={{ fontWeight: 600, color: col }}>{formatDate(a.replacement_date)} ({lbl})</span>
                                {a.replacement_cost && <span style={{ color: 'var(--text3)', marginLeft: 6 }}>· Est. ${Number(a.replacement_cost).toLocaleString()}</span>}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      {a.notes && <div style={{ fontSize: 14, color: 'var(--text2)', fontStyle: 'italic', marginBottom: 12 }}>{a.notes}</div>}
                      {a.source_meeting_id && <div style={{ marginBottom: 12 }}><SourceHuiLink meetingId={a.source_meeting_id} /></div>}
                      {a.linked_document_id && (() => {
                        const linkedDoc = documents.find(d => d.id === a.linked_document_id);
                        return linkedDoc ? (
                          <div style={{ marginBottom: 12 }}>
                            <span style={{ fontSize: 14, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                              📄 Evidence: {linkedDoc.title}
                            </span>
                          </div>
                        ) : null;
                      })()}

                      {NON_ASSETS && !isInv && (() => {
                        const sch = TASK_CYCLE ? scheduleByAsset[a.id] : null;
                        const nextDue = sch ? sch.next : ([a.next_service, ...aReminders.map(r => r.due_date)].filter(Boolean).sort()[0] || null);
                        const lc = lifeCycle(a);
                        return (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 14, margin: '4px 0 12px' }}>
                            <span><span style={{ color: 'var(--text3)' }}>Last serviced </span><strong>{(sch ? sch.last : a.last_service) ? formatDate(sch ? sch.last : a.last_service) : '—'}</strong></span>
                            <span><span style={{ color: 'var(--text3)' }}>Next due </span><strong>{nextDue ? formatDate(nextDue) : '—'}</strong></span>
                            {lc.usedPct != null && <span><span style={{ color: 'var(--text3)' }}>Life </span><strong>{Math.min(lc.usedPct, 100)}% used · {STAGE_LABEL[lc.stage]}</strong></span>}
                          </div>
                        );
                      })()}

                      <div style={{ display: 'flex', gap: 8 }}>
                        {!isInv && <button onClick={() => openReminders(a)} style={{ fontSize: 14, color: '#fff', background: 'var(--brand)', border: 'none', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', fontFamily: 'DM Sans, sans-serif' }}>{NON_ASSETS ? '📂 Open record: service, documents, life cycle' : '🔔 Reminders'}</button>}
                        {NON_ASSETS && !isInv && <button onClick={() => { setDetailTab('documents'); setSelectedAsset(a); }} style={{ fontSize: 14, color: 'var(--brand)', background: 'none', border: '1px solid var(--brand)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600 }}>📎 Add proof (service record, invoice, photo)</button>}
                        <button onClick={() => openEdit(a)} style={{ fontSize: 14, color: 'var(--brand-light)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}>Edit</button>
                        <button onClick={() => handleDelete(a.id)} style={{ fontSize: 14, color: 'var(--danger)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}>Delete</button>
                      </div>
                    </div>
                  )}
                </div>
              );
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <h2 style={{ fontSize: 22 }}>{NON_ASSETS ? 'Assets and Services' : 'Assets Register'}</h2>
          <p style={{ fontSize: 14, color: 'var(--text3)', marginTop: 4 }}>
            {view === 'assets' ? 'Click an asset to manage service reminders' : view === 'non_assets' ? 'Things that are checked or serviced on a schedule but not owned as assets: first aid kit checks, test and tag, extinguisher servicing, pest control. Open one to see its checks, history and proof.' : 'Track quantities and print stocktake lists'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {view === 'inventory' && inventoryItems.length > 0 && (
            <button className="btn-secondary" onClick={printStocktake} style={{ fontSize: 14, padding: '8px 15px' }}>🖨️ Print Stocktake</button>
          )}
          <button className="btn-primary" onClick={openAdd}>+ {view === 'inventory' ? 'Add Item' : view === 'non_assets' ? 'Add Service' : 'Add Asset'}</button>
        </div>
      </div>

      {/* View tabs */}
      <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 20, width: 'fit-content' }}>
        {[
          { key: 'assets',    label: '🏛️ Physical Assets', count: physicalItems.length },
          { key: 'inventory', label: '📦 Inventory',        count: inventoryItems.length },
          ...(NON_ASSETS ? [{ key: 'non_assets', label: '🧯 Services', count: nonAssetItems.length }] : []),
        ].map((tab, i, arr) => (
          <button key={tab.key} onClick={() => setView(tab.key)} style={{
            padding: '9px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
            background: view === tab.key ? 'var(--brand)' : 'var(--surface)',
            color: view === tab.key ? '#fff' : 'var(--text2)',
            border: 'none', borderRight: i < arr.length - 1 ? '1px solid var(--border)' : 'none',
            fontFamily: 'DM Sans, sans-serif',
          }}>
            {tab.label} <span style={{ opacity: 0.8, marginLeft: 4, fontSize: 11 }}>({tab.count})</span>
          </button>
        ))}
      </div>

      <SearchBox value={assetSearch} onChange={setAssetSearch}
        placeholder={view === 'inventory' ? '🔍 Search inventory by name, category or location' : '🔍 Search assets by name, category or location'}
        label="Search assets" shown={displayedAssets.length} total={viewAssets.length} />

      {entities.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <select className="form-input" style={{ width: 'auto', fontSize: 14 }} value={entityFilter} onChange={e => setEntityFilter(e.target.value)}>
            <option value="all">All Entities</option>
            {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        </div>
      )}

      {/* INVENTORY OUT-OF-STOCK ALERT */}
      {view === 'inventory' && zeroStockItems.length > 0 && (
        <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 10, padding: '14px 16px', marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            📦 Out of Stock ({zeroStockItems.length})
          </div>
          {zeroStockItems.map(a => (
            <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, padding: '4px 0', borderBottom: '1px solid rgba(166,48,32,0.1)' }}>
              <span><strong>{a.name}</strong>{a.inventory_category ? ` — ${a.inventory_category}` : ''}</span>
              <span style={{ fontWeight: 600, color: 'var(--danger)' }}>{a.location || 'No location'}</span>
            </div>
          ))}
        </div>
      )}

      {/* ALERTS */}
      {view === 'assets' && alerts.length > 0 && (
        <div style={{ background: '#faeae7', border: '1px solid #f0b8b0', borderRadius: 10, padding: '14px 16px', marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            🔔 Service Alerts ({alerts.length})
          </div>
          {alerts.map(r => {
            const asset = assets.find(a => a.id === r.asset_id);
            const status = getReminderStatus(r);
            return (
              <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, padding: '4px 0', borderBottom: '1px solid rgba(166,48,32,0.1)' }}>
                <span><strong>{asset?.name}</strong> — {r.type}</span>
                <span style={{ fontWeight: 600, color: status === 'overdue' ? 'var(--danger)' : 'var(--warning)' }}>
                  {status === 'overdue' ? 'Overdue' : 'Due soon'}: {formatDate(r.due_date)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* WORKFLOW SUGGESTIONS */}
      {view === 'assets' && workflowSuggestions.length > 0 && onStartWorkflow && (
        <div style={{ background: '#fdf4e8', border: '1px solid #e8c880', borderRadius: 10, padding: '14px 16px', marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#7a5500', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            ⚙️ Workflows Available ({workflowSuggestions.length})
          </div>
          {workflowSuggestions.map(({ reminder: r, template, assetName, isOverdue }) => (
            <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, padding: '6px 0', borderBottom: '1px solid rgba(200,144,42,0.15)', gap: 12 }}>
              <div>
                <strong>{assetName}</strong> — {r.type}
                <span style={{ marginLeft: 8, fontSize: 14, color: isOverdue ? 'var(--danger)' : '#c8902a', fontWeight: 600 }}>
                  ({isOverdue ? 'Overdue' : 'Due soon'}: {formatDate(r.due_date)})
                </span>
              </div>
              <button
                onClick={() => onStartWorkflow({
                  templateId: template.id,
                  workflowName: `${template.name} — ${assetName}`,
                  sourceName: `${assetName} — ${r.type} due ${r.due_date}`,
                  triggerType: 'service_reminder',
                })}
                style={{ background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'DM Sans, sans-serif', flexShrink: 0 }}>
                Start {template.name} Workflow →
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ASSET HEALTH SUMMARY */}
      {view === 'assets' && !loading && physicalItems.length > 0 && (() => {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const in2yr  = new Date(today); in2yr.setFullYear(in2yr.getFullYear() + 2);
        const in5yr  = new Date(today); in5yr.setFullYear(in5yr.getFullYear() + 5);
        const criticalOrPoor = physicalItems.filter(isAssetInPoorCondition);
        const dueIn5yr = physicalItems.filter(a => a.replacement_date && new Date(a.replacement_date + 'T12:00:00') >= today && new Date(a.replacement_date + 'T12:00:00') <= in5yr);
        const replacementTotal = dueIn5yr.reduce((s, a) => s + (parseFloat(a.replacement_cost) || 0), 0);
        const nextUp = physicalItems.filter(a => a.replacement_date && new Date(a.replacement_date + 'T12:00:00') >= today).sort((a, b) => new Date(a.replacement_date) - new Date(b.replacement_date))[0];
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
            {[
              { label: 'Total Assets', value: physicalItems.length, color: 'var(--text1)' },
              { label: 'Critical / Poor Condition', value: criticalOrPoor.length, color: criticalOrPoor.length ? 'var(--danger)' : 'var(--success)' },
              { label: 'Replacement Cost (5yr)', value: replacementTotal ? `$${Math.round(replacementTotal).toLocaleString()}` : '—', color: replacementTotal ? 'var(--warning)' : 'var(--text1)' },
              { label: 'Next Replacement', value: nextUp ? nextUp.name : '—', sub: nextUp ? formatDate(nextUp.replacement_date) : null, color: nextUp && new Date(nextUp.replacement_date + 'T12:00:00') <= in2yr ? 'var(--danger)' : 'var(--text1)' },
            ].map(({ label, value, sub, color }) => (
              <div key={label} style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 10, padding: '14px 16px' }}>
                <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
                <div style={{ fontSize: 20, fontWeight: 700, color }}>{value}</div>
                {sub && <div style={{ fontSize: 14, color: 'var(--text3)', marginTop: 2 }}>{sub}</div>}
              </div>
            ))}
          </div>
        );
      })()}

      {loading ? <div className="loading">Loading assets...</div>
        : displayedAssets.length === 0 ? (
          <div className="empty-state">
            <div className="emoji">{searchingAssets ? '🔍' : view === 'inventory' ? '📦' : view === 'non_assets' ? '🧯' : '🏗️'}</div>
            <div>{searchingAssets ? `Nothing matches “${assetSearch.trim()}”.` : view === 'inventory' ? 'No inventory items yet. Add your first one!' : view === 'non_assets' ? 'No services yet. Add your first one, for example First aid kit check.' : 'No assets yet. Add your first one!'}</div>
            <button className="btn-primary" style={{ marginTop: 16 }} onClick={openAdd}>+ {view === 'inventory' ? 'Add Item' : 'Add Asset'}</button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 14, color: 'var(--text2)' }}>Tap an item to open it.</div>
            <div data-testid="assets-needs-heading" style={{ fontSize: 14, fontWeight: 700, color: 'var(--text2)' }}>
              {needsAssets.length > 0 ? `Overdue, due soon or out of stock (${needsAssets.length})` : 'Nothing overdue, due soon or out of stock here'}
            </div>
            {needsAssets.map(renderAssetRow)}
            {restAssets.length > 0 && (
              <>
                <button type="button" data-testid="assets-rest-toggle" className="btn-secondary" onClick={toggleRest}
                  style={{ alignSelf: 'flex-start', minHeight: 40 }}>
                  {(restOpen || searchingAssets) ? '▲' : '▼'} Everything else ({restAssets.length})
                </button>
                {(restOpen || searchingAssets) && restAssets.map(renderAssetRow)}
              </>
            )}
          </div>
        )}

      {showModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowModal(false)}>
          <div className="modal">
            <div className="modal-title">{editId ? (form.category === 'Inventory' ? 'Edit Inventory Item' : (form.category === 'Non-asset' ? 'Edit Service' : 'Edit Asset')) : (view === 'inventory' ? 'Add Inventory Item' : view === 'non_assets' ? 'Add Service' : 'Add New Asset')}</div>
            {error && <div className="alert alert-error">{error}</div>}
            <div className="form-group">
              <label className="form-label">{form.category === 'Non-asset' ? 'Service or check name *' : 'Asset Name *'}</label>
              <input className="form-input" value={form.name} onChange={e => setField('name', e.target.value)} placeholder={form.category === 'Non-asset' ? 'e.g. First aid kit check, Test and tag, Pest control' : 'e.g. Wharenui Main Hall'} />
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Category</label>
                {form.category === 'Non-asset'
                  ? <input className="form-input" value="Service" disabled />
                  : <select className="form-input" value={form.category} onChange={e => setField('category', e.target.value)}>
                      {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                    </select>}
              </div>
              <div className="form-group">
                <label className="form-label">Condition</label>
                <select className="form-input" value={form.condition} onChange={e => setField('condition', e.target.value)}>
                  {!form.condition && <option value="">Not assessed</option>}
                  {CONDITIONS.map(c => <option key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>)}
                </select>
              </div>
            </div>
            {entities.length > 0 && (
              <div className="form-group">
                <label className="form-label">Entity</label>
                <select className="form-input" value={form.entity_id} onChange={e => setField('entity_id', e.target.value)}>
                  <option value="">— Shared (all entities) —</option>
                  {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
                </select>
              </div>
            )}
            {documents.length > 0 && (
              <div className="form-group">
                <label className="form-label">Link to Existing Document (optional)</label>
                <select className="form-input" value={form.linked_document_id} onChange={e => setField('linked_document_id', e.target.value)}>
                  <option value="">— No linked document —</option>
                  {documents.map(d => <option key={d.id} value={d.id}>{d.title} ({d.category})</option>)}
                </select>
              </div>
            )}
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Location</label>
                <input className="form-input" value={form.location} onChange={e => setField('location', e.target.value)} placeholder="e.g. Main grounds" />
              </div>
              {form.category === 'Inventory' ? (
                <div className="form-group">
                  <label className="form-label">Sub-category</label>
                  <select className="form-input" value={form.inventory_category} onChange={e => setField('inventory_category', e.target.value)}>
                    {INVENTORY_CATEGORIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
              ) : form.category === 'Non-asset' ? <div /> : (
                <div className="form-group">
                  <label className="form-label">Estimated Value ($)</label>
                  <input type="number" className="form-input" value={form.value} onChange={e => setField('value', e.target.value)} placeholder="e.g. 50000" />
                </div>
              )}
            </div>
            {NON_ASSETS && form.category !== 'Inventory' && TASK_CYCLE && editId && scheduleByAsset[editId] ? (
              <div style={{ fontSize: 14, color: 'var(--text2)', margin: '0 0 12px' }}>
                Last serviced and next due are set from the Maintenance Schedule. To change them, change the schedule item or complete its task.
              </div>
            ) : NON_ASSETS && form.category !== 'Inventory' && (
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">Last serviced</label>
                  <input type="date" className="form-input" value={form.last_service} onChange={e => setField('last_service', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Next service due</label>
                  <input type="date" className="form-input" value={form.next_service} onChange={e => setField('next_service', e.target.value)} />
                </div>
              </div>
            )}
            {form.category === 'Non-asset' ? null : form.category === 'Inventory' ? (
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">Quantity on Hand</label>
                  <input type="number" className="form-input" value={form.quantity} onChange={e => setField('quantity', e.target.value)} placeholder="e.g. 24" min="0" />
                </div>
                <div className="form-group">
                  <label className="form-label">Last Stocktake Date</label>
                  <input type="date" className="form-input" value={form.last_stocktake} onChange={e => setField('last_stocktake', e.target.value)} />
                </div>
              </div>
            ) : (
              <>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">Purchase Date</label>
                    <input type="date" className="form-input" value={form.purchase_date} onChange={e => setField('purchase_date', e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Purchase Cost ($)</label>
                    <input type="number" className="form-input" value={form.purchase_cost} onChange={e => setField('purchase_cost', e.target.value)} placeholder="e.g. 25000" />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">Expected Lifespan (years)</label>
                    <input type="number" className="form-input" value={form.lifespan_years} onChange={e => setField('lifespan_years', e.target.value)} placeholder="e.g. 20" min="1" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Replacement Cost Estimate ($)</label>
                    <input type="number" className="form-input" value={form.replacement_cost} onChange={e => setField('replacement_cost', e.target.value)} placeholder="e.g. 30000" />
                  </div>
                </div>
                {NON_ASSETS && (() => {
                  const lc = lifeCycle({ purchase_date: form.purchase_date, lifespan_years: form.lifespan_years });
                  return (
                    <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 12 }}>
                      {lc.replaceOn
                        ? <>Replace by <strong>{formatDate(lc.replaceOn)}</strong>, worked out from the purchase date and expected lifespan{lc.usedPct != null ? <> · <strong>{Math.min(lc.usedPct, 100)}%</strong> of its life used ({STAGE_LABEL[lc.stage]})</> : null}.</>
                        : 'Add the purchase date and expected lifespan and the replace-by date is worked out for you.'}
                    </div>
                  );
                })()}
              </>
            )}
            <div className="form-group">
              <label className="form-label">Notes</label>
              <textarea className="form-input" rows={3} value={form.notes} onChange={e => setField('notes', e.target.value)} placeholder="Condition details, maintenance notes..." style={{ resize: 'vertical' }} />
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving...' : editId ? 'Save Changes' : view === 'inventory' ? 'Add Item' : 'Add Asset'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
