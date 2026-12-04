'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallOwnStatusLevel } from '@hypha-platform/core/client';
import type { CallNotice } from './call-notice-queue';
import { CALL_NOTICE_ID_CONNECTION } from './call-surface-notices';

/** The status must stay bad this long before the outage notice shows (D11). */
export const CALL_CONNECTION_NOTICE_AFTER_MS = 3_000;

export interface CallConnectionNoticeText {
  lost: string;
  disconnected: string;
  restored: string;
}

type Phase = 'idle' | 'lost' | 'restored';

/** Which outage card the person closed, so it stays closed (a later change can still show). */
type Closed = 'lost' | 'disconnected' | null;

/**
 * #2862 D11: one notice for a long outage of the own connection, on top of the status icon.
 * `reconnecting` and `lost` count as one bad state (LiveKit flips between its two sub-states while
 * it retries), so the notice does not flicker. It shows once the status has been bad for
 * `CALL_CONNECTION_NOTICE_AFTER_MS` ("Connection lost. Reconnecting…", spinner), is replaced in the
 * same slot by "Reconnected" when the status is good again, and short blips never show. Weak
 * stays icon-only.
 *
 * Returns the notice to feed the queue (or null) and `onExpire`, to call when the queue let the
 * "Reconnected" card fade so the next outage starts clean.
 */
export function useCallConnectionNotice(
  level: CallOwnStatusLevel | null,
  gaveUp: boolean,
  text: CallConnectionNoticeText,
): { notice: CallNotice | null; onExpire: (id: string) => void } {
  const [phase, setPhase] = useState<Phase>('idle');
  const [closed, setClosed] = useState<Closed>(null);
  const bad = level === 'reconnecting' || level === 'lost';

  const none = level === null;
  const good = level === 'good';
  // Depends on "bad" and not on the exact level: a flip between reconnecting and lost keeps the
  // same timer running, so it is one outage.
  useEffect(() => {
    if (none) {
      setPhase('idle');
      setClosed(null);
      return;
    }
    if (bad) {
      const timer = setTimeout(
        () =>
          setPhase((current) => {
            // A new outage after "Reconnected" starts clean.
            if (current !== 'lost') setClosed(null);
            return 'lost';
          }),
        CALL_CONNECTION_NOTICE_AFTER_MS,
      );
      return () => clearTimeout(timer);
    }
    if (good) {
      // "Reconnected" also follows an outage card the person closed.
      setPhase((current) => (current === 'lost' ? 'restored' : 'idle'));
      setClosed(null);
    }
    // `weak` and `unknown` keep the current phase: an outage is over only when it is good.
  }, [none, bad, good]);

  const lostKind: Exclude<Closed, null> = gaveUp ? 'disconnected' : 'lost';
  /**
   * The card left the queue: "Reconnected" faded (back to idle), or the person closed (or
   * skipped) the outage card, which then stays closed for this state of the outage only.
   */
  const onExpire = useCallback(
    (id: string) => {
      if (id !== CALL_NOTICE_ID_CONNECTION) return;
      if (phase === 'lost') setClosed(lostKind);
      else setPhase('idle');
    },
    [phase, lostKind],
  );

  let notice: CallNotice | null = null;
  if (phase === 'lost' && closed !== lostKind) {
    notice = {
      id: CALL_NOTICE_ID_CONNECTION,
      severity: 'error',
      title: gaveUp ? text.disconnected : text.lost,
      busy: !gaveUp,
      urgent: true,
    };
  } else if (phase === 'restored') {
    notice = {
      id: CALL_NOTICE_ID_CONNECTION,
      severity: 'success',
      title: text.restored,
    };
  }
  return { notice, onExpire };
}
