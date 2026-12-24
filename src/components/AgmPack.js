import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { buildAgmPack, agmPackToText } from '../lib/agmPack';

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// A draft AGM pack, built from the past year's hui, decisions, jobs and maintenance the app already holds.
// Nothing is saved. Trustees edit the text, then copy or print it.
export default function AgmPack({ meetings, actions, resolutions, onClose }) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState('');
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [note, setNote] = useState('');
  const [maraeName, setMaraeName] = useState('');
  const [jobs, setJobs] = useState([]);
  const [completions, setCompletions] = useState([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.from('marae_settings').select('marae_name').limit(1).maybeSingle(),
      supabase.from('compliance_items').select('name, due_date').not('due_date', 'is', null),
      supabase.from('compliance_completions').select('done_on'),
    ]).then(([m, c, d]) => {
      if (!live) return;
      setMaraeName(m.data?.marae_name || '');
      setJobs(c.data || []);
      setCompletions(d.data || []);
      setReady(true);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!ready || edited) return;
    setText(agmPackToText(buildAgmPack({ maraeName, agmDate: date, today, meetings, actions, resolutions, completions, jobs })));
  }, [ready, edited, date, maraeName, today, meetings, actions, resolutions, completions, jobs]);

  function copy() {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => setNote('Copied.'), () => setNote('Could not copy. Select the text and copy it.'));
    } else {
      setNote('Could not copy. Select the text and copy it.');
    }
  }

  function print() {
    const w = window.open('', '_blank');
    if (!w) { setNote('Your browser blocked the print window. Please allow pop-ups for this site.'); return; }
    w.document.open();
    w.document.write(`<html><head><title>AGM pack</title></head><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;padding:24px"><pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(text)}</pre></body></html>`);
    w.document.close(); w.focus(); w.print();
  }

  return (
    <div data-testid="agm-pack" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18, marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong style={{ fontSize: 15 }}>📋 AGM pack</strong>
        <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--text3)' }}>✕</button>
      </div>
      <p style={{ fontSize: 14, color: 'var(--text3)', margin: '0 0 12px' }}>
        Built from the last 12 months of your hui, decisions, jobs and maintenance. Change anything, then print or copy it. Nothing is saved.
      </p>
      <div className="form-group" style={{ maxWidth: 220 }}>
        <label className="form-label">Date of the AGM</label>
        <input className="form-input" type="date" value={date} min={today} onChange={e => setDate(e.target.value)} />
      </div>
      <textarea
        className="form-input"
        data-testid="agm-pack-text"
        style={{ width: '100%', minHeight: 320, fontFamily: 'inherit', lineHeight: 1.5 }}
        value={ready ? text : 'Loading…'}
        onChange={e => { setText(e.target.value); setEdited(true); }}
        disabled={!ready}
      />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
        <button className="btn-primary" type="button" onClick={print} disabled={!ready}>🖨 Print</button>
        <button className="btn-secondary" type="button" onClick={copy} disabled={!ready}>Copy</button>
        {edited && <button className="btn-secondary" type="button" onClick={() => setEdited(false)}>Start again</button>}
        {note && <span style={{ fontSize: 13, color: 'var(--text3)' }}>{note}</span>}
      </div>
    </div>
  );
}
