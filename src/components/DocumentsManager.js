import React, { useState, useEffect, useRef } from 'react'; // updated
import { openStorageFile } from '../lib/storageLinks';
import { supabase } from '../lib/supabase';
import { logAudit } from '../lib/audit';
import CharterGenerator from './CharterGenerator';
import HSPolicyGenerator from './HSPolicyGenerator';
import { CHARTER_DOCUMENT_TITLE } from '../lib/gettingStarted';
import { useSortPreference } from '../lib/useSortPreference';
import ViewToggle from './ViewToggle';
import SearchBox from './SearchBox';
import { matchesQuery } from '../lib/listSearch';
import { TRASH_RETENTION_DAYS, daysLeft, permanentlyDelete, purgeExpired } from '../lib/documentTrash';
import ListRow, { LIST_ROW_RESPONSIVE_CSS } from './ListRow';
import DocumentReader from './DocumentReader';
import { useAiDrafting } from '../lib/useAiDrafting';
import { openOnClick, clickable } from '../lib/rowClick';
 
const CATEGORIES = ['Governance', 'Finance', 'Legal', 'Health & Safety', 'Policies', 'Other'];
 
const EXT_ICONS = { pdf: '📄', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊', png: '🖼️', jpg: '🖼️', jpeg: '🖼️' };
 
 
const CAT_COLORS = {
  'Governance': { bg: '#e8f4ef', color: '#1a4a3a' },
  'Finance': { bg: '#fdf0dc', color: '#c8902a' },
  'Legal': { bg: '#e8eef8', color: '#1a4a8a' },
  'Health & Safety': { bg: '#faeae7', color: '#a63020' },
  'Policies': { bg: '#f0ecf8', color: '#6b42a8' },
  'Other': { bg: '#f5f0e8', color: '#4a4438' },
};
 
const EMPTY_FORM = { title: '', category: 'Governance', notes: '', entity_id: '' };

export default function DocumentsManager() {
  const [docs, setDocs] = useState([]);
  const [entities, setEntities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [docSearch, setDocSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [showCharterGenerator, setShowCharterGenerator] = useState(false);
  const [editingCharterDoc, setEditingCharterDoc] = useState(null);
  const [showHSPolicyGenerator, setShowHSPolicyGenerator] = useState(false);
  const [linkedCompliance, setLinkedCompliance] = useState({});
  const [linkedAssets, setLinkedAssets] = useState({});
  const [showTrash, setShowTrash] = useState(false);
  const [trashed, setTrashed] = useState([]);
  const [trashMsg, setTrashMsg] = useState('');
  const fileRef = useRef();

  // Document reader: switched on per app with REACT_APP_DOCUMENT_READER=on (test app first).
  const readerOn = process.env.REACT_APP_DOCUMENT_READER === 'on';
  const [readerDoc, setReaderDoc] = useState(null);
  const [maraeName, setMaraeName] = useState('');
  const [maraeEntityId, setMaraeEntityId] = useState(null);
  const [aiDraftingEnabled, setAiDraftingEnabled] = useState(false);
  const [isAdminTrustee, setIsAdminTrustee] = useState(false);
  const { ConsentModal, requestConsent } = useAiDrafting(maraeEntityId, aiDraftingEnabled);
  useEffect(() => {
    if (!readerOn) return;
    supabase.from('marae_settings').select('id, marae_name, ai_drafting_enabled').single()
      .then(({ data }) => {
        setMaraeName(data?.marae_name || 'Our Marae');
        setMaraeEntityId(data?.id || null);
        setAiDraftingEnabled(!!data?.ai_drafting_enabled);
      });
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      supabase.from('profiles').select('trustee_role').eq('id', user.id).maybeSingle()
        .then(({ data }) => setIsAdminTrustee(data?.trustee_role === 'admin'));
    });
  }, [readerOn]);
  const canRead = doc => readerOn && doc.file_url && String(doc.file_type || '').toLowerCase() === 'pdf';
 
  useEffect(() => { fetchDocs(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
 
  async function fetchDocs() {
    setLoading(true);
    const [docRes, entRes, complianceRes, assetsRes] = await Promise.all([
      supabase.from('documents').select('*').is('deleted_at', null).order('created_at', { ascending: false }),
      supabase.from('entities').select('id, name').order('name'),
      supabase.from('compliance_items').select('id, name, linked_document_id').not('linked_document_id', 'is', null),
      supabase.from('assets').select('id, name, linked_document_id').not('linked_document_id', 'is', null),
    ]);
    setDocs(docRes.data || []);
    setEntities(entRes.data || []);
    const grouped = {};
    (complianceRes.data || []).forEach(c => {
      (grouped[c.linked_document_id] ||= []).push(c);
    });
    setLinkedCompliance(grouped);
    const groupedAssets = {};
    (assetsRes.data || []).forEach(a => {
      (groupedAssets[a.linked_document_id] ||= []).push(a);
    });
    setLinkedAssets(groupedAssets);
    setLoading(false);
  }
 
  function getExt(filename) {
    return filename ? filename.split('.').pop().toLowerCase() : '';
  }
 
  function formatSize(bytes) {
    if (!bytes) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }
 
  function formatDate(d) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
  }
 
  function handleFileSelect(f) {
    if (!f) return;
    setFile(f);
    if (!form.title) setForm(prev => ({ ...prev, title: f.name.replace(/\.[^.]+$/, '') }));
  }
 
  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFileSelect(f);
  }
 
  async function handleUpload() {
    if (!form.title.trim()) { setError('Please enter a document title'); return; }
    setUploading(true);
    setError('');
 
    let file_url = null;
    let file_name = null;
    let file_size = null;
    let file_type = null;
 
    if (file) {
      const ext = getExt(file.name);
      const path = `documents/${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
      const { error: uploadError } = await supabase.storage
        .from('documents')
        .upload(path, file);
 
      if (uploadError) {
        // If storage bucket doesn't exist yet, save record without file
        console.warn('Storage upload failed:', uploadError.message);
      } else {
        file_url = path;
      }
 
      file_name = file.name;
      file_size = file.size;
      file_type = ext;
    }
 
    const { error: dbError } = await supabase.from('documents').insert({
      title: form.title.trim(),
      category: form.category,
      notes: form.notes.trim(),
      file_name,
      file_size,
      file_type,
      file_url,
      entity_id: form.entity_id || null,
    });

    if (dbError) {
      setError(dbError.message);
      setUploading(false);
      return;
    }

    logAudit({
      entityId: form.entity_id,
      action: file ? 'upload' : 'create',
      resourceType: 'document',
      resourceName: form.title.trim(),
      metadata: { category: form.category, file_name, file_size },
    });

    setShowModal(false);
    setForm(EMPTY_FORM);
    setFile(null);
    setUploading(false);
    fetchDocs();
  }
 
  async function openSignedUrl(bucket, fileRef) {
    const r = await openStorageFile(supabase, bucket, fileRef);
    if (!r.ok) alert(r.message);
  }

  async function handleDelete(doc) {
    if (!window.confirm(`Delete "${doc.title}"?\n\nIt moves to Recently deleted and can be restored for ${TRASH_RETENTION_DAYS} days.`)) return;
    const { data: { user } } = await supabase.auth.getUser();
    const { error: delError } = await supabase.from('documents')
      .update({ deleted_at: new Date().toISOString(), deleted_by: user?.id || null })
      .eq('id', doc.id);
    if (delError) { alert('Could not delete this document: ' + delError.message); return; }
    logAudit({
      entityId: doc.entity_id,
      action: 'delete',
      resourceType: 'document',
      resourceId: doc.id,
      resourceName: doc.title,
      metadata: { category: doc.category, file_name: doc.file_name, recoverable_days: TRASH_RETENTION_DAYS },
    });
    fetchDocs();
    if (showTrash) loadTrash();
  }

  // Recently deleted. Anything past the retention window is permanently removed here,
  // the next time a trustee opens the library (no scheduled job needed).
  async function loadTrash() {
    const { data } = await supabase.from('documents').select('*').not('deleted_at', 'is', null).order('deleted_at', { ascending: false });
    const rows = data || [];
    const purged = await purgeExpired(supabase, rows);
    setTrashed(purged > 0 ? rows.filter(d => daysLeft(d.deleted_at) > 0) : rows);
  }

  async function openTrash() {
    setTrashMsg('');
    setShowTrash(true);
    await loadTrash();
  }

  async function handleRestore(doc) {
    const { error: rErr } = await supabase.from('documents').update({ deleted_at: null, deleted_by: null }).eq('id', doc.id);
    if (rErr) { setTrashMsg('Could not restore: ' + rErr.message); return; }
    logAudit({
      entityId: doc.entity_id, action: 'update', resourceType: 'document', resourceId: doc.id,
      resourceName: doc.title, metadata: { restored_from_recently_deleted: true },
    });
    setTrashMsg(`"${doc.title}" restored.`);
    await loadTrash();
    fetchDocs();
  }

  async function handleDeleteForever(doc) {
    if (!window.confirm(`Permanently delete "${doc.title}"?\n\nThis cannot be undone.`)) return;
    const r = await permanentlyDelete(supabase, doc);
    if (!r.ok) { setTrashMsg('Could not delete: ' + r.message); return; }
    logAudit({
      entityId: doc.entity_id, action: 'delete', resourceType: 'document', resourceId: doc.id,
      resourceName: doc.title, metadata: { permanent: true },
    });
    setTrashMsg(`"${doc.title}" permanently deleted.`);
    await loadTrash();
  }
 
  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }
 
  // Typing in the search box looks across every category, so a document is never hidden behind a category button.
  const searchingDocs = docSearch.trim().length > 0;
  const filtered = (filter === 'all' || searchingDocs ? docs : docs.filter(d => d.category === filter))
    .filter(d => entityFilter === 'all' || d.entity_id === entityFilter || d.entity_id === null)
    .filter(d => matchesQuery([d.title, d.category, d.file_name, d.notes], docSearch));
  // Compact/Detailed view, same shared ViewToggle Compliance uses.
  // Default 'detailed' -- the existing cards are unchanged for anyone
  // who never touches the toggle.
  const [itemsViewMode, setItemsViewMode] = useSortPreference('documents_view', 'compact');

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h2 style={{ fontSize: 22 }}>Document Library</h2>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Marae charters, policies, and important files</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {filter === 'Governance' && (
            <button className="btn-secondary" onClick={() => setShowCharterGenerator(true)}>
              📝 Fill Out Charter Template
            </button>
          )}
          {filter === 'Health & Safety' && (
            <button className="btn-secondary" onClick={() => setShowHSPolicyGenerator(true)}>
              📝 Fill Out H&amp;S Policy
            </button>
          )}
          <button className="btn-secondary" onClick={openTrash}>
            🗑️ Recently deleted
          </button>
          <button className="btn-primary" onClick={() => { setShowModal(true); setError(''); setForm(EMPTY_FORM); setFile(null); }}>
            + Upload Document
          </button>
        </div>
      </div>
 
      <SearchBox value={docSearch} onChange={setDocSearch} placeholder="🔍 Search documents by title, category or notes"
        label="Search documents" shown={filtered.length} total={docs.length} />

      {/* CATEGORY FILTERS */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {['all', ...CATEGORIES].map(cat => (
          <button key={cat} onClick={() => setFilter(cat)}
            style={{
              padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600,
              border: '1px solid var(--border)', cursor: 'pointer',
              background: filter === cat ? 'var(--brand)' : 'var(--surface)',
              color: filter === cat ? '#fff' : 'var(--text2)',
              textTransform: cat === 'all' ? 'capitalize' : 'none',
              fontFamily: 'DM Sans, sans-serif',
            }}>
            {cat === 'all' ? 'All Documents' : cat}
          </button>
        ))}
        {entities.length > 0 && (
          <select className="form-input" style={{ width: 'auto', fontSize: 12, padding: '6px 12px', borderRadius: 20 }} value={entityFilter} onChange={e => setEntityFilter(e.target.value)}>
            <option value="all">All Entities</option>
            {entities.map(ent => <option key={ent.id} value={ent.id}>{ent.name}</option>)}
          </select>
        )}
        <ViewToggle mode={itemsViewMode} onChange={setItemsViewMode} />
      </div>

      {itemsViewMode === 'compact' && <style>{LIST_ROW_RESPONSIVE_CSS}</style>}

      {/* DOCUMENT LIST */}
      {loading ? (
        <div className="loading">Loading documents...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <div className="emoji">{searchingDocs ? '🔍' : '📁'}</div>
          <div>{searchingDocs ? `No document matches “${docSearch.trim()}”.` : `No documents yet${filter !== 'all' ? ` in ${filter}` : ''}.`}</div>
          {!searchingDocs && (
          <button className="btn-primary" style={{ marginTop: 16 }} onClick={() => setShowModal(true)}>
            + Upload First Document
          </button>
          )}
        </div>
      ) : itemsViewMode === 'compact' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.map(doc => {
            const ext = doc.file_type || getExt(doc.file_name || '');
            const catStyle = CAT_COLORS[doc.category] || CAT_COLORS['Other'];
            const entityName = doc.entity_id ? entities.find(e => e.id === doc.entity_id)?.name : null;
            return (
              <div key={doc.id} className="panel" style={{ padding: 0, overflow: 'visible' }}>
                <ListRow
                  onClick={doc.file_url ? openOnClick(() => openSignedUrl('documents', doc.file_url)) : undefined}
                  leading={<span style={{ fontSize: 16, flexShrink: 0 }}>{EXT_ICONS[ext] || '📄'}</span>}
                  chip={<span style={{ fontSize: 11, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: catStyle.bg, color: catStyle.color, flexShrink: 0, whiteSpace: 'nowrap' }}>{doc.category}</span>}
                  title={doc.title}
                  meta={[
                    entityName && (
                      <span key="entity" style={{ fontSize: 11, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)', whiteSpace: 'nowrap' }}>
                        {entityName}
                      </span>
                    ),
                    <span key="date" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>
                      {formatDate(doc.created_at)}
                    </span>,
                  ]}
                  menu={
                    <span style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      {doc.title === CHARTER_DOCUMENT_TITLE && (
                        <button onClick={() => setEditingCharterDoc(doc)} style={{ height: 28, padding: '0 10px', fontWeight: 600, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, color: 'var(--brand)' }} title="Edit">Edit</button>
                      )}
                      {doc.file_url && (
                        <button onClick={() => openSignedUrl('documents', doc.file_url)} style={{ height: 28, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--brand)' }} title="Open this document to view it">Open to view</button>
                      )}
                      {canRead(doc) && (
                        <button onClick={() => setReaderDoc(doc)} style={{ height: 28, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--brand)' }} title="Let the AI suggest goals, risks and more from this document. You decide what to keep.">🔎 Suggest items</button>
                      )}
                      <button onClick={() => handleDelete(doc)} style={{ height: 28, padding: '0 10px', fontWeight: 600, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, color: 'var(--danger)' }} title="Delete">Delete</button>
                    </span>
                  }
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(doc => {
            const ext = doc.file_type || getExt(doc.file_name || '');
            const catStyle = CAT_COLORS[doc.category] || CAT_COLORS['Other'];
            const entityName = doc.entity_id ? entities.find(e => e.id === doc.entity_id)?.name : null;
            const linkedItems = linkedCompliance[doc.id] || [];
            const linkedAssetItems = linkedAssets[doc.id] || [];
            return (
              <div key={doc.id} className="panel" onClick={doc.file_url ? openOnClick(() => openSignedUrl('documents', doc.file_url)) : undefined} style={{ display: 'flex', alignItems: 'center', gap: 14, ...(doc.file_url ? clickable : {}) }}>
                <div style={{ width: 44, height: 44, borderRadius: 8, background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0 }}>
                  {EXT_ICONS[ext] || '📄'}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{doc.title}</span>
                    <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: catStyle.bg, color: catStyle.color }}>
                      {doc.category}
                    </span>
                    {entityName && (
                      <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                        {entityName}
                      </span>
                    )}
                    {linkedItems.length > 0 && (
                      <span
                        title={linkedItems.map(c => c.name).join(', ')}
                        style={{ fontSize: 10, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: '#e8f4ef', color: '#1a4a3a', border: '1px solid #a8d8c0' }}
                      >
                        🔗 Evidence for {linkedItems.length} compliance item{linkedItems.length !== 1 ? 's' : ''}
                      </span>
                    )}
                    {linkedAssetItems.length > 0 && (
                      <span
                        title={linkedAssetItems.map(a => a.name).join(', ')}
                        style={{ fontSize: 10, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: '#e8f4ef', color: '#1a4a3a', border: '1px solid #a8d8c0' }}
                      >
                        🔗 Evidence for {linkedAssetItems.length} asset{linkedAssetItems.length !== 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 12, fontSize: 11, color: 'var(--text3)', flexWrap: 'wrap' }}>
                    {doc.notes && <span>{doc.notes}</span>}
                    {doc.file_name && <span>📎 {doc.file_name}</span>}
                    {doc.file_size && <span>{formatSize(doc.file_size)}</span>}
                    <span>{formatDate(doc.created_at)}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  {doc.title === CHARTER_DOCUMENT_TITLE && (
                    <button onClick={() => setEditingCharterDoc(doc)}
                      style={{ height: 32, padding: '0 10px', fontWeight: 600, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, color: 'var(--brand)' }}
                      title="Edit">Edit</button>
                  )}
                  {doc.file_url && (
                    <button onClick={() => openSignedUrl('documents', doc.file_url)}
                      style={{ height: 32, padding: '0 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--brand)' }}
                      title="Open this document to view it">Open to view</button>
                  )}
                  {canRead(doc) && (
                    <button onClick={() => setReaderDoc(doc)}
                      style={{ height: 32, padding: '0 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--brand)' }}
                      title="Let the AI suggest goals, risks and more from this document. You decide what to keep.">🔎 Suggest items</button>
                  )}
                  <button onClick={() => handleDelete(doc)}
                    style={{ height: 32, padding: '0 10px', fontWeight: 600, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 13, color: 'var(--danger)' }}
                    title="Delete">Delete</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
 
      {/* UPLOAD MODAL */}
      {readerOn && <ConsentModal />}
      {readerOn && readerDoc && (
        <DocumentReader
          doc={readerDoc}
          maraeName={maraeName}
          requestConsent={requestConsent}
          canSave={isAdminTrustee}
          onSaved={fetchDocs}
          onClose={() => setReaderDoc(null)}
        />
      )}

      {showModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowModal(false)}>
          <div className="modal">
            <div className="modal-title">Upload Document</div>
            {error && <div className="alert alert-error">{error}</div>}
 
            {/* DROP ZONE */}
            <div
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileRef.current.click()}
              style={{
                border: `2px dashed ${dragOver ? 'var(--brand)' : 'var(--border)'}`,
                borderRadius: 10, padding: 24, textAlign: 'center',
                marginBottom: 16, cursor: 'pointer',
                background: dragOver ? '#eaf4f0' : 'var(--surface2)',
                transition: 'all 0.2s'
              }}>
              <div style={{ fontSize: 28, marginBottom: 8 }}>☁️</div>
              {file ? (
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)' }}>{file.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>{formatSize(file.size)}</div>
                </div>
              ) : (
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>Click to browse or drag & drop</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>PDF, Word, Excel, Images</div>
                </div>
              )}
            </div>
            <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={e => handleFileSelect(e.target.files[0])} />
 
            <div className="form-group">
              <label className="form-label">Document Title *</label>
              <input className="form-input" value={form.title} onChange={e => setField('title', e.target.value)} placeholder="e.g. Marae Charter 2024" />
            </div>
 
            <div className="form-group">
              <label className="form-label">Category</label>
              <select className="form-input" value={form.category} onChange={e => setField('category', e.target.value)}>
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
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

            <div className="form-group">
              <label className="form-label">Notes (optional)</label>
              <textarea className="form-input" rows={3} value={form.notes} onChange={e => setField('notes', e.target.value)} placeholder="Any notes about this document..." style={{ resize: 'vertical' }} />
            </div>
 
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleUpload} disabled={uploading}>
                {uploading ? 'Uploading...' : '+ Save Document'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTrash && (
        <div className="modal-overlay" onClick={() => setShowTrash(false)}>
          <div className="modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: 6 }}>Recently deleted</h3>
            <p style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 14 }}>
              Deleted documents are kept for {TRASH_RETENTION_DAYS} days. Restore one to put it back, or delete it forever.
            </p>
            {trashMsg && <div data-testid="trash-msg" style={{ fontSize: 13, marginBottom: 10, color: 'var(--brand)' }}>{trashMsg}</div>}
            {trashed.length === 0 ? (
              <div className="empty-state" style={{ padding: 16 }}>Nothing has been deleted recently.</div>
            ) : trashed.map(d => (
              <div key={d.id} data-testid="trash-row" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{d.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                    Deleted {new Date(d.deleted_at).toLocaleDateString('en-NZ')} · {daysLeft(d.deleted_at)} day{daysLeft(d.deleted_at) === 1 ? '' : 's'} left
                  </div>
                </div>
                <button className="btn-primary" style={{ fontSize: 12, padding: '6px 12px' }} onClick={() => handleRestore(d)}>Restore</button>
                <button className="btn-secondary" style={{ fontSize: 12, padding: '6px 12px' }} onClick={() => handleDeleteForever(d)}>Delete forever</button>
              </div>
            ))}
            <div className="modal-actions"><button className="btn-secondary" onClick={() => setShowTrash(false)}>Close</button></div>
          </div>
        </div>
      )}

      {showCharterGenerator && <CharterGenerator onClose={() => { setShowCharterGenerator(false); fetchDocs(); }} />}
      {editingCharterDoc && (
        <CharterGenerator
          initialValues={editingCharterDoc.charter_fields}
          onClose={() => { setEditingCharterDoc(null); fetchDocs(); }}
        />
      )}
      {showHSPolicyGenerator && <HSPolicyGenerator onClose={() => setShowHSPolicyGenerator(false)} />}
    </div>
  );
}
 
