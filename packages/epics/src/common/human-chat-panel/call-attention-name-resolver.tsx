'use client';

import { useEffect } from 'react';
import type { Room as MatrixRoom } from 'matrix-js-sdk';
import { useCallParticipantName } from './human-chat-panel-call-stage';

/**
 * #2857: resolves the name of one member with a hand up, the same way their tile does (roster,
 * then their Hypha profile), and reports it. Renders nothing. Never reports a Matrix id.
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
  const { text } = useCallParticipantName(
    room,
    userId,
    resolveMemberLabel,
    fallback,
  );
  const trimmed = text.trim();
  const name = !trimmed || trimmed.startsWith('@') ? fallback : trimmed;
  useEffect(() => {
    onName(userId, name);
  }, [name, onName, userId]);
  return null;
}
