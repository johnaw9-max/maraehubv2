// A trustee added or reset by an admin must choose their own password before using the app.
jest.mock('./lib/supabase', () => {
  const session = { user: { id: 'u1', email: 't@example.com', user_metadata: { must_change_password: true } } };
  return {
    supabase: {
      auth: {
        onAuthStateChange: (cb) => { setTimeout(() => cb('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
        updateUser: jest.fn(async () => ({ error: null })),
        refreshSession: jest.fn(),
        signOut: jest.fn(),
      },
      from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { role: 'trustee' }, error: null }) }) }) }),
    },
  };
});
jest.mock('./pages/TrusteeDashboard', () => () => 'DASHBOARD');
jest.mock('./pages/LoginPage', () => () => 'LOGIN');

import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import App from './App';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('a flagged account sees the choose-your-own-password screen, not the app', async () => {
  const box = document.createElement('div'); document.body.appendChild(box);
  const root = createRoot(box);
  await act(async () => { root.render(<App />); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  const text = box.textContent;
  expect(text).toContain('Choose your own password');
  expect(box.querySelector('input[placeholder="At least 8 characters"]')).not.toBeNull();
  expect(text).toContain('Stuck? Ask your admin trustee.');
  expect(text).not.toContain('DASHBOARD');
  await act(async () => { root.unmount(); });
  box.remove();
});
