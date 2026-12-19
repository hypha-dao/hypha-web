'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { SpaceGroupCallState } from '@hypha-platform/core/client';

/**
 * #2857: Away and the mic and camera. Going Away mutes the mic first. Unmuting and turning the
 * camera on end Away, only when the person does it themselves, so every control of theirs goes
 * through these; device recovery talks to LiveKit directly and must not.
 */
export function useCallAwayControls({
  callState,
  isMicrophoneMuted,
  localAway,
  setAway,
  setRoomMicrophoneMuted,
  setRoomCameraMuted,
}: {
  callState: SpaceGroupCallState;
  isMicrophoneMuted: boolean;
  localAway: boolean;
  setAway: (away: boolean) => void;
  /** Both resolve to whether the request took effect. */
  setRoomMicrophoneMuted: (muted: boolean) => Promise<boolean>;
  setRoomCameraMuted: (muted: boolean) => Promise<boolean>;
}) {
  /** Bumped by each of the person's own unmutes: a going Away still under way gives in. */
  const ownUnmuteRef = useRef(0);
  /** Bumped by each Away or "I'm back" click: an earlier unmute or camera gives in to it. */
  const awayTurnRef = useRef(0);
  /** The person's unmute still under way. */
  const unmutingRef = useRef<Promise<unknown> | null>(null);
  const mutedRef = useRef(isMicrophoneMuted);
  mutedRef.current = isMicrophoneMuted;
  /** Bumped when the call ends: a going Away still muting belongs to the call before. */
  const callEpochRef = useRef(0);
  useEffect(() => {
    if (callState === 'idle' || callState === 'error')
      callEpochRef.current += 1;
  }, [callState]);

  const setMicrophoneMuted = useCallback(
    async (muted: boolean) => {
      if (!muted) ownUnmuteRef.current += 1;
      const turn = awayTurnRef.current;
      const request = setRoomMicrophoneMuted(muted);
      if (!muted) {
        const settled = request.then(
          () => undefined,
          () => undefined,
        );
        unmutingRef.current = settled;
        void settled.then(() => {
          if (unmutingRef.current === settled) unmutingRef.current = null;
        });
      }
      const applied = await request;
      if (!muted && applied && awayTurnRef.current === turn) setAway(false);
    },
    [setAway, setRoomMicrophoneMuted],
  );
  const setCameraMuted = useCallback(
    async (muted: boolean) => {
      if (!muted) ownUnmuteRef.current += 1;
      const turn = awayTurnRef.current;
      const applied = await setRoomCameraMuted(muted);
      if (!muted && applied && awayTurnRef.current === turn) setAway(false);
    },
    [setAway, setRoomCameraMuted],
  );

  /**
   * A mic that won't mute keeps the person here. Checked at the click: a call that drops while
   * muting still ends up Away, sent once it reconnects.
   */
  const goAway = useCallback(async () => {
    if (callState !== 'connected') return;
    const unmutes = ownUnmuteRef.current;
    const epoch = callEpochRef.current;
    const turn = (awayTurnRef.current += 1);
    /** An unmute under way still reads as muted: let it land, then mute. */
    const unmuting = unmutingRef.current;
    if (unmuting) await unmuting;
    if (unmuting || !mutedRef.current) {
      try {
        if (!(await setRoomMicrophoneMuted(true))) return;
      } catch (error) {
        console.warn('[call-status] could not mute, so not going Away', error);
        return;
      }
    }
    if (
      ownUnmuteRef.current === unmutes &&
      callEpochRef.current === epoch &&
      awayTurnRef.current === turn
    ) {
      setAway(true);
    }
  }, [callState, setAway, setRoomMicrophoneMuted]);

  const toggleAway = useCallback(() => {
    if (localAway) {
      awayTurnRef.current += 1;
      setAway(false);
    } else void goAway();
  }, [goAway, localAway, setAway]);

  /** A join turns the mic on by itself: a restored or kept Away mutes it again, once. */
  const muteDueRef = useRef(true);
  useEffect(() => {
    if (callState !== 'connected') {
      muteDueRef.current = true;
      return;
    }
    if (!localAway || !muteDueRef.current) return;
    muteDueRef.current = false;
    void setRoomMicrophoneMuted(true).catch((error: unknown) => {
      console.warn('[call-status] could not mute after rejoining Away', error);
    });
  }, [callState, localAway, setRoomMicrophoneMuted]);

  return { setMicrophoneMuted, setCameraMuted, toggleAway };
}
