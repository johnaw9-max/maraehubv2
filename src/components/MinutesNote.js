import React from 'react';
import { usePersistedOpen } from '../lib/usePersistedOpen';

// A short note at the top of Minutes: what the screen is for. Can be shrunk down;
// the choice is remembered on this device.
export default function MinutesNote({ dropInOn }) {
  const [open, toggle] = usePersistedOpen('minutes_note', true);
  return (
    <div data-testid="minutes-note" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 16px', marginBottom: 14 }}>
      <button type="button" data-testid="minutes-note-toggle" aria-expanded={open} onClick={toggle}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0, font: 'inherit', color: 'inherit' }}>
        <strong style={{ fontSize: 14 }}>ℹ️ What is Minutes?</strong>
        <span aria-hidden="true" style={{ fontSize: 14 }}>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div style={{ fontSize: 14, lineHeight: 1.55, marginTop: 8 }}>
          Minutes is where you keep a record of each meeting: the date, who was there, what was decided and who has which job.
          {' '}Decisions go in the Decision Register and jobs go in Actions, so nothing gets lost after the meeting.
          {dropInOn && ' Have the minutes as a file? Press “Drop in minutes” and MaraeHub reads the top of them to fill in the title, date and who was there. You check it first, and nothing is saved until you press Add Meeting.'}
        </div>
      )}
    </div>
  );
}
