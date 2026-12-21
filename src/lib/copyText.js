// Copies text to the clipboard. Falls back to an old method on browsers without the clipboard API.
export async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* fall through to the old method */ }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch (e) {
    return false;
  }
}

// The short message an admin sends a new or reset trustee (by text or in person, not email).
export function signInMessage({ name, email, password, appUrl }) {
  return [
    `Kia ora ${name || ''}`.trim() + ',',
    'Here is your MaraeHub sign-in:',
    `App: ${appUrl}`,
    `Email: ${email}`,
    `Temporary password: ${password}`,
    'The first time you sign in, you will choose your own password.',
  ].join('\n');
}

// Plain words for the sign-in page. The raw system message means little to a trustee.
export function plainSignInError(message) {
  const m = String(message || '').toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid credentials')) {
    return "That email or password isn't right. Check for spaces, or tap Forgot password.";
  }
  if (m.includes('rate') || m.includes('too many')) {
    return 'Too many tries. Wait a few minutes, then try again.';
  }
  if (m.includes('banned')) {
    return 'This account has been switched off. Ask your admin trustee.';
  }
  return "We couldn't sign you in just now. Try again, or tap Forgot password.";
}
