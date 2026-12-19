'use client';

import {
  compassProposalDiscussionRoom,
  matchCompassSectionsForProposal,
  SPACE_CONTEXT_DOCUMENT_LABEL,
  type SpaceContextSectionKey,
  type SpaceContextSectionRecord,
} from '@hypha-platform/core/client';
import { useMemo } from 'react';
import { useSpaceContext } from '../hooks/use-space-context';

export function isCompassProposalLabel(label?: string): boolean {
  return label === SPACE_CONTEXT_DOCUMENT_LABEL;
}

export function useCompassProposalDiscussionRoom({
  enabled,
  spaceSlug,
  documentId,
  documentChatRoomId,
  documentResolved = false,
}: {
  enabled: boolean;
  spaceSlug: string;
  documentId?: number;
  documentChatRoomId?: string | null;
  documentResolved?: boolean;
}): {
  chatRoomId: string | null;
  chatRoomResolved: boolean;
  sectionKey: SpaceContextSectionKey | null;
} {
  const { overview, isLoading, error } = useSpaceContext(
    enabled ? spaceSlug : undefined,
  );
  const matched = useMemo(
    () =>
      enabled
        ? matchCompassSectionsForProposal(overview?.sections ?? [], documentId)
        : [],
    [documentId, enabled, overview?.sections],
  );
  const listSettling = isLoading || (!overview && !error);
  if (!enabled) {
    const chatRoomId = documentChatRoomId?.trim() || null;
    return { chatRoomId, chatRoomResolved: documentResolved, sectionKey: null };
  }
  const discussion = compassProposalDiscussionRoom({
    documentChatRoomId,
    documentResolved,
    sectionsLoading: listSettling,
    sectionChatRoomIds: matched.map((section) => section.chatRoomId),
  });
  return {
    ...discussion,
    sectionKey: uniqueCompassSectionKey(matched),
  };
}

function uniqueCompassSectionKey(
  sections: readonly Pick<SpaceContextSectionRecord, 'sectionKey'>[],
): SpaceContextSectionKey | null {
  if (sections.length !== 1) return null;
  return sections[0]?.sectionKey ?? null;
}
