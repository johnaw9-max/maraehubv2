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
