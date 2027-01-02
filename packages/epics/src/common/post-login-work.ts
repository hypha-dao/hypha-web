'use client';

import { useSyncExternalStore } from 'react';
import { useJwt } from '@hypha-platform/core/use-jwt';

/**
 * Member data nothing is waiting for right after a sign-in (the memberships
 * list when the redirect does not need it, the "connect your agent" answer).
 *
 * It used to be requested in the same moment as the profile, while Privy's
 * modal was still closing: four `/people/me/*` requests at once. Now it
 * waits until the profile has answered (`releasePostLoginWork`, called by
 * the header once it knows who signed in), or until the short hold after a
 * sign-in ends by itself, whichever is first. A caller whose answer the
 * person is waiting for does not use this: see `urgent` on the memberships
 * hook (`member-intelligence-swr.ts`).
 *
 * A session that was restored is never held: `isPostLoginHold` is false.
 */
let released = false;
const listeners = new Set<() => void>();

/** The profile has answered: deferred member data may start. */
export function releasePostLoginWork() {
  if (released) return;
  released = true;
  listeners.forEach((listener) => listener());
}

/** Signed out: the next sign-in is held again. */
export function resetPostLoginWork() {
  if (!released) return;
  released = false;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = () => released;
const readOnServer = () => false;

/** True while deferred member data should not be requested yet. */
export function usePostLoginWorkHeld(): boolean {
  const { isPostLoginHold } = useJwt();
  const isReleased = useSyncExternalStore(subscribe, read, readOnServer);
  return Boolean(isPostLoginHold) && !isReleased;
}
