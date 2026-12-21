import { signInMessage, plainSignInError } from './copyText';

test('the sign-in message has the app address, email and temporary password', () => {
  const m = signInMessage({ name: 'Hēni', email: 'h@example.com', password: 'MaraeABC12345', appUrl: 'https://app.example' });
  expect(m).toContain('Kia ora Hēni,');
  expect(m).toContain('App: https://app.example');
  expect(m).toContain('Email: h@example.com');
  expect(m).toContain('Temporary password: MaraeABC12345');
  expect(m).toContain('choose your own password');
});

test('sign-in errors are in plain words', () => {
  expect(plainSignInError('Invalid login credentials')).toMatch(/email or password isn't right/);
  expect(plainSignInError('Request rate limit reached')).toMatch(/Too many tries/);
  expect(plainSignInError('User is banned')).toMatch(/Ask your admin trustee/);
  expect(plainSignInError('Failed to fetch')).toMatch(/couldn't sign you in just now/);
});
