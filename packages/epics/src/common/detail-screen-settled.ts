'use client';

import * as React from 'react';

/**
 * Lets nav prefetch wait on a proposal opened by its own URL until the
 * proposal has loaded. The bars under it would otherwise prefetch a dozen
 * full screens in the same window as the one the person asked for.
 *
 * Same shape as `energy-seven-day-settled`: the screen holds "settled" once
 * its own content is in, and the gate reads it.
 */
let settledHolders = 0;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function getDetailScreenSettled(): boolean {
  return settledHolders > 0;
}

export function subscribeDetailScreenSettled(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Hold once the detail screen has what the person opened it for. */
export function holdDetailScreenSettled(): () => void {
  settledHolders += 1;
  notify();
  return () => {
    settledHolders = Math.max(0, settledHolders - 1);
    notify();
  };
}

export function useDetailScreenSettled(): boolean {
  return React.useSyncExternalStore(
    subscribeDetailScreenSettled,
    getDetailScreenSettled,
    getDetailScreenSettled,
  );
}

/**
 * The proposal detail over a space's agreements list:
 * `/{lang}/dho/{space}/agreements/proposal/{slug}`. Not its sub-screens
 * (voters), which do not report in.
 */
export function isProposalDetailPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/dho\/[^/]+\/agreements\/proposal\/[^/]+\/?$/.test(pathname);
}

/** Test-only: drop every holder so tests start from unsettled. */
export function resetDetailScreenSettledForTests(): void {
  settledHolders = 0;
  notify();
}
