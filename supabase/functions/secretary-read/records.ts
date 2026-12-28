// Pure helpers for the Secretary's "list of records" jobs (blocked dates, contacts, contractors,
// grants, tasks). No network, no database. The AI only SUGGESTS. A value survives only if the words
// it came from really appear in the pasted text. Anything else is dropped, never guessed.
import { norm, dateMatchesQuote, dateWithoutYear } from './clean.ts';

export type FieldKind = 'text' | 'phone' | 'email' | 'number' | 'date' | 'enum';
export type FieldSpec = { kind: FieldKind; max?: number; values?: string[]; words?: Record<string, string[]> };
export type JobSpec = { fields: Record<string, FieldSpec>; required: string[] };

export const MAX_RECORDS = 60;

export const RECORD_JOBS: Record<string, JobSpec> = {
  blocked_dates: {
    fields: { from_date: { kind: 'date' }, to_date: { kind: 'date' }, reason: { kind: 'text', max: 200 } },
    required: ['from_date'],
  },
  contacts: {
    fields: { full_name: { kind: 'text', max: 120 }, phone: { kind: 'phone' }, email: { kind: 'email' }, notes: { kind: 'text', max: 300 } },
    required: ['full_name'],
  },
  contractors: {
    fields: {
      name: { kind: 'text', max: 120 },
      trade: {
        kind: 'enum',
        values: ['Plumber', 'Electrician', 'Builder', 'Roofer', 'Painter', 'Landscaper', 'Cleaning', 'IT', 'Legal', 'Accounting'],
        words: {
          Plumber: ['plumb'], Electrician: ['electric'], Builder: ['builder', 'building'], Roofer: ['roof'], Painter: ['paint'],
          Landscaper: ['landscap', 'lawn', 'garden'], Cleaning: ['clean'], IT: ['computer', 'website', 'it support'],
          Legal: ['lawyer', 'legal', 'solicitor'], Accounting: ['account'],
        },
      },
      company: { kind: 'text', max: 120 },
      phone: { kind: 'phone' },
      email: { kind: 'email' },
      address: { kind: 'text', max: 200 },
      notes: { kind: 'text', max: 300 },
    },
    required: ['name'],
  },
  grants: {
    fields: {
      name: { kind: 'text', max: 160 },
      funder: { kind: 'text', max: 160 },
      amount: { kind: 'number' },
      deadline: { kind: 'date' },
      notes: { kind: 'text', max: 400 },
    },
    required: ['name'],
  },
  assets: {
    fields: {
      name: { kind: 'text', max: 160 },
      category: {
        kind: 'enum',
        values: ['Building', 'Equipment', 'Vehicle', 'Technology', 'Grounds', 'Inventory'],
        words: {
          Building: ['building'], Equipment: ['equipment'], Vehicle: ['vehicle', 'van ', 'bus ', 'truck', 'ute '],
          Technology: ['computer', 'laptop', 'projector', 'wifi', 'technology'], Grounds: ['grounds', 'garden', 'lawn'], Inventory: ['inventory', 'stock'],
        },
      },
      location: { kind: 'text', max: 160 },
      notes: { kind: 'text', max: 300 },
    },
    required: ['name'],
  },
  interest_register: {
    fields: {
      trustee_name: { kind: 'text', max: 120 },
      nature_of_interest: { kind: 'text', max: 300 },
      related_matter: { kind: 'text', max: 300 },
      date_declared: { kind: 'date' },
    },
    required: ['trustee_name'],
  },
  goals: {
    fields: {
      name: { kind: 'text', max: 160 },
      description: { kind: 'text', max: 400 },
      responsible_name: { kind: 'text', max: 120 },
      target_date: { kind: 'date' },
    },
    required: ['name'],
  },
  risks: {
    fields: {
      risk_description: { kind: 'text', max: 400 },
      category: {
        kind: 'enum',
        values: ['Health & Safety', 'Financial', 'Governance', 'Environmental', 'Reputational'],
        words: { 'Health & Safety': ['health', 'safety'], Financial: ['financ', 'money'], Governance: ['governance'], Environmental: ['environment'], Reputational: ['reputation'] },
      },
      controls: { kind: 'text', max: 400 },
      owner: { kind: 'text', max: 120 },
      review_date: { kind: 'date' },
    },
    required: ['risk_description'],
  },
  tasks: {
    fields: {
      title: { kind: 'text', max: 160 },
      description: { kind: 'text', max: 400 },
      assigned_to: { kind: 'text', max: 120 },
      due_date: { kind: 'date' },
      priority: { kind: 'enum', values: ['High', 'Medium', 'Low'], words: { High: ['high', 'urgent'], Medium: ['medium'], Low: ['low'] } },
    },
    required: ['title'],
  },
};

export type RecordItem = { fields: Record<string, string | number>; notes: string[]; quote: string };
export type RecordsResult = { job: string; items: RecordItem[]; skipped: number };

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const digits = (s: string) => s.replace(/\D/g, '');

// A date field: needs its own quote (<field>_quote) that is in the text and states the date.
export function resolveDate(raw: Record<string, unknown>, field: string, text: string, today: Date) {
  const iso = typeof raw[field] === 'string' ? (raw[field] as string) : '';
  const quote = str(raw[`${field}_quote`], 80);
  if (!iso || !quote || !text.includes(norm(quote))) return null;
  if (dateMatchesQuote(iso, quote)) return { date: iso, note: null as string | null };
  const guess = dateWithoutYear(iso, quote, today);
  if (guess) return { date: guess.date, note: `The year was not written, so it was taken as ${guess.year}.` };
  return null;
}

// Keeps only what the pasted text really says. Anything else is counted as skipped, never guessed.
export function cleanRecords(job: string, raw: unknown, pastedText: string, today: Date = new Date()): RecordsResult {
  const none: RecordsResult = { job: 'unknown', items: [], skipped: 0 };
  const spec = RECORD_JOBS[job];
  if (!spec || !raw || typeof raw !== 'object') return none;
  const r = raw as Record<string, unknown>;
  if (r.job !== job || !Array.isArray(r.items)) return none;
  const text = norm(pastedText);
  const textDigits = digits(pastedText);
  const items: RecordItem[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const it of r.items) {
    if (!it || typeof it !== 'object') { skipped++; continue; }
    const o = it as Record<string, unknown>;
    const quote = str(o.quote, 200);
    if (!quote || !text.includes(norm(quote))) { skipped++; continue; }

    // Word-triggered values (a trade, a priority, an amount) must come from this item's own words.
    const own = norm(quote);
    const ownNoMoneyMarks = own.replace(/[,$\s]/g, '');
    const fields: Record<string, string | number> = {};
    const notes: string[] = [];
    for (const [name, f] of Object.entries(spec.fields)) {
      if (f.kind === 'date') {
        const d = resolveDate(o, name, text, today);
        if (d) { fields[name] = d.date; if (d.note) notes.push(d.note); }
        else if (typeof o[name] === 'string' && o[name]) notes.push('A date could not be matched to the words you pasted, so it was left empty.');
        continue;
      }
      const v = o[name];
      if (v === null || v === undefined || v === '') continue;
      if (f.kind === 'text') {
        const s = str(v, f.max ?? 200);
        if (s && text.includes(norm(s))) fields[name] = s;
      } else if (f.kind === 'email') {
        const s = str(v, 160);
        if (s && text.includes(norm(s)) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fields[name] = s;
      } else if (f.kind === 'phone') {
        const s = str(v, 40);
        const d = s ? digits(s) : '';
        if (s && d.length >= 7 && textDigits.includes(d)) fields[name] = s;
      } else if (f.kind === 'number') {
        const n = typeof v === 'number' ? v : Number(String(v).replace(/[,$\s]/g, ''));
        if (Number.isFinite(n) && n > 0 && n < 1e9 && ownNoMoneyMarks.includes(String(n))) fields[name] = n;
      } else if (f.kind === 'enum') {
        const s = typeof v === 'string' ? v : '';
        const words = f.words?.[s] ?? [s.toLowerCase()];
        if ((f.values ?? []).includes(s) && words.some((w) => own.includes(w))) fields[name] = s;
      }
    }

    if (spec.required.some((k) => fields[k] === undefined)) { skipped++; continue; }

    if (job === 'blocked_dates') {
      if (fields.to_date === undefined) fields.to_date = fields.from_date;
      else if ((fields.to_date as string) < (fields.from_date as string)) {
        fields.to_date = fields.from_date;
        notes.push('The end date was before the start date, so only the start date is used.');
      }
    }

    const key = JSON.stringify([fields[spec.required[0]], fields.from_date ?? fields.deadline ?? fields.due_date ?? '', fields.to_date ?? '']);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ fields, notes, quote });
    if (items.length >= MAX_RECORDS) break;
  }
  return { job, items, skipped };
}
