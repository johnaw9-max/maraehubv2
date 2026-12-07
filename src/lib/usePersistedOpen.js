import { useState, useCallback } from 'react';

// Open/closed state for a help box, remembered per browser. Only for boxes that explain
// or guide (never a trustee's own data). Falls back to the default if storage is unavailable.
export function usePersistedOpen(key, defaultOpen = true) {
  const storageKey = `mh_help_${key}`;
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(storageKey);
      return v === null ? defaultOpen : v === 'open';
    } catch (e) { return defaultOpen; }
  });
  const toggle = useCallback(() => {
    setOpen(o => {
      const n = !o;
      try { localStorage.setItem(storageKey, n ? 'open' : 'closed'); } catch (e) { /* storage unavailable */ }
      return n;
    });
  }, [storageKey]);
  return [open, toggle];
}
