import React, { useState } from 'react';

// One password box for the whole app: same look, with a Show / Hide button so people
// can check what they typed (a mistyped temporary password is the most common sign-in problem).
export default function PasswordInput({ style, ...props }) {
  const [shown, setShown] = useState(false);
  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <input
        {...props}
        type={shown ? 'text' : 'password'}
        style={{ ...(style || {}), paddingRight: 64, boxSizing: 'border-box', width: '100%' }}
      />
      <button
        type="button"
        onClick={() => setShown(s => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: '#7a7268', textDecoration: 'underline', padding: '4px 6px' }}
      >
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
