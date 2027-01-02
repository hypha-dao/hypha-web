'use client';

import { useSyncExternalStore } from 'react';
import type { MatrixContextType } from './matrix-provider';

/**
 * Matrix session surface that does not import matrix-js-sdk.
 * The real client publishes into this store after the first paint, so the
 * shell can render while the SDK chunk is still downloading.
 */
type MatrixSnapshot = Record<string, unknown>;

const idleMatrix: MatrixSnapshot = {
  client: null,
  isMatrixAvailable: false,
  isAuthenticated: false,
  isConnecting: false,
  connectionStatus: 'disconnected',
  connectionRetryFailed: false,
  sessionRefreshFailedDuringCall: false,
  registeredRoomListeners: [],
  getRoomMessages: () => null,
  getPinnedMessageIds: () => [],
  registerRoomListener: () => undefined,
  unregisterRoomListener: () => undefined,
};

let latest: MatrixSnapshot = idleMatrix;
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
        if (typeof impl !== 'function') {
          throw new Error('Matrix unavailable');
        }
        return impl.apply(latest, args);
      };
      fnCache.set(prop, fn);
    }
    return fn;
  }
  return current;
}

const matrixApi = new Proxy(idleMatrix, {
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

export function publishMatrixValue(value: object) {
  const next = value as MatrixSnapshot;
  const prev = latest;
  latest = next;
  if (
    prev.client !== next.client ||
    prev.isAuthenticated !== next.isAuthenticated ||
    prev.isConnecting !== next.isConnecting ||
    prev.isMatrixAvailable !== next.isMatrixAvailable ||
    prev.connectionStatus !== next.connectionStatus ||
    prev.connectionRetryFailed !== next.connectionRetryFailed ||
    prev.sessionRefreshFailedDuringCall !== next.sessionRefreshFailedDuringCall
  ) {
    version += 1;
    listeners.forEach((listener) => listener());
  }
}

export function useMatrix(): MatrixContextType {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return matrixApi as unknown as MatrixContextType;
}

/**
 * A screen that shows chat is open (Messages, a discussion under a
 * proposal). The chat session normally stays out of the way for a short
 * moment after a sign-in; a screen that needs it asks for it here, and it
 * starts at once. Asked once, it stays asked for the life of the document.
 */
let engineDemanded = false;
const demandListeners = new Set<() => void>();

export function requestMatrixEngine() {
  if (engineDemanded) return;
  engineDemanded = true;
  demandListeners.forEach((listener) => listener());
}

function subscribeDemand(listener: () => void) {
  demandListeners.add(listener);
  return () => demandListeners.delete(listener);
}

const readDemand = () => engineDemanded;
const noDemandOnServer = () => false;

/** True once a screen that shows chat has asked for the session. */
export function useMatrixEngineDemanded(): boolean {
  return useSyncExternalStore(subscribeDemand, readDemand, noDemandOnServer);
}

export function resetMatrixEngineDemandForTests() {
  engineDemanded = false;
  demandListeners.clear();
}
