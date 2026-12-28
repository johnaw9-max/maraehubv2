import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useSortPreference } from '../lib/useSortPreference';
import ViewToggle from './ViewToggle';
import ListRow, { LIST_ROW_RESPONSIVE_CSS } from './ListRow';
import { openOnClick, clickable } from '../lib/rowClick';

const CATEGORIES = ['General', 'Urgent', 'Event', 'Maintenance'];
const CAT_COLORS = {
  Urgent: { bg: '#faeae7', color: '#a63020', border: '#a63020' },
  Event: { bg: '#fdf0dc', color: '#c8902a', border: '#c8902a' },
  Maintenance: { bg: '#fdf0dc', color: '#c8902a', border: '#c8902a' },
  General: { bg: '#e8f4ef', color: '#2d6e57', border: '#2d6e57' },
};
const EMPTY_FORM = { title: '', body: '', category: 'General' };

export default function NoticeboardManager({ isTrustee, profile }) {
  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [maraeName, setMaraeName] = useState('');
  const [copiedId, setCopiedId]   = useState(null);

  useEffect(() => { fetchNotices(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchNotices() {
    setLoading(true);
    const [noticeRes, settingsRes] = await Promise.all([
      supabase.from('notices').select('*').order('created_at', { ascending: false }),
      supabase.from('marae_settings').select('marae_name').maybeSingle(),
    ]);
    setNotices(noticeRes.data || []);
    setMaraeName(settingsRes.data?.marae_name || '');
    setLoading(false);
  }

  function copyToFacebook(id, text) {
    const finish = () => { setCopiedId(id); setTimeout(() => setCopiedId(null), 2000); };
    if (navigator.clipboard) { navigator.clipboard.writeText(text).then(finish); }
    else {
      const el = document.createElement('textarea');
      el.value = text; document.body.appendChild(el); el.select();
      document.execCommand('copy'); document.body.removeChild(el); finish();
    }
  }

  async function handlePost() {
    if (!form.title.trim() || !form.body.trim()) { setError('Please fill in title and message'); return; }
    setSaving(true); setError('');
    const payload = { title: form.title.trim(), body: form.body.trim(), category: form.category };
    const { error } = editId
      ? await supabase.from('notices').update(payload).eq('id', editId)
      : await supabase.from('notices').insert({ ...payload, author: profile?.full_name || 'Trustee' });
    if (error) { setError(error.message); setSaving(false); return; }
    setForm(EMPTY_FORM);
    setEditId(null);
    setShowForm(false);
    setSaving(false);
    fetchNotices();
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this notice?')) return;
    await supabase.from('notices').delete().eq('id', id);
    fetchNotices();
  }

  function formatDate(d) {
    if (!d) return '';
    return new Date(d).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function setField(k, v) { setForm(f => ({ ...f, [k]: v })); }

  const filtered = filter === 'all' ? notices : notices.filter(n => n.category === filter);
  // Compact/Detailed view, same shared ViewToggle Compliance uses.
  // Default 'detailed' -- the existing cards are unchanged for anyone
  // who never touches the toggle.
  const [itemsViewMode, setItemsViewMode] = useSortPreference('notices_view', 'compact');

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h2 style={{ fontSize: 22 }}>Noticeboard</h2>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Announcements for the whānau</p>
        </div>
        {isTrustee && (
          <button className="btn-primary" onClick={() => { setShowForm(true); setEditId(null); setError(''); setForm(EMPTY_FORM); }}>
            + Post Notice
          </button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {['all', ...CATEGORIES].map(cat => (
          <button key={cat} onClick={() => setFilter(cat)}
            style={{
              padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600,
              border: '1px solid var(--border)', cursor: 'pointer',
              background: filter === cat ? 'var(--brand)' : 'var(--surface)',
              color: filter === cat ? '#fff' : 'var(--text2)',
              fontFamily: 'DM Sans, sans-serif',
            }}>
            {cat === 'all' ? 'All Notices' : cat}
          </button>
        ))}
        <ViewToggle mode={itemsViewMode} onChange={setItemsViewMode} />
      </div>

      {isTrustee && showForm && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="modal-title" style={{ fontSize: 16, marginBottom: 16 }}>{editId ? 'Edit Notice' : 'Post a Notice'}</div>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-group">
            <label className="form-label">Title *</label>
            <input className="form-input" value={form.title} onChange={e => setField('title', e.target.value)} placeholder="e.g. Marae closed this weekend" />
          </div>
          <div className="form-group">
            <label className="form-label">Message *</label>
            <textarea className="form-input" rows={4} value={form.body} onChange={e => setField('body', e.target.value)} placeholder="Write your notice here..." style={{ resize: 'vertical' }} />
          </div>
          <div className="form-group">
            <label className="form-label">Category</label>
            <select className="form-input" value={form.category} onChange={e => setField('category', e.target.value)}>
              {CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="modal-actions">
            <button className="btn-secondary" onClick={() => { setShowForm(false); setEditId(null); }}>Cancel</button>
            <button className="btn-primary" onClick={handlePost} disabled={saving}>{saving ? 'Saving...' : editId ? 'Save Changes' : 'Post Notice'}</button>
          </div>
        </div>
      )}

      {itemsViewMode === 'compact' && <style>{LIST_ROW_RESPONSIVE_CSS}</style>}

      {loading ? (
        <div className="loading">Loading notices...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <div className="emoji">📢</div>
          <div>No notices yet{filter !== 'all' ? ` in ${filter}` : ''}.</div>
        </div>
      ) : itemsViewMode === 'compact' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.map(n => {
            const style = CAT_COLORS[n.category] || CAT_COLORS.General;
            return (
              <div key={n.id} className="panel" style={{ padding: 0, overflow: 'visible' }}>
                <ListRow
                  onClick={isTrustee ? () => { setForm({ title: n.title || '', body: n.body || '', category: n.category || 'General' }); setEditId(n.id); setError(''); setShowForm(true); } : undefined}
                  chip={<span style={{ fontSize: 11, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: style.bg, color: style.color, flexShrink: 0, whiteSpace: 'nowrap' }}>{n.category}</span>}
                  title={n.title}
                  meta={[
                    <span key="author" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>
                      {n.author} · {formatDate(n.created_at)}
                    </span>,
                  ]}
                  menu={isTrustee ? (
                    <span style={{ display: 'flex', gap: 6, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                      <button
                        onClick={() => { setForm({ title: n.title || '', body: n.body || '', category: n.category || 'General' }); setEditId(n.id); setError(''); setShowForm(true); }}
                        style={{ fontSize: 13, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}
                      >
                        Edit
                      </button>
                      <button onClick={() => handleDelete(n.id)} style={{ padding: '2px 8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', fontSize: 13 }}>Delete</button>
                    </span>
                  ) : null}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(n => {
            const style = CAT_COLORS[n.category] || CAT_COLORS.General;
            return (
              <div key={n.id} className="panel" onClick={isTrustee ? openOnClick(() => { setForm({ title: n.title || '', body: n.body || '', category: n.category || 'General' }); setEditId(n.id); setError(''); setShowForm(true); }) : undefined} style={{ borderLeft: `4px solid ${style.border}`, ...(isTrustee ? clickable : {}) }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{n.title}</span>
                    <span style={{ fontSize: 10, borderRadius: 20, padding: '2px 8px', fontWeight: 600, background: style.bg, color: style.color }}>{n.category}</span>
                  </div>
                  {isTrustee && (
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        onClick={() => { setForm({ title: n.title || '', body: n.body || '', category: n.category || 'General' }); setEditId(n.id); setError(''); setShowForm(true); }}
                        style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}
                      >
                        Edit
                      </button>
                      <button onClick={() => handleDelete(n.id)} style={{ padding: '2px 8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', fontSize: 13 }}>Delete</button>
                    </div>
                  )}
                </div>
                <p style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.6, marginBottom: 10 }}>{n.body}</p>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontSize: 11, color: 'var(--text3)' }}>{n.author} · {formatDate(n.created_at)}</div>
                  <button
                    onClick={() => copyToFacebook(n.id, `📢 ${n.title}\n${n.body}\n— ${maraeName || 'Our Marae'}`)}
                    style={{ fontSize: 11, fontWeight: 700, color: '#1a4a3a', background: copiedId === n.id ? '#d4edda' : '#f5f5f5', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    {copiedId === n.id ? 'Copied ✅' : '📋 Copy to Facebook'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
