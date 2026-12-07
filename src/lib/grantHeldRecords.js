// Read-only hints for the grant Application checklist: what the marae already holds in MaraeHub.
// Facts only (counts and statuses). It never ticks a row: a trustee still checks the document is current and ticks it.
import { getComplianceStatus, isNotApplicable } from './complianceStatus';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function docsIn(documents, category) {
  return (documents || []).filter(d => !d.deleted_at && d.category === category);
}
function docsTitled(documents, word) {
  return (documents || []).filter(d => !d.deleted_at && String(d.title || '').toLowerCase().includes(word));
}

// Returns { rowId: 'text' }. Any source that could not be read (null) gives no hint for the rows that depend on it.
export function heldHints({ documents, compliance, assets }, complianceLabel = 'Compliance') {
  const out = {};
  if (documents) {
    const g = docsIn(documents, 'Governance').length;
    const f = docsIn(documents, 'Finance').length;
    const l = docsIn(documents, 'Legal').length;
    const fmtDocs = (n, cat) => n ? `${plural(n, cat + ' document', cat + ' documents')}. Check they are current.` : `Not added to MaraeHub yet. If you have it on paper or elsewhere, you can still tick this row, or add it in Documents.`;
    out.entity = fmtDocs(g, 'Governance');
    out.trustees = fmtDocs(g, 'Governance');
    out.finance = fmtDocs(f, 'Finance');
    out.bank = fmtDocs(f, 'Finance');
    out.land = fmtDocs(l, 'Legal');
    out.consents = fmtDocs(l, 'Legal');
  }
  if (compliance) {
    const items = compliance.filter(c => !isNotApplicable(c));
    const ins = items.filter(c => c.category === 'insurance');
    const insDocs = documents ? docsTitled(documents, 'insur').length : null;
    if (ins.length || insDocs) {
      const s = getComplianceStatus(ins);
      const parts = [];
      if (ins.length) parts.push(`${plural(ins.length, 'insurance item', 'insurance items')} in ${complianceLabel}${s.overdue.length ? ` (${s.overdue.length} overdue)` : ''}`);
      if (insDocs) parts.push(`${plural(insDocs, 'document', 'documents')} with “insur” in the title`);
      out.insurance = parts.join('; ') + '. Check cover is current.';
    } else {
      out.insurance = `Not added to MaraeHub yet. If you have it elsewhere, you can still tick this row, or add it in ${complianceLabel} or Documents.`;
    }
    const b = items.filter(c => c.category === 'building');
    const bs = getComplianceStatus(b);
    out.compliance = b.length
      ? `${plural(b.length, 'building item', 'building items')} in ${complianceLabel}: ${bs.overdue.length} overdue, ${bs.neverAssessed.length} not yet assessed.`
      : `Not added to MaraeHub yet. You can add building items in ${complianceLabel}.`;
  }
  if (assets) {
    const n = assets.filter(a => a.next_service).length;
    out.maintenance = n
      ? `${plural(n, 'asset', 'assets')} with a next service date.`
      : 'No service dates added to MaraeHub yet. If you keep a maintenance plan elsewhere, you can still tick this row, or add dates in Assets.';
  }
  return out;
}
