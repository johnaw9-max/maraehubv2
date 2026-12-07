// Grant Application checklist and funding links. Switch: REACT_APP_GRANT_CHECKLIST=on.
// One checklist for every grant. It lists what funders usually ask for so trustees can see what is ready
// and what is missing. It does not decide eligibility and holds no funder rules. The three help lines quote
// only what Community Matters (DIA), Lottery Funding for Community Facilities, says; that page was read in
// full on 7 Dec 2026 and is recorded in the Marae Governance and Compliance Framework, Appendix C.2, key FUNDLCF.
import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

export const GRANT_CHECKLIST = process.env.REACT_APP_GRANT_CHECKLIST === 'on';

const LOTTERY_SOURCE = 'Source: Community Matters (Department of Internal Affairs), Lottery Funding for Community Facilities, page read 7 December 2026. Rules change, so check the funder’s own page before you apply.';

export const CHECKLIST_ROWS = [
  { id: 'entity', label: 'Legal entity and governing document (trust deed, constitution, charter or Māori Reservation)' },
  { id: 'trustees', label: 'Current trustees, and trustee support or a resolution for the project' },
  { id: 'finance', label: 'Financial records' },
  { id: 'bank', label: 'Bank account verification' },
  { id: 'land', label: 'Land status: marae reservation, or permission to use the land' },
  { id: 'plan', label: 'Project brief or plan, timeline and budget',
    help: 'The Lottery fund asks for a project brief, a timeline and a budget that clearly shows how the money will be used. For a planning application it says the brief should describe the scope and outcomes, assess the need, assess technical and financial feasibility, and give evidence the project is viable and likely to be delivered.' },
  { id: 'quotes', label: 'Quotes',
    help: 'The Lottery fund asks for two quotes for each major cost item (a quantity surveyor’s report or two quotes for each major item over $250,000). Quotes must be no more than 4 months old when you apply, clearly describe what is provided, match the project scope, and be obtained through a fair process. Declare any conflict of interest.' },
  { id: 'insurance', label: 'Insurance cover' },
  { id: 'consents', label: 'Building or resource consents, where required' },
  { id: 'maintenance', label: 'Maintenance plan (your Maintenance Schedule)' },
  { id: 'compliance', label: 'Compliance evidence for the buildings (your Compliance tab)' },
  { id: 'need', label: 'Evidence of need and use: condition report, who uses it, what for, how often',
    help: 'The Lottery fund asks applicants to show who will use the facility, the types of activities it will support and how often it is expected to be used.' },
  { id: 'partner', label: 'Partnership funding evidence, if asking for $100,000 or more',
    help: 'The Lottery fund asks for a minimum contribution to the total project cost of 10% for requests of $100,000 to $250,000 and 20% over $250,000. It must be confirmed, available and allocated to the project.' },
];

const linkStyle = { color: 'var(--brand)' };

export function FundingLinks() {
  return (
    <div className="panel" style={{ marginBottom: 20, fontSize: 12 }}>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Find funding</div>
      <div style={{ color: 'var(--text2)', marginBottom: 8 }}>
        Funding changes often, so these are the official places to look. Dates and rules on those pages are theirs, not ours.
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
        <li>
          <a href="https://www.tupu.nz/en/kokiri/search-for-funding-opportunities/" target="_blank" rel="noopener noreferrer" style={linkStyle}>Tupu.nz fund finder (Te Puni Kōkiri)</a>
          {' '}— search funds by region and type.
        </li>
        <li>
          <a href="https://www.communitymatters.govt.nz/important-dia-funding-dates" target="_blank" rel="noopener noreferrer" style={linkStyle}>Community Matters funding dates (Department of Internal Affairs)</a>
          {' '}— opening and closing dates for Lottery, Crown and trust funds.
        </li>
        <li>givUS (Generosity New Zealand) — a funding database available through many public libraries; ask your library.</li>
        <li>Your council and your iwi — many marae funds are local, so check their websites too.</li>
      </ul>
    </div>
  );
}

export function GrantChecklist({ grant, onSaved }) {
  const [ticks, setTicks] = useState(grant.checklist || {});
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const done = CHECKLIST_ROWS.filter(r => ticks[r.id]).length;

  async function toggle(id) {
    const before = ticks;
    const next = { ...ticks, [id]: !ticks[id] };
    setTicks(next);
    setError('');
    const { error: err } = await supabase.from('grants').update({ checklist: next }).eq('id', grant.id);
    if (err) { setTicks(before); setError('Could not save that tick. Please try again.'); return; }
    if (onSaved) onSaved(grant.id, next);
  }

  return (
    <div style={{ marginBottom: 12 }} data-testid="grant-checklist">
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2 }}>
        Application checklist — {done} of {CHECKLIST_ROWS.length} ready
      </div>
      <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 8 }}>
        Funders usually ask for these. Always check the funder’s own page — what they ask for changes.
      </div>
      {CHECKLIST_ROWS.map(r => (
        <div key={r.id} style={{ marginBottom: 4 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={!!ticks[r.id]} onChange={() => toggle(r.id)} style={{ marginTop: 2 }} />
            <span>{r.label}</span>
          </label>
          {r.help && (
            <div style={{ marginLeft: 22 }}>
              <button
                type="button"
                onClick={() => setOpen(open === r.id ? null : r.id)}
                style={{ fontSize: 11, color: 'var(--brand)', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
              >
                {open === r.id ? 'Hide what the funder says' : 'What the funder says'}
              </button>
              {open === r.id && (
                <div style={{ fontSize: 11, color: 'var(--text2)', background: 'var(--surface2)', borderRadius: 6, padding: '6px 8px', marginTop: 4 }}>
                  {r.help}
                  <div style={{ color: 'var(--text3)', marginTop: 4 }}>{LOTTERY_SOURCE}</div>
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      {error && <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 6 }}>{error}</div>}
    </div>
  );
}

export default GrantChecklist;
