import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// Read-only note on an asset: which Building Plan it is pinned on.
// Shows nothing when it is not pinned (or the pin column is not there yet).
export default function AssetPinNote({ assetId }) {
  const [names, setNames] = useState([]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data: pins, error } = await supabase.from('emergency_plan_pins').select('plan_id').eq('asset_id', assetId);
        if (error || !pins || pins.length === 0) { if (live) setNames([]); return; }
        const ids = [...new Set(pins.map(p => p.plan_id))];
        const { data: plans } = await supabase.from('emergency_building_plans').select('id, name').in('id', ids);
        if (live) setNames((plans || []).map(p => p.name).filter(Boolean));
      } catch (e) {
        if (live) setNames([]);
      }
    })();
    return () => { live = false; };
  }, [assetId]);

  if (names.length === 0) return null;
  return (
    <div data-testid="asset-pin-note" style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 14, fontWeight: 600 }}>📌 On the plan: {names.join(', ')}</div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>Pinned so people can find it fast. Change it in Building Plan.</div>
    </div>
  );
}
