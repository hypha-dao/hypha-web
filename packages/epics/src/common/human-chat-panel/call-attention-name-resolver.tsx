'use client';

import { useEffect, useState } from 'react';
import type { Room as MatrixRoom } from 'matrix-js-sdk';
import { CALL_PARTICIPANT_PROFILE_TIMEOUT_MS } from './call-participant-display-name';
import { useCallParticipantName } from './human-chat-panel-call-stage';

/**
 * #2857: resolves the name of one member with a hand up, the same way their tile does (roster,
 * then their Hypha profile), and reports it once the profile lookup settles (or after the tiles'
 * own timeout), so the notice never shows a placeholder that then swaps. Renders nothing. Never
 * reports a Matrix id.
 */
export function CallAttentionNameResolver({
  room,
  userId,
  resolveMemberLabel,
  fallback,
  onName,
}: {
  room: MatrixRoom | null;
  userId: string;
  resolveMemberLabel: (userId: string | undefined) => string;
  fallback: string;
  onName: (userId: string, name: string) => void;
}) {
  const { text, resolving } = useCallParticipantName(
    room,
    userId,
    resolveMemberLabel,
    fallback,
  );
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (!resolving) return;
    const timer = window.setTimeout(
      () => setTimedOut(true),
      CALL_PARTICIPANT_PROFILE_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [resolving]);
  const trimmed = text.trim();
  const name = !trimmed || trimmed.startsWith('@') ? fallback : trimmed;
  const settled = !resolving || timedOut;
  useEffect(() => {
    if (settled) onName(userId, name);
  }, [name, onName, settled, userId]);
  return null;
}
