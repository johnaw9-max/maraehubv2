import React from 'react';

// One search box for every list: type to narrow the list, Clear to bring everything back.
// Shows "N of M shown" while a search is active.
export default function SearchBox({ value, onChange, placeholder, label, shown, total }) {
  const searching = String(value || '').trim().length > 0;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
      <input type="search" className="form-input" value={value} onChange={e => onChange(e.target.value)}
        placeholder={placeholder} aria-label={label || 'Search'}
        style={{ flex: '1 1 260px', maxWidth: 420 }} />
      {searching && (
        <>
          <button type="button" className="btn btn-secondary" onClick={() => onChange('')}>✕ Clear</button>
          {typeof shown === 'number' && typeof total === 'number' && (
            <span style={{ fontSize: 13, color: 'var(--text3)' }}>{shown} of {total} shown</span>
          )}
        </>
      )}
    </div>
  );
}
