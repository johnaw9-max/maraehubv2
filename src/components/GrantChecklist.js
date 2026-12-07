// Grant Application checklist and funding links. Switch: REACT_APP_GRANT_CHECKLIST=on.
// One checklist for every grant. It lists what funders usually ask for so trustees can see what is ready
// and what is missing. It does not decide eligibility and holds no funder rules. The help lines quote
// only what Community Matters (DIA), Lottery Funding for Community Facilities, says; that page was read in
// full on 7 Dec 2026 and is recorded in the Marae Governance and Compliance Framework, Appendix C.2, key FUNDLCF.
import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { SOURCES, CLAIMS, basisText } from './grantClaims';
import { heldHints } from '../lib/grantHeldRecords';

export const GRANT_CHECKLIST = process.env.REACT_APP_GRANT_CHECKLIST === 'on';

const LOTTERY_URL = SOURCES.FUNDLCF.url;
// The date the Lottery page was read. Change it only after re-reading the page in full (and updating Framework key FUNDLCF).
export const HELP_READ_ON = SOURCES.FUNDLCF.readOn;
export const HELP_STALE_AFTER_DAYS = 90;
// Name of the recurring-items screen in this app (Compliance, or e.g. Maintenance Schedule).
const COMPLIANCE_LABEL = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';
const QUOTE_MAX_MONTHS = 4;
const DEADLINE_WARN_DAYS = 30;
const CLOSED_STATUSES = ['submitted', 'approved', 'declined', 'reporting'];

export const CHECKLIST_ROWS = [
  { id: 'entity', label: 'Legal entity and governing document (trust deed, constitution, charter or Māori Reservation)' },
  { id: 'trustees', label: 'Current trustees, and trustee support or a resolution for the project' },
  { id: 'finance', label: 'Financial records' },
  { id: 'bank', label: 'Bank account verification' },
  { id: 'land', label: 'Land status: marae reservation, or permission to use the land' },
  { id: 'plan', label: 'Project brief or plan, timeline and budget',
    help: 'The Lottery fund asks for a project brief, a timeline and a budget that clearly shows how the money will be used. For a planning application it says the brief should describe the scope and outcomes, assess the need, assess technical and financial feasibility, and give evidence the project is viable and likely to be delivered.' },
  { id: 'quotes', label: 'Quotes', quoteDate: true,
    help: 'The Lottery fund asks for two quotes for each major cost item (a quantity surveyor’s report or two quotes for each major item over $250,000). Quotes must be no more than 4 months old when you apply, clearly describe what is provided, match the project scope, and be obtained through a fair process. Declare any conflict of interest.' },
  { id: 'insurance', label: 'Insurance cover' },
  { id: 'consents', label: 'Building or resource consents, where required' },
  { id: 'maintenance', label: 'Maintenance plan (service dates on your assets)' },
  { id: 'compliance', label: `Compliance evidence for the buildings (your ${COMPLIANCE_LABEL} screen)` },
  { id: 'need', label: 'Evidence of need and use: condition report, who uses it, what for, how often',
    help: 'The Lottery fund asks applicants to show who will use the facility, the types of activities it will support and how often it is expected to be used.' },
  { id: 'partner', label: 'Partnership funding evidence, if asking for $100,000 or more',
    help: 'The Lottery fund asks for a minimum contribution to the total project cost of 10% for requests of $100,000 to $250,000 and 20% over $250,000. It must be confirmed, available and allocated to the project.' },
];

const linkStyle = { color: 'var(--brand)' };
const warnStyle = { fontSize: 11, color: 'var(--warning)', background: 'var(--surface2)', borderRadius: 6, padding: '6px 8px', marginTop: 4 };

// Local-date helpers (never toISOString, which is UTC and a day early in the NZ morning).
function localIso(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function parseLocal(iso) { return new Date(iso + 'T00:00:00'); }
function fmtDate(iso) { return parseLocal(iso).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }); }

// A tick is stored as { on, at, note, quoteDate }. Earlier ticks were just true.
export function readTick(ticks, id) {
  const v = ticks && ticks[id];
  if (v === true) return { on: true, at: '', note: '', quoteDate: '' };
  if (v && typeof v === 'object') return { on: !!v.on, at: v.at || '', note: v.note || '', quoteDate: v.quoteDate || '' };
  return { on: false, at: '', note: '', quoteDate: '' };
}

export function helpAgeDays(today) {
  return Math.floor((parseLocal(today) - parseLocal(HELP_READ_ON)) / 86400000);
}

// Is a quote dated quoteDate more than 4 months old on the reference date?
export function quoteTooOld(quoteDate, refIso) {
  if (!quoteDate) return false;
  const limit = parseLocal(quoteDate);
  limit.setMonth(limit.getMonth() + QUOTE_MAX_MONTHS);
  return limit < parseLocal(refIso);
}

export function deadlineDays(deadline, today) {
  if (!deadline) return null;
  return Math.ceil((parseLocal(String(deadline).slice(0, 10)) - parseLocal(today)) / 86400000);
}

export function FundingLinks() {
  return (
    <div className="panel" style={{ marginBottom: 20, fontSize: 12 }}>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Find funding</div>
      <div style={{ color: 'var(--text2)', marginBottom: 8 }}>
        Funding changes often, so these are the official places to look. Dates and rules on those pages are theirs, not ours.
      </div>
      <div style={{ marginBottom: 8 }} data-testid="marae-pathway">
        <strong>Marae building projects now apply through <a href={SOURCES.FUNDLCF.url} target="_blank" rel="noopener noreferrer" style={linkStyle}>Lottery Funding for Community Facilities</a>.</strong>
        {' '}There is no separate marae pathway, and Oranga Marae and Mātauranga Māori Marae Ora are closed. Some lists may still show those funds as open, so check each fund’s own page.
        <div style={{ color: 'var(--text3)', marginTop: 2 }}>
          Source: Department of Internal Affairs (Community Matters), reply by email to MaraeHub, {fmtDate(SOURCES[CLAIMS.marae].readOn)}.
        </div>
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
        <li>
          <a href={SOURCES[CLAIMS.tupuLink].url} target="_blank" rel="noopener noreferrer" style={linkStyle}>Tupu.nz fund finder (Te Puni Kōkiri)</a>
          {' '}— search funds by region and type.
        </li>
        <li>
          <a href={SOURCES[CLAIMS.datesLink].url} target="_blank" rel="noopener noreferrer" style={linkStyle}>Community Matters funding dates (Department of Internal Affairs)</a>
          {' '}— opening and closing dates for Lottery, Crown and trust funds.
        </li>
        <li>
          <a href={SOURCES[CLAIMS.givus].url} target="_blank" rel="noopener noreferrer" style={linkStyle}>givUS (Generosity New Zealand)</a>
          {' '}— a funding database for community groups. It is a subscription service; some public libraries give members free access, so ask your library.
        </li>
        <li>Your council and your iwi — many marae funds are local, so check their websites too.</li>
      </ul>
    </div>
  );
}

export function GrantChecklist({ grant, onSaved, today, held }) {
  const todayIso = today || localIso(new Date());
  const [ticks, setTicks] = useState(grant.checklist || {});
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState('idle');
  const [open, setOpen] = useState(null);
  const [hints, setHints] = useState(held || {});
  // Read what the marae already holds. Facts only; failure to read just means no hint.
  useEffect(() => {
    if (held) return undefined;
    let live = true;
    const pick = async (table, cols) => { try { const r = await supabase.from(table).select(cols); return r.error ? null : (r.data || null); } catch (e) { return null; } };
    Promise.all([pick('documents', 'title, category, deleted_at'), pick('compliance_items', '*'), pick('assets', 'next_service')])
      .then(([documents, compliance, assets]) => { if (live) setHints(heldHints({ documents, compliance, assets }, COMPLIANCE_LABEL)); });
    return () => { live = false; };
  }, [held]);
  const done = CHECKLIST_ROWS.filter(r => readTick(ticks, r.id).on).length;
  const total = CHECKLIST_ROWS.length;
  const allDone = done === total;
  const days = deadlineDays(grant.deadline, todayIso);
  const showDeadlineWarn = !allDone && days !== null && days >= 0 && days <= DEADLINE_WARN_DAYS && !CLOSED_STATUSES.includes(grant.status);
  const helpStale = helpAgeDays(todayIso) > HELP_STALE_AFTER_DAYS;
  const quoteRef = grant.deadline && days !== null && days >= 0 ? String(grant.deadline).slice(0, 10) : todayIso;

  async function save(id, patch) {
    const before = ticks;
    const next = { ...ticks, [id]: { ...readTick(ticks, id), ...patch } };
    setTicks(next);
    setError('');
    setSaveState('saving');
    const { error: err } = await supabase.from('grants').update({ checklist: next }).eq('id', grant.id);
    if (err) { setTicks(before); setSaveState('idle'); setError('Could not save that change. Please try again.'); return; }
    setSaveState('saved');
    if (onSaved) onSaved(grant.id, next);
  }

  function toggle(id) {
    const cur = readTick(ticks, id);
    save(id, { on: !cur.on, at: !cur.on ? todayIso : '' });
  }

  return (
    <div style={{ marginBottom: 12 }} data-testid="grant-checklist">
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2 }}>
        Application checklist — {done} of {total} ready
        <span role="status" style={{ fontWeight: 400, fontSize: 11, marginLeft: 8, color: 'var(--text3)' }}>
          {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved ✓' : ''}
        </span>
      </div>
      {saveState === 'idle' && !error && (
        <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 4 }}>Each tick saves by itself. You will see “Saved” when it has.</div>
      )}
      <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 8 }}>
        Funders usually ask for these. Always check the funder’s own page — what they ask for changes. Ticking every row does not mean you are eligible or will be funded.
      </div>
      {showDeadlineWarn && (
        <div style={{ ...warnStyle, marginBottom: 8 }}>
          {days === 0 ? 'The deadline is today' : `The deadline is in ${days} day${days === 1 ? '' : 's'}`} and {total - done} {total - done === 1 ? 'row is' : 'rows are'} not ticked yet.
        </div>
      )}
      {allDone && (
        <div style={{ fontSize: 11, color: 'var(--text2)', background: 'var(--surface2)', borderRadius: 6, padding: '6px 8px', marginBottom: 8 }}>
          Every row is ticked. That means you have what funders usually ask for. It does not mean you are eligible or will be funded, so now check the funder’s own page.
        </div>
      )}
      {CHECKLIST_ROWS.map(r => {
        const t = readTick(ticks, r.id);
        const tooOld = r.quoteDate && quoteTooOld(t.quoteDate, quoteRef);
        return (
          <div key={r.id} style={{ marginBottom: 6 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={t.on} onChange={() => toggle(r.id)} style={{ marginTop: 2 }} />
              <span>{r.label}{t.on && t.at ? <span style={{ color: 'var(--text3)' }}> — ticked {fmtDate(t.at)}</span> : null}</span>
            </label>
            <div style={{ marginLeft: 22 }}>
              {t.on && (
                <input
                  className="form-input"
                  style={{ fontSize: 11, marginTop: 4, maxWidth: 360 }}
                  defaultValue={t.note}
                  maxLength={200}
                  placeholder="Where is it kept? (never type account numbers or passwords)"
                  aria-label={`Where is this kept: ${r.label}`}
                  onBlur={e => { if (e.target.value !== t.note) save(r.id, { note: e.target.value }); }}
                />
              )}
              {r.quoteDate && (
                <div style={{ marginTop: 4, fontSize: 11 }}>
                  <label style={{ color: 'var(--text3)' }}>
                    Date of your oldest quote{' '}
                    <input
                      type="date"
                      className="form-input"
                      style={{ fontSize: 11, maxWidth: 150, display: 'inline-block' }}
                      value={t.quoteDate}
                      onChange={e => save(r.id, { quoteDate: e.target.value })}
                    />
                  </label>
                  {t.quoteDate && (
                    <div style={tooOld ? warnStyle : { color: 'var(--text3)', marginTop: 4 }}>
                      {tooOld
                        ? `This quote will be more than ${QUOTE_MAX_MONTHS} months old on ${fmtDate(quoteRef)}. The Lottery fund asks for quotes no more than ${QUOTE_MAX_MONTHS} months old when you apply, so get a new one.`
                        : `This quote is within ${QUOTE_MAX_MONTHS} months on ${fmtDate(quoteRef)}.`}
                      {' '}<a href={SOURCES[CLAIMS.quoteAge].url} target="_blank" rel="noopener noreferrer" style={linkStyle}>Source</a> (page read {fmtDate(SOURCES[CLAIMS.quoteAge].readOn)}).
                    </div>
                  )}
                </div>
              )}
              {hints[r.id] && <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>In MaraeHub: {hints[r.id]}</div>}
              <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 2 }}>{basisText(r.id)}</div>
              {r.help && (
                <div style={{ marginTop: 2 }}>
                  <button
                    type="button"
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                    style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                  >
                    {open === r.id ? 'Hide what the Lottery fund says' : 'What the Lottery fund says'}
                  </button>
                  {open === r.id && (
                    <div style={{ fontSize: 11, color: 'var(--text2)', background: 'var(--surface2)', borderRadius: 6, padding: '6px 8px', marginTop: 4 }}>
                      {r.help}
                      <div style={{ color: 'var(--text3)', marginTop: 4 }}>
                        Source: <a href={LOTTERY_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>Community Matters (Department of Internal Affairs), Lottery Funding for Community Facilities</a>, page read {fmtDate(HELP_READ_ON)}.
                        {' '}Other funders ask for different things, so check the page of the fund you are applying to.
                      </div>
                      {helpStale && (
                        <div style={warnStyle}>
                          This was read more than {HELP_STALE_AFTER_DAYS} days ago, so it may have changed. Check the page before you rely on it.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
      {error && <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 6 }}>{error}</div>}
    </div>
  );
}

export default GrantChecklist;
