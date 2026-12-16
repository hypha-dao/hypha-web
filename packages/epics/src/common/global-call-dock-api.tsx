'use client';

import { useSyncExternalStore } from 'react';
import type { GlobalCallDockValue } from './global-call-dock-context';

/**
 * Call-dock surface without livekit or matrix-js-sdk.
 * The dock engine publishes here after first paint.
 *
 * Idle must list every data field consumers read (with safe defaults) and every
 * method they may call. Space layout mounts `SpaceCallJoinHeroBanner` before
 * `DeferredCallDock` publishes — a missing method is `undefined(...)` and
 * blows the (main) error boundary after the splash lifts.
 */
type CallDockSnapshot = Record<string, unknown>;

const noop = (..._args: unknown[]) => undefined;
const asyncNoop = async (..._args: unknown[]) => undefined;

const idleCallDock: CallDockSnapshot = {
  activeRoomId: null,
  showFloatingDock: false,
  savedCapture: null,
  raisedHands: [],
  dismissSavedCapture: noop,
  boundRoomId: null,
  boundSpaceSlug: null,
  activeSpaceSlug: null,
  pinnedCallSpaceSlug: null,
  dockMode: 'hidden',
  isRoomSwitchPending: false,
  callSpaceLogoUrl: null,
  // From the live `...call` / reactions surface — safe defaults until publish.
  callState: 'idle',
  showRoomCallInProgress: false,
  roomGroupCallDeviceCount: 0,
  selfStaleCallPresence: false,
  captureConsent: null,
  pendingRoomSwitchConfirm: null,
  pendingRefreshDeviceConfirm: null,
  backgroundUploads: [],
  // Methods the hero banner and panels invoke during the idle window.
  bindRoomContext: noop,
  setDockMode: noop,
  startAudioForRoom: noop,
  startVideoForRoom: noop,
  confirmRoomSwitch: noop,
  cancelRoomSwitch: noop,
  refreshCall: noop,
  confirmRefreshDevice: noop,
  cancelRefreshDevice: noop,
  onBackgroundMenuOpen: noop,
  leave: asyncNoop,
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
  if (current !== undefined) return current;

  // Unknown method added later but not yet on idle: forwarder, not undefined.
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

/** Test helper: restore the idle stub after a publish. */
export function resetCallDockForTests() {
  latest = idleCallDock;
  version += 1;
  listeners.forEach((listener) => listener());
}

export function useGlobalCallDock(): GlobalCallDockValue {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return callDockApi as GlobalCallDockValue;
}
