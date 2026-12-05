'use client';

import { useSyncExternalStore } from 'react';
import type { GlobalCallDockValue } from './global-call-dock-context';

/**
 * Call-dock surface without livekit or matrix-js-sdk.
 * The dock engine publishes here after first paint.
 */
type CallDockSnapshot = Record<string, unknown>;

const idleCallDock: CallDockSnapshot = {
  activeRoomId: null,
  showFloatingDock: false,
  boundRoomId: null,
  boundSpaceSlug: null,
  activeSpaceSlug: null,
  pinnedCallSpaceSlug: null,
  dockMode: 'hidden',
  isRoomSwitchPending: false,
  callSpaceLogoUrl: null,
};

let latest: CallDockSnapshot = idleCallDock;
let version = 0;
const listeners = new Set<() => void>();
const fnCache = new Map<string, (...args: unknown[]) => unknown>();

function readLatest(prop: string): unknown {
  const current = latest[prop];
  if (typeof current === 'function') {
    let fn = fnCache.get(prop);
    if (!fn) {
      fn = (...args: unknown[]) => {
        const impl = latest[prop];
        if (typeof impl !== 'function') return undefined;
        return impl.apply(latest, args);
      };
      fnCache.set(prop, fn);
    }
    return fn;
  }
  return current;
}

const callDockApi = new Proxy(idleCallDock, {
  get(_target, prop) {
    if (typeof prop !== 'string') return undefined;
    return readLatest(prop);
  },
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getVersion() {
  return version;
}

export function publishCallDock(value: object) {
  latest = value as CallDockSnapshot;
  version += 1;
  listeners.forEach((listener) => listener());
}

export function useGlobalCallDock(): GlobalCallDockValue {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return callDockApi as GlobalCallDockValue;
}
