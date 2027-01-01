'use client';

import { usePrivy } from '@privy-io/react-auth';
import React from 'react';

/**
 * Longest time the app waits for Privy's sign-in modal to close before it
 * starts its signed-in work anyway. The success screen normally stays 1.4 s;
 * a modal that stays open longer (first embedded wallet, a stuck screen) must
 * not keep the person half signed in.
 */
export const LOGIN_SETTLE_MAX_MS = 3_000;

export type LoginSettleState = {
  /** `authenticated` as last seen, to notice the moment it turns true. */
  authenticated: boolean;
  /** True while a sign-in made in the modal is waiting for that modal to close. */
  settling: boolean;
};

/**
 * Next state for what Privy reports now.
 *
 * Settling starts only when `authenticated` turns true while the modal is
 * open: that is a sign-in made in the modal. A page that loads already signed
 * in, or a modal opened later for something else (MFA, a transaction), never
 * settles. It ends when the modal closes or the person is signed out.
 *
 * Returns the same object when nothing changes.
 */
export function resolveLoginSettle(
  previous: LoginSettleState,
  now: { authenticated: boolean; isModalOpen: boolean },
): LoginSettleState {
  if (now.authenticated !== previous.authenticated) {
    return {
      authenticated: now.authenticated,
      settling: now.authenticated && now.isModalOpen,
    };
  }
  if (previous.settling && !now.isModalOpen) {
    return { authenticated: previous.authenticated, settling: false };
  }
  return previous;
}

const LoginSettlingContext = React.createContext(false);

/**
 * True from the moment Privy reports a sign-in made in its modal until that
 * modal has closed (at most `LOGIN_SETTLE_MAX_MS`). False everywhere else,
 * and always false outside `LoginSettleProvider`.
 */
export function useLoginSettling(): boolean {
  return React.useContext(LoginSettlingContext);
}

/**
 * Tells the tree when a sign-in is still finishing inside Privy's modal.
 *
 * Privy closes its "Successfully connected" screen with a 1.4 s timer and a
 * state update, both on the main thread. It waits for nothing in the app. The
 * app used to start all of its signed-in work (token, profile, memberships,
 * Matrix, notifications, the redirect) in that same moment, on that same
 * thread, so the screen stayed up longer than its 1.4 s (reported as many
 * seconds on an iPhone). Code that starts signed-in work reads
 * `useLoginSettling` and waits for the modal to close first. Nothing is
 * skipped: the same work starts when the modal closes.
 *
 * Must render under `PrivyProvider`.
 */
export function LoginSettleProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { authenticated, isModalOpen } = usePrivy();
  const [state, setState] = React.useState<LoginSettleState>({
    authenticated,
    settling: false,
  });
  // Resolved while rendering, so the first render that sees `authenticated`
  // already reports settling. An effect would let one render through in which
  // the tree is signed in and not settling, and the work would start there.
  const next = resolveLoginSettle(state, { authenticated, isModalOpen });
  if (next !== state) {
    setState(next);
  }
  const settling = next.settling;

  React.useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => {
      setState((current) =>
        current.settling ? { ...current, settling: false } : current,
      );
    }, LOGIN_SETTLE_MAX_MS);
    return () => window.clearTimeout(timer);
  }, [settling]);

  return (
    <LoginSettlingContext.Provider value={settling}>
      {children}
    </LoginSettlingContext.Provider>
  );
}
