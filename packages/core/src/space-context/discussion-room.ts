/**
 * One Compass section has one discussion room across draft, voting and
 * ratification. The section row is canonical; a linked proposal or agreement
 * is only a fallback for records created when those were separate rooms.
 */

export function storedChatRoomId(
  value: string | null | undefined,
): string | null {
  return value?.trim() || null;
}

/**
 * The room members should see for this section. Prefer the section's own id
 * so a leftover proposal-type room cannot hide the draft thread. Fall back to
 * a linked document only when that document is exclusive to this section
 * (one Compass proposal can cover several sections).
 */
export function compassSectionDiscussionRoom({
  sectionChatRoomId,
  proposalChatRoomId,
  ratifiedChatRoomId,
  proposalSectionCount = 1,
  ratifiedSectionCount = 1,
}: {
  sectionChatRoomId?: string | null;
  proposalChatRoomId?: string | null;
  ratifiedChatRoomId?: string | null;
  /** How many live sections currently point at the proposal document. */
  proposalSectionCount?: number;
  /** How many live sections currently point at the ratified agreement. */
  ratifiedSectionCount?: number;
}): string | null {
  const fromSection = storedChatRoomId(sectionChatRoomId);
  if (fromSection) return fromSection;
  if (proposalSectionCount === 1) {
    const fromProposal = storedChatRoomId(proposalChatRoomId);
    if (fromProposal) return fromProposal;
  }
  if (ratifiedSectionCount === 1) {
    return storedChatRoomId(ratifiedChatRoomId);
  }
  return null;
}

export function matchCompassSectionsForProposal<
  T extends {
    proposalDocumentId?: number | null;
    ratifiedDocumentId?: number | null;
  },
>(sections: readonly T[], documentId?: number): T[] {
  if (documentId == null) return [];
  return sections.filter(
    (section) =>
      section.proposalDocumentId === documentId ||
      section.ratifiedDocumentId === documentId,
  );
}

/**
 * Compass overlays share the section Matrix room. Prefer that id over a
 * leftover document room so a second Proposal room cannot hide the draft
 * thread. Until the Compass list has settled, ignore the document room so
 * the overlay cannot lazy-create a duplicate. Once both have settled with
 * no room, resolve empty so one room can be created.
 */
export function compassProposalDiscussionRoom({
  documentChatRoomId,
  documentResolved,
  sectionsLoading,
  sectionChatRoomIds,
}: {
  documentChatRoomId?: string | null;
  documentResolved: boolean;
  sectionsLoading: boolean;
  sectionChatRoomIds: readonly (string | null | undefined)[];
}): { chatRoomId: string | null; chatRoomResolved: boolean } {
  const fromDocument = storedChatRoomId(documentChatRoomId);
  const uniqueSectionRooms = [
    ...new Set(
      sectionChatRoomIds
        .map((id) => storedChatRoomId(id))
        .filter((id): id is string => id != null),
    ),
  ];
  if (uniqueSectionRooms.length === 1) {
    return {
      chatRoomId: uniqueSectionRooms[0] ?? null,
      chatRoomResolved: true,
    };
  }
  if (uniqueSectionRooms.length > 1) {
    const shared = fromDocument
      ? uniqueSectionRooms.find((id) => id === fromDocument)
      : undefined;
    return {
      chatRoomId: shared ?? uniqueSectionRooms[0] ?? null,
      chatRoomResolved: true,
    };
  }
  if (sectionsLoading) {
    return { chatRoomId: null, chatRoomResolved: false };
  }
  return {
    chatRoomId: fromDocument,
    chatRoomResolved: documentResolved,
  };
}

/** Document ids this Compass room may also be stored on. */
export function compassLinkedDocumentIds(section: {
  proposalDocumentId?: number | null;
  ratifiedDocumentId?: number | null;
}): number[] {
  return [
    ...new Set(
      [section.proposalDocumentId, section.ratifiedDocumentId].filter(
        (id): id is number => typeof id === 'number',
      ),
    ),
  ];
}

/**
 * A Compass room belongs to this section, and may also sit on the proposal
 * or ratified agreement that carries the same discussion. Nothing else.
 */
export function isCompassRoomBinding({
  sectionId,
  linkedDocumentIds,
  signalIds,
  sectionIds,
  documentIds,
  elsewhere,
}: {
  sectionId: number;
  linkedDocumentIds: readonly number[];
  signalIds: readonly number[];
  sectionIds: readonly number[];
  documentIds?: readonly number[];
  elsewhere: boolean;
}): boolean {
  if (elsewhere || signalIds.length > 0) return false;
  const extraSections = sectionIds.filter((id) => id !== sectionId);
  if (extraSections.length > 0) return false;
  const allowed = new Set(linkedDocumentIds);
  const docs = documentIds ?? [];
  if (docs.some((id) => !allowed.has(id))) return false;
  return sectionIds.includes(sectionId) || docs.length > 0;
}
