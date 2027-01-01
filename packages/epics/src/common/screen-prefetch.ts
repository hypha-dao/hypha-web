'use client';

import { useSyncExternalStore } from 'react';

/**
 * When the app may load screens the person has not asked for yet.
 *
 * A full prefetch of one space screen is its data plus every script of that
 * screen. The space menu alone links ten of them, and they used to start with
 * the first render: about 3 MB of scripts competing with the screen the
 * person was waiting for, and all of it on a phone that could not spare it.
 *
 * Now they wait until the document has loaded and the browser is idle, and
 * they do not run at all on a connection that is slow or set to save data.
 * A tap there loads the screen the usual way, behind its loading mask.
 */

type ConnectionInfo = {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
};

/** Below this the link is busy enough with the screen that was asked for. */
export const PREFETCH_MIN_DOWNLINK_MBPS = 3;

/** Idle wait after the document has loaded, in ms. */
const IDLE_TIMEOUT_MS = 3_000;

/**
 * True unless the browser reports a connection that should not carry
 * background work. A browser that reports nothing (Safari, Firefox) is
 * treated as able, as before.
 */
export function connectionAllowsPrefetch(
  connection: ConnectionInfo | null | undefined,
): boolean {
  if (!connection) return true;
  if (connection.saveData === true) return false;
  if (
    typeof connection.effectiveType === 'string' &&
    connection.effectiveType !== '' &&
    connection.effectiveType !== '4g'
  ) {
    return false;
  }
  if (
    typeof connection.downlink === 'number' &&
    connection.downlink > 0 &&
    connection.downlink < PREFETCH_MIN_DOWNLINK_MBPS
  ) {
    return false;
  }
  return true;
}

let settled = false;
let armed = false;
const listeners = new Set<() => void>();

function settle() {
  if (settled) return;
  settled = true;
  for (const listener of listeners) listener();
}

function arm() {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  const afterLoad = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(settle, { timeout: IDLE_TIMEOUT_MS });
      return;
    }
    window.setTimeout(settle, 1_000);
  };
  if (document.readyState === 'complete') {
    afterLoad();
    return;
  }
  window.addEventListener('load', afterLoad, { once: true });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  arm();
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): boolean {
  if (!settled) return false;
  return connectionAllowsPrefetch(
    (navigator as Navigator & { connection?: ConnectionInfo }).connection,
  );
}

const serverSnapshot = () => false;

function settledSnapshot(): boolean {
  return settled;
}

/**
 * False on the server and until the document has loaded and gone idle. For
 * work the page needs anyway, only not during the first render.
 */
export function useDocumentSettled(): boolean {
  return useSyncExternalStore(subscribe, settledSnapshot, serverSnapshot);
}

/**
 * False on the server and until the document has loaded and gone idle. Then
 * true, unless the connection should not carry background work.
 */
export function useScreenPrefetchAllowed(): boolean {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function resetScreenPrefetchForTests() {
  settled = false;
  armed = false;
  listeners.clear();
}
