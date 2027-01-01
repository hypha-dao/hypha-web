'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isWithinCallReturnGrace } from './call-return-grace';

/** `1` while the dismissed call is up, then when it ended: it may be back (#3043). */
const DISMISS_PREFIX = 'hypha-call-join-invite-dismissed-';

export function readJoinInviteDismissed(roomId: string | null): boolean {
  if (!roomId?.trim() || typeof window === 'undefined') return false;
  try {
    const saved = window.sessionStorage.getItem(
      `${DISMISS_PREFIX}${roomId.trim()}`,
    );
    return (
      saved === '1' ||
      (saved !== null && isWithinCallReturnGrace(Number(saved)))
    );
  } catch {
    return false;
  }
}

export function persistJoinInviteDismissed(roomId: string | null): void {
  if (!roomId?.trim() || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${DISMISS_PREFIX}${roomId.trim()}`, '1');
  } catch {
    /* ignore */
  }
}

export function clearJoinInviteDismissed(roomId: string | null): void {
  if (!roomId?.trim() || typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${DISMISS_PREFIX}${roomId.trim()}`);
  } catch {
    /* ignore */
  }
}

function markDismissedInviteEnded(roomId: string): void {
  try {
    const key = `${DISMISS_PREFIX}${roomId.trim()}`;
    if (window.sessionStorage.getItem(key) === '1') {
      window.sessionStorage.setItem(key, String(Date.now()));
    }
  } catch {
    /* ignore */
  }
}

export type UseCallJoinInvitationOptions = {
  roomId: string | null;
  showJoinOpportunity: boolean;
};

/** CSH-DISCOVER-1 / §1.2.2 — open once per join-opportunity episode per room. */
export function useCallJoinInvitation({
  roomId,
  showJoinOpportunity,
}: UseCallJoinInvitationOptions) {
  const [open, setOpen] = useState(false);
  const prevOpportunityRef = useRef(false);

  useEffect(() => {
    if (!showJoinOpportunity) {
      if (prevOpportunityRef.current && roomId?.trim()) {
        markDismissedInviteEnded(roomId);
      }
      prevOpportunityRef.current = false;
      setOpen(false);
      return;
    }

    const rose = showJoinOpportunity && !prevOpportunityRef.current;
    prevOpportunityRef.current = true;
    if (!rose || !roomId?.trim()) return;
    if (readJoinInviteDismissed(roomId)) {
      persistJoinInviteDismissed(roomId);
      return;
    }
    clearJoinInviteDismissed(roomId);
    setOpen(true);
  }, [roomId, showJoinOpportunity]);

  const dismiss = useCallback(() => {
    persistJoinInviteDismissed(roomId);
    setOpen(false);
  }, [roomId]);

  return { open, dismiss, setOpen };
}
