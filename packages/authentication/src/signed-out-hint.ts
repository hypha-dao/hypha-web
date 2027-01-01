'use client';

import React from 'react';

/**
 * Where Privy keeps a session in the browser (`@privy-io/react-auth`): tokens
 * in `localStorage` under `privy:`, or cookies named `privy-`. A sign-in that
 * is coming back from a provider carries `privy_` in the address and keeps its
 * state under `privy:` too.
 *
 * `privy:caid` is the only key a visitor who never signed in has: an
 * anonymous analytics id.
 */
const HARMLESS_STORAGE_KEYS = new Set(['privy:caid']);

export type SessionTraceInput = {
  storageKeys: readonly string[];
  cookie: string;
  search: string;
  hash: string;
};

/**
 * True when anything in the browser could be, or could become, a Privy
 * session. Only a visitor with no trace at all is known to be signed out
 * before Privy has answered. Anything unknown counts as a trace.
 */
export function hasSessionTrace(input: SessionTraceInput): boolean {
  if (
    input.storageKeys.some(
      (key) => key.startsWith('privy:') && !HARMLESS_STORAGE_KEYS.has(key),
    )
  ) {
    return true;
  }
  if (
    input.cookie
      .split(';')
      .some((part) => part.trim().toLowerCase().startsWith('privy-'))
  ) {
    return true;
  }
  return /privy/i.test(input.search) || /privy/i.test(input.hash);
}

let knownSignedOut: boolean | null = null;

/**
 * The browser half of `useKnownSignedOut`, for an effect that must decide
 * before the hook's value has arrived. Never call it while rendering: the
 * server cannot answer it.
 */
export function browserHasNoSessionTrace(): boolean {
  if (knownSignedOut !== null) return knownSignedOut;
  try {
    const storageKeys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key) storageKeys.push(key);
    }
    knownSignedOut = !hasSessionTrace({
      storageKeys,
      cookie: document.cookie,
      search: window.location.search,
      hash: window.location.hash,
    });
  } catch {
    // Storage is blocked: nothing is known, so wait for Privy.
    knownSignedOut = false;
  }
  return knownSignedOut;
}

const subscribe = () => () => undefined;
const serverSnapshot = () => false;

/**
 * False when the server saw a `privy-` cookie on the request (one the page
 * cannot read is still a session), or when the tree did not say.
 */
export const NoSessionCookieContext = React.createContext(false);

/**
 * True when this visitor cannot have a session, known before Privy has
 * loaded. A first visit from a new device is the usual case: the page no
 * longer waits for the sign-in check to start its public requests.
 *
 * Read once per document. The server and the first browser render answer
 * false, so the HTML matches; the real answer arrives with the first commit.
 * After Privy is ready the value is not used.
 */
export function useKnownSignedOut(): boolean {
  const noSessionCookie = React.useContext(NoSessionCookieContext);
  const noTrace = React.useSyncExternalStore(
    subscribe,
    browserHasNoSessionTrace,
    serverSnapshot,
  );
  return noSessionCookie && noTrace;
}

export function resetKnownSignedOutForTests() {
  knownSignedOut = null;
}
