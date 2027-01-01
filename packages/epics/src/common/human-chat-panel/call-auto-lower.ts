'use client';

import { useEffect, useRef } from 'react';
import type { SpaceGroupCallState } from '@hypha-platform/core/client';

/**
 * #2857: your own hand lowers itself when you *become* the main speaker, you are not Away, and
 * nobody else who is present has a hand up.
 */

/**
 * With no speaker before, the call adopts the first one at once and keeps them through silence:
 * a cough must not count, so they have to be heard for this long.
 */
export const CALL_AUTO_LOWER_FIRST_SPEAKER_MS = 900;
const CHECK_MS = 300;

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
  isSpeakingNow,
  lineKnown,
  someoneMayReturn = () => false,
  lower,
  ...state
}: CallAutoLowerState & {
  /** The main speaker's user id, debounced by the call. */
  activeSpeakerKey: string | null;
  currentUserId: string | null;
  /** Heard right now; the main speaker key alone stays through silence. */
  isSpeakingNow: (userId: string) => boolean;
  /** Everyone's hands were read: until then, nobody else having one is a guess. */
  lineKnown: boolean;
  /** Someone just dropped out with a place in line: the decision waits until they had time to be back. */
  someoneMayReturn?: () => boolean;
  lower: () => void;
}) {
  const now = { state, lower, isSpeakingNow, lineKnown, someoneMayReturn };
  const latest = useRef(now);
  latest.current = now;
  /** Counts raises, so a wait only ever lowers the hand it started with. */
  const raiseRef = useRef({ up: false, count: 0 });
  if (raiseRef.current.up !== state.handRaised) {
    raiseRef.current = {
      up: state.handRaised,
      count: raiseRef.current.count + (state.handRaised ? 1 : 0),
    };
  }
  const previousRef = useRef(activeSpeakerKey);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = activeSpeakerKey;
    if (!currentUserId || activeSpeakerKey !== currentUserId) return;
    if (previous === activeSpeakerKey) return;
    /** A hand raised while already the main speaker stays. */
    if (!raiseRef.current.up) return;
    const raise = raiseRef.current.count;
    let heardMs = previous === null ? 0 : CALL_AUTO_LOWER_FIRST_SPEAKER_MS;
    let timer: number | undefined;
    const check = () => {
      const now = latest.current;
      if (!raiseRef.current.up || raiseRef.current.count !== raise) return;
      if (heardMs < CALL_AUTO_LOWER_FIRST_SPEAKER_MS) {
        heardMs = now.isSpeakingNow(currentUserId) ? heardMs + CHECK_MS : 0;
      }
      if (
        heardMs < CALL_AUTO_LOWER_FIRST_SPEAKER_MS ||
        !now.lineKnown ||
        (shouldAutoLowerHand(now.state) && now.someoneMayReturn())
      ) {
        timer = window.setTimeout(check, CHECK_MS);
        return;
      }
      if (shouldAutoLowerHand(now.state)) now.lower();
    };
    if (previous === null) timer = window.setTimeout(check, CHECK_MS);
    else check();
    /** Someone else taking over ends the wait. */
    return () => window.clearTimeout(timer);
  }, [activeSpeakerKey, currentUserId]);
}
