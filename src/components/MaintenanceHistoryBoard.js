import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { buildMonthColumns, buildBoardRows, buildGapSummary, buildBoardPrintHtml, formatDay, filterRowsByName } from '../lib/complianceEvidence';
import { getItemComplianceStatus } from '../lib/complianceStatus';

// One-page board: every compliance item against the last 12 months, showing when it was
// actually done. Click a row to open its full history, proof and print page.
export default function MaintenanceHistoryBoard({ items, categories, refreshKey, onOpenHistory, onAddItem, maraeName }) {
  const [completions, setCompletions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [showNoRecord, setShowNoRecord] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error: err } = await supabase
        .from('compliance_completions').select('compliance_item_id, done_on');
      if (cancelled) return;
      if (err) { setError('Could not load the history. Please try again.'); setCompletions([]); }
      else { setError(''); setCompletions(data || []); }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [refreshKey]);

  const todayStr = new Date().toISOString().split('T')[0];
  const months = buildMonthColumns(todayStr, 12);
  const rows = buildBoardRows(items, completions, months);

  // Headline counts only items that repeat (have a renewal period): "done in the last 12 months"
  // is only a fair question for something that is meant to be done regularly.
  const recurring = rows.filter(r => r.item.renewal_months);
  const withRecord = recurring.filter(r => months.some(m => r.monthCounts[m.key])).length;

  const gaps = buildGapSummary(rows, getItemComplianceStatus);
  const MAX_SHOWN = 8;
  const gapList = (list, colour) => (
    <>
      {list.slice(0, MAX_SHOWN).map(i => (
        <button key={i.id} type="button" onClick={() => onOpenHistory(i)}
          style={{ border: `1px solid ${colour}`, color: colour, background: 'transparent', borderRadius: 14, padding: '3px 10px', margin: '3px 6px 3px 0', fontSize: 13, cursor: 'pointer' }}>
          {i.name}
        </button>
      ))}
      {list.length > MAX_SHOWN && <span style={{ fontSize: 13, color: 'var(--text3)' }}>and {list.length - MAX_SHOWN} more in the grid below</span>}
    </>
  );

  // Group by category, keeping the category order the tracker already uses.
  // The printed page always lists every item; the search only narrows what is shown on screen.
  const groupRows = list => Object.keys(categories)
    .map(key => ({ key, cat: categories[key], rows: list.filter(r => r.item.category === key) }))
    .filter(g => g.rows.length > 0);
  const groups = groupRows(rows);
  const searching = query.trim().length > 0;
  const shownGroups = searching ? groupRows(filterRowsByName(rows, query)) : groups;
  const shownCount = shownGroups.reduce((n, g) => n + g.rows.length, 0);

  const cell = { padding: '6px 4px', textAlign: 'center', borderBottom: '1px solid var(--border)', fontSize: 13 };
  // Item name stays visible while the months scroll sideways on a phone.
  const stickyName = { position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1, boxShadow: '1px 0 0 var(--border)' };

  function printBoard() {
    const html = buildBoardPrintHtml({
      maraeName, generatedOn: todayStr, months, gaps,
      recurringCount: recurring.length, withRecord,
      groups: groups.map(g => ({
        label: g.cat.label,
        rows: g.rows.map(r => ({
          name: r.item.name, lastDone: r.lastDone, dueDate: r.item.due_date,
          overdue: getItemComplianceStatus(r.item) === 'overdue', monthCounts: r.monthCounts,
        })),
      })),
    });
    const w = window.open('', '_blank');
    if (!w) { setError('Your browser blocked the print window. Please allow pop-ups for this site.'); return; }
    w.document.open(); w.document.write(html); w.document.close();
    w.focus(); w.print();
  }

  if (loading) return <p style={{ color: 'var(--text3)' }}>Loading…</p>;

  return (
    <div>
      <p style={{ fontSize: 14, color: 'var(--text2)', margin: '0 0 12px' }}>
        When each item was actually done over the last 12 months. {withRecord} of {recurring.length} regular checks have a record in that time.
        A blank row just means nothing has been recorded yet. Tap ✓ Done on an item when it is done, or tap a row to add a past record, see its proof and print an evidence page.
        {withRecord === 0 && recurring.length > 0 && <strong> Nothing is recorded yet, so nothing counts as compliant.</strong>}
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        <input type="search" className="form-input" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="🔍 Search for a check, e.g. generator" aria-label="Search checks by name"
          style={{ flex: '1 1 260px', maxWidth: 420 }} />
        {searching && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setQuery('')}>✕ Clear</button>
            <span style={{ fontSize: 13, color: 'var(--text3)' }}>{shownCount} of {rows.length} shown</span>
          </>
        )}
      </div>
      <div className="panel" style={{ padding: '12px 14px', marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Gaps to look at</div>
          <button type="button" className="btn btn-secondary" onClick={printBoard}>🖨 Print for meeting</button>
        </div>
        {gaps.overdue.length === 0 && gaps.noRecord.length === 0 ? (
          <div style={{ fontSize: 14, color: 'var(--text2)' }}>Nothing is overdue, and every regular check has a record.</div>
        ) : (
          <>
            {gaps.overdue.length > 0 && (
              <div style={{ marginBottom: 6 }}>
                <div style={{ fontSize: 14, color: 'var(--danger)', fontWeight: 600 }}>Overdue ({gaps.overdue.length})</div>
                {gapList(gaps.overdue, 'var(--danger)')}
              </div>
            )}
            {gaps.noRecord.length > 0 && (
              <div>
                <div style={{ fontSize: 14, color: 'var(--text2)', fontWeight: 600 }}>
                  {gaps.noRecord.length} regular check{gaps.noRecord.length === 1 ? ' has' : 's have'} no record yet. They are shown in the grid below.
                  {' '}
                  <button type="button" onClick={() => setShowNoRecord(v => !v)}
                    style={{ background: 'none', border: 'none', color: 'var(--primary, #1a4a3a)', textDecoration: 'underline', cursor: 'pointer', fontSize: 14, padding: 0 }}>
                    {showNoRecord ? 'Hide the list' : 'Show the list'}
                  </button>
                </div>
                {showNoRecord && (
                  <>
                    <div style={{ fontSize: 13, color: 'var(--text3)' }}>It may have been done but not written down. Tap one to add a past record, or mark it done.</div>
                    {gapList(gaps.noRecord, 'var(--text2)')}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {error && <div style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 10 }}>{error}</div>}
      {searching && shownCount === 0 && (
        <div className="panel" style={{ padding: '14px 16px', marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>No check called “{query.trim()}” yet.</div>
          <div style={{ fontSize: 14, color: 'var(--text2)', marginBottom: 10 }}>
            Try a shorter word, or add it as a new check so it can be tracked.
          </div>
          {onAddItem && (
            <button type="button" className="btn-primary" onClick={() => onAddItem(query.trim())}>
              + Add “{query.trim()}” as a new check
            </button>
          )}
        </div>
      )}
      {!(searching && shownCount === 0) && (
      <div className="panel" style={{ padding: 0, overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 900 }}>
          <thead>
            <tr style={{ background: 'var(--surface2)' }}>
              <th style={{ ...cell, ...stickyName, background: 'var(--surface2)', textAlign: 'left', padding: '8px 12px', minWidth: 240 }}>Item</th>
              <th style={{ ...cell, minWidth: 96 }}>Last done</th>
              <th style={{ ...cell, minWidth: 96 }}>Next due</th>
              {months.map(m => (
                <th key={m.key} style={{ ...cell, minWidth: 40 }} title={`${m.label} ${m.year}`}>{m.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownGroups.map(g => (
              <React.Fragment key={g.key}>
                <tr>
                  <td colSpan={3 + months.length} style={{ padding: '8px 12px', fontWeight: 700, fontSize: 14, background: g.cat.bg, color: g.cat.color }}>
                    {g.cat.icon} {g.cat.label}
                  </td>
                </tr>
                {g.rows.map(r => (
                  <tr key={r.item.id} onClick={() => onOpenHistory(r.item)} style={{ cursor: 'pointer' }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface2)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                    <td style={{ ...cell, ...stickyName, textAlign: 'left', padding: '8px 12px' }}>{r.item.name}</td>
                    <td style={{ ...cell, color: r.lastDone ? 'var(--text2)' : 'var(--text3)', whiteSpace: 'nowrap' }}
                        title={r.lastDone ? '' : 'Nothing recorded yet'}>
                      {r.lastDone ? formatDay(r.lastDone) : '—'}
                    </td>
                    {(() => {
                      const status = getItemComplianceStatus(r.item);
                      const colour = status === 'overdue' ? 'var(--danger)' : 'var(--text2)';
                      return (
                        <td style={{ ...cell, color: r.item.due_date ? colour : 'var(--text3)', fontWeight: status === 'overdue' ? 700 : 400, whiteSpace: 'nowrap' }}
                            title={status === 'overdue' ? 'Overdue' : ''}>
                          {r.item.due_date ? formatDay(r.item.due_date) : '—'}
                        </td>
                      );
                    })()}
                    {months.map(m => {
                      const n = r.monthCounts[m.key] || 0;
                      return (
                        <td key={m.key} style={{ ...cell, background: n ? '#e8f4ef' : 'transparent', color: '#1a4a3a', fontWeight: 700 }}
                            title={n ? `${n} record${n > 1 ? 's' : ''} in ${m.label} ${m.year}` : `Nothing recorded in ${m.label} ${m.year}`}>
                          {n ? (n > 1 ? `✓${n}` : '✓') : ''}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
