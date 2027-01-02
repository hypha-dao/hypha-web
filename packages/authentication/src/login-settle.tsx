'use client';

import { usePrivy } from '@privy-io/react-auth';
import React from 'react';
import { oauthReturnHoldMs } from './oauth-return';

/**
 * Longest time the app waits for Privy's sign-in modal to close before it
 * starts its signed-in work anyway. The success screen normally stays 1.4 s;
 * a modal that stays open longer (first embedded wallet, a stuck screen) must
 * not keep the person half signed in.
 */
export const LOGIN_SETTLE_MAX_MS = 3_000;

/**
 * How long background work (the chat engine, loading other screens ahead,
 * member data nothing on screen waits for) stays out of the way after the
 * sign-in modal has closed. The profile, the token and the redirect are not
 * background work: they start when the modal closes.
 */
export const POST_LOGIN_QUIET_MS = 3_000;

/**
 * Where a sign-in is.
 *
 * - `idle`: no sign-in is finishing (signed out, or a session that was
 *   restored, or a sign-in that has fully settled).
 * - `modal`: signed in a moment ago in Privy's modal, which is still open.
 * - `quiet`: the modal has closed (or waited its limit); background work
 *   waits `POST_LOGIN_QUIET_MS` more.
 */
export type LoginSettlePhase = 'idle' | 'modal' | 'quiet';

export type LoginSettleState = {
  /** `authenticated` as last seen, to notice the moment it turns true. */
  authenticated: boolean;
  phase: LoginSettlePhase;
};

/**
 * Next state for what Privy reports now.
 *
 * A sign-in settles only when `authenticated` turns true while the modal is
 * open (a sign-in made in the modal) or on a document that is a sign-in
 * coming back from a provider (`isOAuthReturn`). A page that loads already
 * signed in, or a modal opened later for something else (MFA, a
 * transaction), never settles. Signing out ends it at once.
 *
 * The timers that end each phase live in `LoginSettleProvider`.
 *
 * Returns the same object when nothing changes.
 */
export function resolveLoginSettle(
  previous: LoginSettleState,
  now: {
    authenticated: boolean;
    isModalOpen: boolean;
    isOAuthReturn?: boolean;
  },
): LoginSettleState {
  if (now.authenticated !== previous.authenticated) {
    let phase: LoginSettlePhase = 'idle';
    if (now.authenticated) {
      if (now.isModalOpen) phase = 'modal';
      else if (now.isOAuthReturn) phase = 'quiet';
    }
    return { authenticated: now.authenticated, phase };
  }
  if (previous.phase === 'modal' && !now.isModalOpen) {
    return { authenticated: previous.authenticated, phase: 'quiet' };
  }
  return previous;
}

const LoginSettlePhaseContext = React.createContext<LoginSettlePhase>('idle');

/**
 * True from the moment Privy reports a sign-in made in its modal until that
 * modal has closed (at most `LOGIN_SETTLE_MAX_MS`). False everywhere else,
 * and always false outside `LoginSettleProvider`.
 */
export function useLoginSettling(): boolean {
  return React.useContext(LoginSettlePhaseContext) === 'modal';
}

/**
 * True while a sign-in is finishing and for `POST_LOGIN_QUIET_MS` after its
 * modal closed: at most `LOGIN_SETTLE_MAX_MS + POST_LOGIN_QUIET_MS` in all.
 * Background work waits for it to turn false. Always false for a restored
 * session and outside `LoginSettleProvider`, so a normal page load waits for
 * nothing.
 */
export function usePostLoginHold(): boolean {
  return React.useContext(LoginSettlePhaseContext) !== 'idle';
}

function isOAuthReturnDocument(): boolean {
  try {
    return oauthReturnHoldMs() > 0;
  } catch {
    return false;
  }
}

/**
 * Tells the tree when a sign-in is still finishing.
 *
 * Privy closes its "Successfully connected" screen with a 1.4 s timer and a
 * state update, both on the main thread. It waits for nothing in the app. The
 * app used to start all of its signed-in work (token, profile, memberships,
 * Matrix, loading other screens ahead, the redirect) in that same moment, on
 * that same thread, so the screen stayed up longer than its 1.4 s (reported
 * as many seconds on an iPhone).
 *
 * Two waits, both bounded by a timer so they always end:
 * - `useLoginSettling`: the token, and with it every signed-in request,
 *   waits for the modal to close.
 * - `usePostLoginHold`: background work waits a little longer.
 *
 * Nothing is skipped: the same work starts when its wait ends.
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
    phase: 'idle',
  });
  // Resolved while rendering, so the first render that sees `authenticated`
  // already reports the wait. An effect would let one render through in which
  // the tree is signed in and not waiting, and the work would start there.
  const next = resolveLoginSettle(state, {
    authenticated,
    isModalOpen,
    // Only read at the moment of a sign-in, which happens in the browser.
    isOAuthReturn:
      authenticated && !state.authenticated && !isModalOpen
        ? isOAuthReturnDocument()
        : false,
  });
  if (next !== state) {
    setState(next);
  }
  const phase = next.phase;

  // The address carries the provider's code only while the document is new:
  // read it now, so the answer is there when the sign-in completes.
  React.useEffect(() => {
    isOAuthReturnDocument();
  }, []);

  React.useEffect(() => {
    if (phase === 'idle') return;
    const timer = window.setTimeout(
      () => {
        setState((current) =>
          current.phase === phase
            ? { ...current, phase: phase === 'modal' ? 'quiet' : 'idle' }
            : current,
        );
      },
      phase === 'modal' ? LOGIN_SETTLE_MAX_MS : POST_LOGIN_QUIET_MS,
    );
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <LoginSettlePhaseContext.Provider value={phase}>
      {children}
    </LoginSettlePhaseContext.Provider>
  );
}
