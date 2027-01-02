'use client';

import { useSyncExternalStore } from 'react';

/**
 * Tracks whether the signed-in person is acting on a proposal (voting,
 * checking expiry, withdrawing) in this tab.
 *
 * `useProposalEvents` polls the chain with five event watchers. They exist to
 * pick up what an action of this person's own triggers (an execution, a
 * rejection, an expiry, a join), so they only need to run while such an action
 * is in flight and for a bounded window after it settles. Someone who only
 * reads a proposal starts none.
 */

/** How long the watchers keep running after an action settles. */
export const PROPOSAL_WATCH_WINDOW_MS = 60_000;

type Entry = {
  inFlight: number;
  activeUntil: number;
  timer: ReturnType<typeof setTimeout> | null;
};

const entries = new Map<number, Entry>();
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isProposalActionActive(
  proposalId: number | null | undefined,
): boolean {
  if (proposalId == null) return false;
  const entry = entries.get(Number(proposalId));
  if (!entry) return false;
  return entry.inFlight > 0 || entry.activeUntil > Date.now();
}

/**
 * Marks an action on `proposalId` as started. Call the returned function once
 * when it settles (success or failure): the watchers then stay on for
 * `PROPOSAL_WATCH_WINDOW_MS`, long enough to receive the events of a
 * transaction that was mined just before.
 */
export function beginProposalAction(
  proposalId: number | null | undefined,
): () => void {
  if (proposalId == null) return () => undefined;
  const id = Number(proposalId);
  const entry = entries.get(id) ?? {
    inFlight: 0,
    activeUntil: 0,
    timer: null,
  };
  entries.set(id, entry);
  entry.inFlight += 1;
  notify();

  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    entry.inFlight = Math.max(0, entry.inFlight - 1);
    entry.activeUntil = Date.now() + PROPOSAL_WATCH_WINDOW_MS;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      entry.activeUntil = 0;
      if (entry.inFlight === 0 && entries.get(id) === entry) {
        entries.delete(id);
      }
      notify();
    }, PROPOSAL_WATCH_WINDOW_MS);
    notify();
  };
}

/** True while an action on `proposalId` is in flight or its window is open. */
export function useProposalActionActive(
  proposalId: number | null | undefined,
): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isProposalActionActive(proposalId),
    () => false,
  );
}

/** Test helper: forget every action. */
export function resetProposalActionActivity() {
  for (const entry of entries.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  entries.clear();
  notify();
}
