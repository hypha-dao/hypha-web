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

/**
 * The last room a reader bound before the engine published. The engine gets it
 * on its first publish: a reader binds once per room (the join banner), and may
 * do so before the deferred engine has loaded.
 */
let bindBeforeEngine: unknown[] | null = null;

const idleCallDock: CallDockSnapshot = {
  activeRoomId: null,
  showFloatingDock: false,
  savedCapture: null,
  raisedHands: [],
  localMood: null,
  localEmojiCapped: false,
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
  bindRoomContext: (...args: unknown[]) => {
    bindBeforeEngine = args;
  },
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
  const bind = bindBeforeEngine;
  if (!bind) return;
  bindBeforeEngine = null;
  readMethod('bindRoomContext')?.(...bind);
}

/** The published method of that name, if the engine has it. */
function readMethod(name: string) {
  const method = latest[name];
  return typeof method === 'function'
    ? (method as (...args: unknown[]) => unknown)
    : undefined;
}

/** Test helper: restore the idle stub after a publish. */
export function resetCallDockForTests() {
  bindBeforeEngine = null;
  latest = idleCallDock;
  version += 1;
  listeners.forEach((listener) => listener());
}

export function useGlobalCallDock(): GlobalCallDockValue {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return callDockApi as GlobalCallDockValue;
}
