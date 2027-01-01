'use client';

import React from 'react';

/**
 * A sign-out that has started and is not over yet. Ending the session takes a
 * moment (a second or two), and until it ends the session still reads as
 * signed in. Whatever belongs to the member who is leaving goes by this: it is
 * gone from the click on, not from the end of the session.
 *
 * One state for the page: every `useAuthentication()` reads the same one.
 */
let signingOut = false;
let giveUp: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/**
 * How long a sign-out may stay "started" with the session still there. Past
 * that it did not happen, and the member is shown as signed in again.
 */
export const SIGN_OUT_GIVE_UP_MS = 10_000;

function set(next: boolean) {
  if (giveUp) {
    clearTimeout(giveUp);
    giveUp = null;
  }
  if (next) giveUp = setTimeout(() => set(false), SIGN_OUT_GIVE_UP_MS);
  if (signingOut === next) return;
  signingOut = next;
  for (const listener of [...listeners]) listener();
}

/** Call when the member asks to sign out, before the session is ended. */
export function markSignOutStarted(): void {
  set(true);
}

/** Call when the session has ended, or the sign-out failed. */
export function markSignOutEnded(): void {
  set(false);
}

export function isSigningOut(): boolean {
  return signingOut;
}

export function subscribeSigningOut(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const notOnServer = () => false;

/** True from the moment a sign-out starts until the session has ended. */
export function useIsSigningOut(): boolean {
  return React.useSyncExternalStore(
    subscribeSigningOut,
    isSigningOut,
    notOnServer,
  );
}
