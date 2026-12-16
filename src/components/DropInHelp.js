import React from 'react';

// "How Drop in minutes works": a dropdown bar in the same style as "How this works" on the
// Maintenance Schedule. Closed or open is remembered on this device by the parent.
export function DropInHelp({ open, onToggle }) {
  return (
    <div data-testid="dropin-help-bar" style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 16px', marginBottom: 14 }}>
      <button type="button" data-testid="dropin-help-toggle" aria-expanded={open} onClick={onToggle}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0, font: 'inherit', color: 'inherit' }}>
        <strong style={{ fontSize: 14 }}>📥 How Drop in minutes works</strong>
        <span aria-hidden="true" style={{ fontSize: 14, color: 'var(--text3)' }}>{open ? '▲ Hide' : '▼ Show'}</span>
      </button>
      {open && (
        <div data-testid="dropin-help" style={{ fontSize: 14, lineHeight: 1.55, marginTop: 8 }}>
          <ol style={{ margin: '0 0 6px 18px', padding: 0 }}>
            <li>Drop in the minutes file (PDF, Word or text), or paste the minutes.</li>
            <li>MaraeHub fills in the title, date and who was there. You check them and press Add Meeting.</li>
            <li>Then it reads the minutes and sorts what it finds into jobs, risks, decisions, assets and grants.</li>
            <li>You tick the ones to keep and press Save. Jobs go to the Task Board, risks to the Risk Register and decisions to this meeting's Resolutions.</li>
          </ol>
          It only suggests. Nothing is kept until you tick it and press Save, and only administrator trustees can save.
        </div>
      )}
    </div>
  );
}
