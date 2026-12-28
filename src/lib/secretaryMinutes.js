// Rough hui notes -> draft minutes, in the Secretary. The AI (draft-minutes) only drafts.
// What gets saved is decided by the trustee's ticks, through the same tables the Minutes screen uses.

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

export function sameText(a, b) { return norm(a) !== '' && norm(a) === norm(b); }

// Rows for review. Anything already on that hui starts unticked, so it is never added twice.
export function draftToRows(draft, haveResolutions = [], haveActions = []) {
  const resolutions = (draft?.resolutions || [])
    .filter((r) => r && String(r.description || '').trim())
    .map((r, i) => {
      const there = haveResolutions.some((h) => sameText(h.description, r.description));
      return { id: `r${i}`, description: String(r.description).trim(), there, tick: !there };
    });
  const actions = (draft?.actions || [])
    .filter((a) => a && String(a.description || '').trim())
    .map((a, i) => {
      const there = haveActions.some((h) => sameText(h.description, a.description));
      const due = /^\d{4}-\d{2}-\d{2}$/.test(String(a.due_date || '')) ? a.due_date : null;
      return {
        id: `a${i}`, description: String(a.description).trim(),
        assigned_to: a.assigned_to ? String(a.assigned_to).trim() : '', due_date: due, there, tick: !there,
      };
    });
  return { resolutions, actions };
}

export function resolutionPayload(meetingId, row) {
  return { meeting_id: meetingId, resolution_number: null, description: row.description, date_passed: null, status: 'Open', notes: null, linked_document_id: null };
}

export function actionPayload(meetingId, row) {
  return { meeting_id: meetingId, description: row.description, assigned_to: row.assigned_to || null, due_date: row.due_date || null, status: 'Open', resolution_id: null };
}

export function newMeetingPayload({ title, date }) {
  return { title: (title || '').trim() || 'Trustee Meeting', meeting_type: 'Trustee Meeting', meeting_date: date };
}

const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

// The date of the hui, only if the minutes say it ("Date: Sunday 18 October 2026"). Never worked out.
export function findHuiDate(text) {
  const m = String(text || '').match(/\bdate\s*:\s*(?:[A-Za-z]+,?\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[2].toLowerCase());
  if (mi < 0) return null;
  const d = Number(m[1]);
  if (d < 1 || d > 31) return null;
  return `${m[3]}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// The line that names the next meeting, for the Calendar job. Only what is written; nothing else is sent to be read.
export function nextMeetingSnippet(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    if (/^(\d+\.\s*)?next meeting\s*:?\s*$/i.test(lines[i]) && lines[i + 1] && /\d{4}/.test(lines[i + 1])) return lines[i + 1];
  }
  for (const l of lines) {
    const m = l.match(/next meeting\s*:?\s+(.*\d{4}.*)$/i);
    if (m) return m[1].trim();
  }
  return null;
}

// Does this look like the minutes of a hui (not just a list)?
export function looksLikeMinutes(text) {
  const t = String(text || '');
  return /minutes/i.test(t) && /(resolution|apologies|present\s*:|quorum)/i.test(t);
}
