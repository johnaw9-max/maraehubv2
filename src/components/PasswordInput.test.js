import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import PasswordInput from './PasswordInput';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('Show reveals the password and Hide covers it again', async () => {
  const box = document.createElement('div'); document.body.appendChild(box);
  const root = createRoot(box);
  await act(async () => { root.render(<PasswordInput value="secret" onChange={() => {}} autoComplete="current-password" />); });
  const input = () => box.querySelector('input');
  const button = () => box.querySelector('button');
  expect(input().type).toBe('password');
  expect(input().getAttribute('autocomplete')).toBe('current-password');
  expect(button().textContent).toBe('Show');
  await act(async () => { button().click(); });
  expect(input().type).toBe('text');
  expect(button().textContent).toBe('Hide');
  await act(async () => { button().click(); });
  expect(input().type).toBe('password');
  await act(async () => { root.unmount(); });
  box.remove();
});
