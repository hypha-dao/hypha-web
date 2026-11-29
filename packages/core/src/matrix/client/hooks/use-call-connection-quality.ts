'use client';

import { useEffect, useState } from 'react';
import { type Room as LiveKitRoom, RoomEvent } from 'livekit-client';
import {
  advanceCallConnectionLevels,
  callConnectionQualityStateFromTracks,
  type CallConnectionLevelTrack,
  type CallConnectionQualityState,
  EMPTY_CALL_CONNECTION_QUALITY,
  readRawCallConnectionLevels,
  sameCallConnectionQualityState,
} from './call-connection-quality';

/**
 * #2799: debounced connection quality of the local member and of every remote participant, from
 * LiveKit's server-side scores (`RoomEvent.ConnectionQualityChanged`, covers local and remote).
 * Remote levels are keyed by participant sid, which is the `deviceId` of the call feeds the stage
 * renders, so each device's tile gets its own level.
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
      const nextState = callConnectionQualityStateFromTracks(tracks);
      setState((prev) =>
        sameCallConnectionQualityState(prev, nextState) ? prev : nextState,
      );
      if (next.recheckAt != null) {
        timer = setTimeout(evaluate, Math.max(0, next.recheckAt - now));
      }
    };

    room.on(RoomEvent.ConnectionQualityChanged, evaluate);
    room.on(RoomEvent.ParticipantConnected, evaluate);
    room.on(RoomEvent.ParticipantDisconnected, evaluate);
    room.on(RoomEvent.ConnectionStateChanged, evaluate);
    evaluate();

    return () => {
      disposed = true;
      if (timer != null) clearTimeout(timer);
      room.off(RoomEvent.ConnectionQualityChanged, evaluate);
      room.off(RoomEvent.ParticipantConnected, evaluate);
      room.off(RoomEvent.ParticipantDisconnected, evaluate);
      room.off(RoomEvent.ConnectionStateChanged, evaluate);
      setState(EMPTY_CALL_CONNECTION_QUALITY);
    };
  }, [room]);

  return state;
}
