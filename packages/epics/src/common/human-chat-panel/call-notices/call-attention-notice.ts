'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CallNotice } from './call-notice-queue';

export const CALL_NOTICE_ID_ATTENTION = 'attention';

/** One person's place in line, as the notice needs it. */
export interface CallAttentionHand {
  userId: string;
  raisedAt: number;
  away: boolean;
  /** Our own hand, before the server has said when it was raised. */
  pending?: boolean;
}

/**
 * #2857: when the raised-hands notice is up. It announces a new raise by someone who is not Away
 * (and once for hands already up on joining), then stops until the next one or a click on the
 * chip. A raise is one person at one time: the same one sent again (the hourly refresh, a reload,
 * going Away and coming back) is not new, for the whole call. A hand going down never announces;
 * it only updates the list while the notice is still up.
 */
export interface CallAttentionState {
  /** Every raise of this call so far. */
  seen: readonly { userId: string; raisedAt: number; pending?: boolean }[];
  /** The notice is being offered to the queue. */
  announcing: boolean;
}

export const IDLE_CALL_ATTENTION: CallAttentionState = {
  seen: [],
  announcing: false,
};

export function nextCallAttentionState(
  state: CallAttentionState,
  line: readonly CallAttentionHand[],
): CallAttentionState {
  let seen = state.seen;
  let newPresent = false;
  for (const { userId, raisedAt, away, pending } of line) {
    const known = seen.find(
      (entry) =>
        entry.userId === userId &&
        (entry.raisedAt === raisedAt || entry.pending),
    );
    if (!known) {
      seen = [...seen, { userId, raisedAt, pending }];
      if (!away) newPresent = true;
    } else if (known.pending && !pending) {
      /** The server's time for the raise already announced. */
      seen = seen.map((entry) =>
        entry === known ? { userId, raisedAt, pending } : entry,
      );
    }
  }
  /** A raise withdrawn before the server confirmed it: the next one is new. */
  const withdrawn = seen.filter(
    (entry) =>
      entry.pending && !line.some((hand) => hand.userId === entry.userId),
  );
  if (withdrawn.length > 0) {
    seen = seen.filter((entry) => !withdrawn.includes(entry));
  }
  const announcing = line.length > 0 && (state.announcing || newPresent);
  return seen === state.seen && announcing === state.announcing
    ? state
    : { seen, announcing };
}

/** One notice for the whole room, the same for everybody: every name, in order. */
export function buildCallAttentionNotice(
  people: readonly { name: string; away?: boolean }[],
  title: string,
  awaySuffix = '',
): CallNotice | null {
  if (people.length === 0) return null;
  const entries = people.map(({ name, away }, index) => ({
    text: `${index + 1}. ${name}${away ? ` ${awaySuffix}` : ''}`,
    dim: away,
  }));
  return {
    id: CALL_NOTICE_ID_ATTENTION,
    severity: 'attention',
    title,
    detail: entries.map((entry) => entry.text).join(' · '),
    detailParts: entries.flatMap((entry, index) =>
      index === 0 ? [entry] : [{ text: ' · ' }, entry],
    ),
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
  /** Everyone holding a place in line, first raised first. */
  raised: readonly CallAttentionHand[];
  resolveName: (userId: string) => string;
  title: string;
  awaySuffix: string;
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
      ? buildCallAttentionNotice(
          raised.map(({ userId, away }) => ({
            name: input.resolveName(userId),
            away,
          })),
          input.title,
          input.awaySuffix,
        )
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
