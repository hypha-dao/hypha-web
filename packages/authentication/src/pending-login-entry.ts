'use client';

const STORAGE_KEY = 'hypha:pending-login-entry:v1';

/**
 * Survives Privy OAuth / full-page reloads. In-memory `isLoggingIn` alone
 * is cleared on remount, which left returning sign-in on Home or Network.
 */
export function markPendingLoginEntry(): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Ignore storage failures; in-memory isLoggingIn still covers modal login.
  }
}

export function peekPendingLoginEntry(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearPendingLoginEntry(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}
