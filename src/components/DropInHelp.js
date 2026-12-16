import React from 'react';

// "?" next to the Drop in minutes button, and the short explanation it shows or hides.
export function DropInHelpButton({ open, onToggle }) {
  return (
    <button type="button" data-testid="dropin-help-toggle" aria-expanded={open} aria-label="How Drop in minutes works" title="How Drop in minutes works" onClick={onToggle}
      style={{ width: 30, height: 30, borderRadius: '50%', border: '1px solid var(--border)', background: open ? 'var(--brand)' : 'var(--surface2)', color: open ? '#fff' : 'inherit', cursor: 'pointer', fontSize: 15, fontWeight: 700, lineHeight: 1, padding: 0 }}>?</button>
  );
}

export function DropInHelp() {
  return (
    <div data-testid="dropin-help" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 16px', marginBottom: 14, fontSize: 14, lineHeight: 1.55 }}>
      <strong>📥 How Drop in minutes works</strong>
      <ol style={{ margin: '6px 0 6px 18px', padding: 0 }}>
        <li>Drop in the minutes file (PDF, Word or text), or paste the minutes.</li>
        <li>MaraeHub fills in the title, date and who was there. You check them and press Add Meeting.</li>
        <li>Then it reads the minutes and sorts what it finds into jobs, risks, decisions, assets and grants.</li>
        <li>You tick the ones to keep and press Save. Jobs go to the Task Board, risks to the Risk Register and decisions to this meeting's Resolutions.</li>
      </ol>
      It only suggests. Nothing is kept until you tick it and press Save, and only administrator trustees can save.
    </div>
  );
}
