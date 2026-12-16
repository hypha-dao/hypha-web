'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CallNotice } from './call-notice-queue';

export const CALL_NOTICE_ID_ATTENTION = 'attention';

/**
 * #2857: when the raised-hands notice is up. It announces on a new hand (and once for hands already
 * up on joining), then stops until the next new hand or a click on the chip. A hand going down
 * never announces; it only updates the list while the notice is still up.
 */
export interface CallAttentionState {
  /** Who had a hand up at the last update. */
  seen: readonly string[];
  /** The notice is being offered to the queue. */
  announcing: boolean;
}

export const IDLE_CALL_ATTENTION: CallAttentionState = {
  seen: [],
  announcing: false,
};

export function nextCallAttentionState(
  state: CallAttentionState,
  raised: readonly string[],
): CallAttentionState {
  if (
    state.seen.length === raised.length &&
    state.seen.every((id, index) => id === raised[index])
  ) {
    return state;
  }
  const newHand = raised.some((id) => !state.seen.includes(id));
  return {
    seen: raised,
    announcing: raised.length > 0 && (state.announcing || newHand),
  };
}

/** One notice for the whole room, the same for everybody: every name, in order. */
export function buildCallAttentionNotice(
  names: readonly string[],
  title: string,
): CallNotice | null {
  if (names.length === 0) return null;
  return {
    id: CALL_NOTICE_ID_ATTENTION,
    severity: 'attention',
    title,
    detail: names.map((name, index) => `${index + 1}. ${name}`).join(' · '),
  };
}

/**
 * Feeds the notice queue with the raised-hands notice. `inCall` false forgets everything, so the
 * next call announces again; `connected` false only holds the notice back (a reconnect).
 */
export function useCallAttentionNotice(input: {
  inCall: boolean;
  connected: boolean;
  /** Every raised hand's name is known: the notice waits for it rather than change wording. */
  namesReady: boolean;
  /** User ids with a hand up, first raised first. */
  raised: readonly string[];
  resolveName: (userId: string) => string;
  title: string;
}) {
  const { inCall, connected, raised } = input;
  const [state, setState] = useState(IDLE_CALL_ATTENTION);
  // Adjusted while rendering, so the notice and the chip appear in the same frame.
  const next = !inCall
    ? IDLE_CALL_ATTENTION
    : connected
    ? nextCallAttentionState(state, raised)
    : state;
  if (next !== state) setState(next);

  const notice =
    connected && next.announcing && input.namesReady
      ? buildCallAttentionNotice(raised.map(input.resolveName), input.title)
      : null;

  /** The card left the slot (faded, closed, skipped, replaced). */
  const onGone = useCallback((id: string) => {
    if (id !== CALL_NOTICE_ID_ATTENTION) return;
    setState((current) =>
      current.announcing ? { ...current, announcing: false } : current,
    );
  }, []);
  const announce = useCallback(() => {
    setState((current) =>
      current.announcing ? current : { ...current, announcing: true },
    );
  }, []);

  useEffect(() => {
    if (!inCall) setState(IDLE_CALL_ATTENTION);
  }, [inCall]);

  return { notice, onGone, announce };
}
