import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockPins = [];
const mockPlans = [{ id: 'p1', name: 'Wharenui' }];
jest.mock('../lib/supabase', () => ({
  supabase: {
    from: table => ({
      select: () => ({
        eq: () => Promise.resolve({ data: mockPins, error: null }),
        in: () => Promise.resolve({ data: table === 'emergency_building_plans' ? mockPlans : [], error: null }),
      }),
    }),
  },
}));
// eslint-disable-next-line import/first
import AssetPinNote from './AssetPinNote';

async function mount() {
  const div = document.createElement('div');
  document.body.appendChild(div);
  const root = createRoot(div);
  await act(async () => { root.render(<AssetPinNote assetId="a1" />); });
  await act(async () => {});
  return { div, root };
}

test('shows which plan an asset is pinned on', async () => {
  mockPins = [{ plan_id: 'p1' }];
  const { div, root } = await mount();
  expect(div.textContent).toContain('On the plan: Wharenui');
  expect(div.textContent).toContain('Change it in Building Plan');
  act(() => root.unmount());
});

test('shows nothing when the asset is not pinned', async () => {
  mockPins = [];
  const { div, root } = await mount();
  expect(div.querySelector('[data-testid="asset-pin-note"]')).toBeNull();
  act(() => root.unmount());
});
