'use client';

import { useEffect, type MutableRefObject } from 'react';
import type { SpaceGroupCallState } from '@hypha-platform/core/client';

/**
 * #2857: a call rejoined by itself after it was left Away starts muted. The mark stays until the
 * mic is on, not only until connected: it may rejoin by itself again before anyone unmutes.
 */
export function useResumedAwayUntilUnmuted(
  resumedAwayRoomRef: MutableRefObject<string | null>,
  callState: SpaceGroupCallState,
  isMicrophoneMuted: boolean,
) {
  useEffect(() => {
    /** Out of a call it reads as unmuted. */
    if (callState === 'connected' && !isMicrophoneMuted) {
      resumedAwayRoomRef.current = null;
    }
  }, [callState, isMicrophoneMuted, resumedAwayRoomRef]);
}
