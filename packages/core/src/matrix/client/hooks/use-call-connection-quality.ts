'use client';

import { useEffect, useState } from 'react';
import {
  ConnectionQuality,
  ConnectionState,
  type Room as LiveKitRoom,
  RoomEvent,
} from 'livekit-client';
import {
  advanceCallConnectionLevels,
  callConnectionQualityStateFromTracks,
  type CallConnectionLevelTrack,
  type CallConnectionQualityState,
  EMPTY_CALL_CONNECTION_QUALITY,
  readRawCallConnectionLevels,
  sameCallConnectionQualityState,
} from './call-connection-quality';
import {
  advanceCallOwnStatus,
  CALL_OWN_STATUS_TIMING,
  type CallOwnStatusTrack,
  readRawCallOwnStatus,
} from './call-own-status';

/**
 * #2799: debounced connection quality of the local member and of every remote participant, from
 * LiveKit's server-side scores (`RoomEvent.ConnectionQualityChanged`, covers local and remote).
 * Remote levels are keyed by participant sid, which is the `deviceId` of the call feeds the stage
 * renders, so each device's tile gets its own level.
 *
 * #2863: also the member's own status (`localStatus`: good, weak, lost, reconnecting, checking),
 * which adds the browser's online / offline events and the time connected to the room's score
 * and connection state.
 */
export function useCallConnectionQuality(
  room: LiveKitRoom | null,
): CallConnectionQualityState {
  const [state, setState] = useState<CallConnectionQualityState>(
    EMPTY_CALL_CONNECTION_QUALITY,
  );

  useEffect(() => {
    if (!room) {
      setState(EMPTY_CALL_CONNECTION_QUALITY);
      return;
    }
    let tracks: ReadonlyMap<string, CallConnectionLevelTrack> = new Map();
    let ownTrack: CallOwnStatusTrack | undefined;
    let connectedSince: number | null = null;
    /** After the browser came back online our last score is stale: "checking" until a new one. */
    let awaitingScore = false;
    let everConnected = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const evaluate = () => {
      if (disposed) return;
      if (timer != null) {
        clearTimeout(timer);
        timer = null;
      }
      const now = Date.now();
      const next = advanceCallConnectionLevels(
        tracks,
        readRawCallConnectionLevels(room),
        now,
      );
      tracks = next.tracks;

      if (room.state === ConnectionState.Connected) {
        connectedSince ??= now;
        everConnected = true;
      } else {
        connectedSince = null;
      }
      /**
       * No fresh score within the grace after coming back online: the server sends changes only,
       * so an unchanged score never arrives. Read the score we have again (it may still be poor).
       */
      if (
        awaitingScore &&
        connectedSince != null &&
        now - connectedSince >= CALL_OWN_STATUS_TIMING.unknownGraceMs
      ) {
        awaitingScore = false;
      }
      const offline =
        typeof navigator !== 'undefined' && navigator.onLine === false;
      const raw = readRawCallOwnStatus({
        roomState: room.state,
        quality: awaitingScore
          ? ConnectionQuality.Unknown
          : room.localParticipant?.connectionQuality,
        offline,
        connectedForMs: connectedSince == null ? null : now - connectedSince,
        everConnected,
      });
      const own = advanceCallOwnStatus(ownTrack, raw, now);
      ownTrack = own.track;

      const nextState = callConnectionQualityStateFromTracks(
        tracks,
        ownTrack.shown,
      );
      setState((prev) =>
        sameCallConnectionQualityState(prev, nextState) ? prev : nextState,
      );

      /** The next moment something pending could change: a debounce, or the "no score yet" grace. */
      let recheckAt = next.recheckAt;
      const consider = (at: number | null) => {
        if (at != null && (recheckAt == null || at < recheckAt)) recheckAt = at;
      };
      consider(own.recheckAt);
      if (
        connectedSince != null &&
        raw.level === 'unknown' &&
        now - connectedSince < CALL_OWN_STATUS_TIMING.unknownGraceMs
      ) {
        consider(connectedSince + CALL_OWN_STATUS_TIMING.unknownGraceMs);
      }
      if (recheckAt != null) {
        timer = setTimeout(evaluate, Math.max(0, recheckAt - now));
      }
    };

    /** The event fires for every participant: only our own new score ends the wait. */
    const onQuality = (_quality: ConnectionQuality, participant?: unknown) => {
      if (participant === room.localParticipant) awaitingScore = false;
      evaluate();
    };
    const onOnline = () => {
      awaitingScore = true;
      connectedSince =
        room.state === ConnectionState.Connected ? Date.now() : null;
      evaluate();
    };
    room.on(RoomEvent.ConnectionQualityChanged, onQuality);
    room.on(RoomEvent.ParticipantConnected, evaluate);
    room.on(RoomEvent.ParticipantDisconnected, evaluate);
    room.on(RoomEvent.ConnectionStateChanged, evaluate);
    const win = typeof window !== 'undefined' ? window : null;
    win?.addEventListener('offline', evaluate);
    win?.addEventListener('online', onOnline);
    evaluate();

    return () => {
      disposed = true;
      if (timer != null) clearTimeout(timer);
      room.off(RoomEvent.ConnectionQualityChanged, onQuality);
      room.off(RoomEvent.ParticipantConnected, evaluate);
      room.off(RoomEvent.ParticipantDisconnected, evaluate);
      room.off(RoomEvent.ConnectionStateChanged, evaluate);
      win?.removeEventListener('offline', evaluate);
      win?.removeEventListener('online', onOnline);
      setState(EMPTY_CALL_CONNECTION_QUALITY);
    };
  }, [room]);

  return state;
}
