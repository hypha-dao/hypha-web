'use client';

import {
  compassProposalDiscussionRoom,
  matchCompassSectionsForProposal,
  POLL,
  SPACE_CONTEXT_DOCUMENT_LABEL,
  type SpaceContextOverview,
  type SpaceContextSectionKey,
  type SpaceContextSectionRecord,
} from '@hypha-platform/core/client';
import { useCallback, useMemo } from 'react';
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
  // The proposal only needs the section's room. While a section is on
  // voting and that room is not known yet, look again at the pace the
  // proposal itself is re-read, then stop: the Compass cards' live poll would
  // hit this endpoint every few seconds for as long as the vote is open.
  const refreshInterval = useCallback(
    (latest: SpaceContextOverview | undefined) =>
      compassProposalRoomPollInterval(latest?.sections ?? [], documentId),
    [documentId],
  );
  const { overview, isLoading, error } = useSpaceContext(
    enabled ? spaceSlug : undefined,
    { refreshInterval },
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

type CompassSectionRoom = {
  status?: string | null;
  proposalDocumentId?: number | null;
  ratifiedDocumentId?: number | null;
  chatRoomId?: string | null;
};

/**
 * How often the proposal overlay re-reads the Compass sections: only while a
 * section is on voting and this proposal's section has no discussion room
 * yet. 0 stops the re-read.
 */
export function compassProposalRoomPollInterval(
  sections: readonly CompassSectionRoom[],
  documentId?: number,
): number {
  const roomKnown = matchCompassSectionsForProposal(sections, documentId).some(
    (section) => Boolean(section.chatRoomId?.trim()),
  );
  if (roomKnown) return 0;
  return sections.some((section) => section.status === 'proposed')
    ? POLL.ACTIVE
    : 0;
}

function uniqueCompassSectionKey(
  sections: readonly Pick<SpaceContextSectionRecord, 'sectionKey'>[],
): SpaceContextSectionKey | null {
  if (sections.length !== 1) return null;
  return sections[0]?.sectionKey ?? null;
}
