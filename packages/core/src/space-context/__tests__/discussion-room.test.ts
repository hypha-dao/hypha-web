import { describe, expect, it } from 'vitest';
import {
  compassLinkedDocumentIds,
  compassProposalDiscussionRoom,
  compassSectionDiscussionRoom,
  isCompassRoomBinding,
  matchCompassSectionsForProposal,
  storedChatRoomId,
} from '../discussion-room';

const ROOM = '!section:matrix.example';
const DOC = '!doc:matrix.example';
const OTHER = '!other:matrix.example';

describe('storedChatRoomId', () => {
  it('trims and treats blank as none', () => {
    expect(storedChatRoomId(`  ${ROOM}  `)).toBe(ROOM);
    expect(storedChatRoomId('   ')).toBeNull();
    expect(storedChatRoomId(null)).toBeNull();
  });
});

describe('compassSectionDiscussionRoom', () => {
  it('prefers the section room over a leftover document room', () => {
    expect(
      compassSectionDiscussionRoom({
        sectionChatRoomId: ROOM,
        proposalChatRoomId: DOC,
        ratifiedChatRoomId: OTHER,
      }),
    ).toBe(ROOM);
  });

  it('falls back to an exclusive proposal room when the section has none', () => {
    expect(
      compassSectionDiscussionRoom({
        sectionChatRoomId: null,
        proposalChatRoomId: DOC,
        proposalSectionCount: 1,
      }),
    ).toBe(DOC);
  });

  it('falls back to an exclusive ratified room after the proposal link is cleared', () => {
    expect(
      compassSectionDiscussionRoom({
        sectionChatRoomId: '  ',
        proposalChatRoomId: null,
        ratifiedChatRoomId: DOC,
        ratifiedSectionCount: 1,
      }),
    ).toBe(DOC);
  });

  it('does not share a multi-section proposal room across those sections', () => {
    expect(
      compassSectionDiscussionRoom({
        sectionChatRoomId: null,
        proposalChatRoomId: DOC,
        proposalSectionCount: 2,
        ratifiedChatRoomId: OTHER,
        ratifiedSectionCount: 2,
      }),
    ).toBeNull();
  });
});

describe('matchCompassSectionsForProposal', () => {
  it('matches the live proposal link and the ratified agreement', () => {
    const sections = [
      { proposalDocumentId: 44, ratifiedDocumentId: null },
      { proposalDocumentId: null, ratifiedDocumentId: 44 },
      { proposalDocumentId: 9, ratifiedDocumentId: 8 },
    ];
    expect(matchCompassSectionsForProposal(sections, 44)).toHaveLength(2);
    expect(matchCompassSectionsForProposal(sections, 99)).toEqual([]);
    expect(matchCompassSectionsForProposal(sections)).toEqual([]);
  });
});

describe('compassProposalDiscussionRoom', () => {
  it('prefers the section room over a leftover document room', () => {
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: DOC,
        documentResolved: true,
        sectionsLoading: true,
        sectionChatRoomIds: [ROOM],
      }),
    ).toEqual({ chatRoomId: ROOM, chatRoomResolved: true });
  });

  it('ignores the document room until the Compass list has settled', () => {
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: DOC,
        documentResolved: true,
        sectionsLoading: true,
        sectionChatRoomIds: [null],
      }),
    ).toEqual({ chatRoomId: null, chatRoomResolved: false });
  });

  it('falls back to the document room after the list settles without a section room', () => {
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: DOC,
        documentResolved: true,
        sectionsLoading: false,
        sectionChatRoomIds: [null],
      }),
    ).toEqual({ chatRoomId: DOC, chatRoomResolved: true });
  });

  it('uses a shared leftover document room when several sections have distinct rooms', () => {
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: DOC,
        documentResolved: true,
        sectionsLoading: false,
        sectionChatRoomIds: [ROOM, DOC],
      }),
    ).toEqual({ chatRoomId: DOC, chatRoomResolved: true });
  });

  it('resolves empty after the document and Compass list have settled so one room can be created', () => {
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: '  ',
        documentResolved: true,
        sectionsLoading: false,
        sectionChatRoomIds: [],
      }),
    ).toEqual({ chatRoomId: null, chatRoomResolved: true });
  });
});

describe('isCompassRoomBinding', () => {
  const allowed = {
    sectionId: 42,
    linkedDocumentIds: [44],
    signalIds: [] as number[],
    sectionIds: [42],
    documentIds: [] as number[],
    elsewhere: false,
  };

  it('accepts the section alone, and the same room also stored on its proposal', () => {
    expect(isCompassRoomBinding(allowed)).toBe(true);
    expect(isCompassRoomBinding({ ...allowed, documentIds: [44] })).toBe(true);
  });

  it('accepts a leftover proposal room that is not yet stored on the section', () => {
    expect(
      isCompassRoomBinding({
        ...allowed,
        sectionIds: [],
        documentIds: [44],
      }),
    ).toBe(true);
  });

  it('refuses a room of another section, a signal, an unrelated document, or a space', () => {
    expect(isCompassRoomBinding({ ...allowed, sectionIds: [99] })).toBe(false);
    expect(isCompassRoomBinding({ ...allowed, sectionIds: [42, 99] })).toBe(
      false,
    );
    expect(isCompassRoomBinding({ ...allowed, signalIds: [1] })).toBe(false);
    expect(isCompassRoomBinding({ ...allowed, documentIds: [77] })).toBe(false);
    expect(isCompassRoomBinding({ ...allowed, elsewhere: true })).toBe(false);
    expect(
      isCompassRoomBinding({
        ...allowed,
        sectionIds: [],
        documentIds: [],
      }),
    ).toBe(false);
  });
});

describe('compassLinkedDocumentIds', () => {
  it('dedupes the live proposal and the ratified agreement', () => {
    expect(
      compassLinkedDocumentIds({
        proposalDocumentId: 44,
        ratifiedDocumentId: 44,
      }),
    ).toEqual([44]);
    expect(
      compassLinkedDocumentIds({
        proposalDocumentId: 12,
        ratifiedDocumentId: 44,
      }),
    ).toEqual([12, 44]);
  });
});
