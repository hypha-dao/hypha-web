'use client';

import { useEffect, useRef } from 'react';
import type { SpaceGroupCallState } from '@hypha-platform/core/client';

/**
 * #2857: your own hand lowers itself when you *become* the main speaker, you are not Away, and
 * nobody else who is present has a hand up.
 */

/** With no speaker before, the call adopts the first one at once: a cough must not count. */
export const CALL_AUTO_LOWER_FIRST_SPEAKER_MS = 900;

export type CallAutoLowerState = {
  callState: SpaceGroupCallState;
  handRaised: boolean;
  away: boolean;
  /** Someone else holds a place in line and is not Away. */
  othersPresent: boolean;
};

export function shouldAutoLowerHand({
  callState,
  handRaised,
  away,
  othersPresent,
}: CallAutoLowerState): boolean {
  return callState === 'connected' && handRaised && !away && !othersPresent;
}

export function useCallAutoLower({
  activeSpeakerKey,
  currentUserId,
  lower,
  ...state
}: CallAutoLowerState & {
  /** The main speaker's user id, debounced by the call. */
  activeSpeakerKey: string | null;
  currentUserId: string | null;
  lower: () => void;
}) {
  const latest = useRef({ state, lower });
  latest.current = { state, lower };
  const previousRef = useRef(activeSpeakerKey);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = activeSpeakerKey;
    if (!currentUserId || activeSpeakerKey !== currentUserId) return;
    const lowerIfDue = () => {
      if (shouldAutoLowerHand(latest.current.state)) latest.current.lower();
    };
    if (previous === null) {
      /** The cleanup drops it if someone else takes over first. */
      const timer = window.setTimeout(
        lowerIfDue,
        CALL_AUTO_LOWER_FIRST_SPEAKER_MS,
      );
      return () => window.clearTimeout(timer);
    }
    if (previous !== activeSpeakerKey) lowerIfDue();
    return undefined;
  }, [activeSpeakerKey, currentUserId]);
}
