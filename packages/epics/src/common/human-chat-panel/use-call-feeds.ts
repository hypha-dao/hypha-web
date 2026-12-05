'use client';

import { useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import type { Room } from 'livekit-client';
import {
  CallFeedRegistry,
  type CallFeedSnapshot,
} from './call-livekit-feed-adapter';

const NO_FEEDS: CallFeedSnapshot = { userMediaFeeds: [], screenshareFeeds: [] };

/**
 * Feeds of a LiveKit room, built once and reconciled when `feedVersion` or the room changes.
 * Feed objects (and their streams) keep their identity across renders, so tiles and audio sinks
 * are not rebound by a re-render; feeds are disposed when they leave the room or on unmount.
 */
export function useCallFeeds(
  room: Room | null,
  feedVersion: number,
): CallFeedSnapshot {
  const registry = useMemo(
    () => (room ? new CallFeedRegistry(room) : null),
    [room],
  );
  /** Bumped when an effect re-run (StrictMode, remount) had to rebuild disposed feeds. */
  const [revival, revive] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!registry) return;
    if (!registry.isActive) revive();
    return () => registry.dispose();
  }, [registry]);

  const snapshot = useMemo(
    () => (registry ? registry.reconcile() : NO_FEEDS),
    // `feedVersion` and `revival` are the reconcile triggers, not inputs of the call.
    [registry, feedVersion, revival],
  );

  /** Feeds that left are disposed only once a render without them is on screen. */
  useLayoutEffect(() => {
    registry?.flushRemoved(snapshot);
  }, [registry, snapshot]);

  return snapshot;
}
