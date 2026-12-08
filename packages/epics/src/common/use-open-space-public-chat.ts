'use client';

import { useCallback, useState } from 'react';
import { useMatrix } from '@hypha-platform/core/matrix-context';
import { waitForAcceptedPublicRoomId } from '@hypha-platform/core/public-room-id';

import { useHumanChatPanel } from './human-chat-panel-context';

/** Open a space’s public channel (network connect) — never the member room. */
export function useOpenSpacePublicChat() {
  const { ensurePublicRoom, isMatrixAvailable, isAuthenticated, client } =
    useMatrix();
  const { openCoherenceChat, openHumanChatPanel } = useHumanChatPanel();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openPublicChat = useCallback(
    async (space: {
      slug: string;
      title: string;
      description?: string | null;
      /** `spaces.chatRoomId` — so a misbound public alias can be detached. */
      memberRoomId?: string | null;
    }) => {
      const slug = space.slug.trim();
      if (!slug || opening) return false;
      if (!isMatrixAvailable || !isAuthenticated) {
        setError('matrix');
        return false;
      }
      setOpening(true);
      setError(null);
      try {
        const memberRoomId = space.memberRoomId?.trim() || null;
        const { roomId } = await ensurePublicRoom(slug, memberRoomId);
        const publicRoomId = await waitForAcceptedPublicRoomId({
          roomId,
          memberRoomId,
          readRoomType: () => client?.getRoom(roomId)?.getType() ?? null,
        });
        if (!publicRoomId) {
          throw new Error('Public channel resolved to the space channel');
        }
        openCoherenceChat(
          publicRoomId,
          space.title,
          '',
          space.description ?? null,
          slug,
          { public: true, channel: 'space-public' },
        );
        openHumanChatPanel();
        return true;
      } catch {
        setError('failed');
        return false;
      } finally {
        setOpening(false);
      }
    },
    [
      client,
      ensurePublicRoom,
      isAuthenticated,
      isMatrixAvailable,
      openCoherenceChat,
      openHumanChatPanel,
      opening,
    ],
  );

  return { openPublicChat, opening, error };
}
