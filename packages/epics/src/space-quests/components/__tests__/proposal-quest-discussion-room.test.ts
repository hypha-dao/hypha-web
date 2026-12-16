import { describe, expect, it } from 'vitest';
import {
  isEmbeddedQuestPending,
  matchQuestForProposal,
  questProposalDiscussionRoom,
} from '../proposal-quest-data';

const quest = (over: {
  slug?: string;
  proposalDocumentId?: number | null;
  chatRoomId?: string | null;
}) => ({
  slug: over.slug ?? 'garden',
  proposalDocumentId:
    over.proposalDocumentId === undefined ? 44 : over.proposalDocumentId,
  chatRoomId: over.chatRoomId ?? '!quest:example.org',
});

describe('questProposalDiscussionRoom', () => {
  it('prefers the quest room over a leftover document room', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: '!doc:example.org',
        documentResolved: true,
        questsLoading: true,
        questChatRoomId: '!quest:example.org',
      }),
    ).toEqual({
      chatRoomId: '!quest:example.org',
      chatRoomResolved: true,
    });
  });

  it('ignores the document room until the quest list has settled', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: '!doc:example.org',
        documentResolved: true,
        questsLoading: true,
        questChatRoomId: null,
      }),
    ).toEqual({
      chatRoomId: null,
      chatRoomResolved: false,
    });
  });

  it('passes the quest room while the document cache is still empty', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: null,
        documentResolved: true,
        questsLoading: false,
        questChatRoomId: '!quest:example.org',
      }),
    ).toEqual({
      chatRoomId: '!quest:example.org',
      chatRoomResolved: true,
    });
  });

  it('falls back to the document room after the quest list settles without one', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: '!doc:example.org',
        documentResolved: true,
        questsLoading: false,
        questChatRoomId: null,
      }),
    ).toEqual({
      chatRoomId: '!doc:example.org',
      chatRoomResolved: true,
    });
  });

  it('does not resolve an empty room while the quest list is still loading', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: null,
        documentResolved: true,
        questsLoading: true,
        questChatRoomId: null,
      }),
    ).toEqual({
      chatRoomId: null,
      chatRoomResolved: false,
    });
  });

  it('resolves empty after the document and quest list have settled so one room can be created', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: '  ',
        documentResolved: true,
        questsLoading: false,
        questChatRoomId: null,
      }),
    ).toEqual({
      chatRoomId: null,
      chatRoomResolved: true,
    });
  });

  it('does not use a leftover document room while the embedded quest is still missing from the list', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: '!doc:example.org',
        documentResolved: true,
        questsLoading: false,
        questChatRoomId: null,
        embeddedQuestPending: true,
      }),
    ).toEqual({
      chatRoomId: null,
      chatRoomResolved: false,
    });
  });
});

describe('matchQuestForProposal', () => {
  it('prefers the quest linked to this document', () => {
    expect(
      matchQuestForProposal(
        [
          quest({ slug: 'other', proposalDocumentId: 9 }),
          quest({ slug: 'garden', proposalDocumentId: 44 }),
        ],
        44,
        'other',
      )?.slug,
    ).toBe('garden');
  });

  it('falls back to an unlinked embedded slug', () => {
    expect(
      matchQuestForProposal(
        [quest({ slug: 'garden', proposalDocumentId: null })],
        99,
        'garden',
      )?.slug,
    ).toBe('garden');
  });
});

describe('isEmbeddedQuestPending', () => {
  it('waits until the overview has settled once when the slug has not matched', () => {
    expect(
      isEmbeddedQuestPending({
        questSlug: 'garden',
        matched: false,
        overviewSettledOnce: false,
      }),
    ).toBe(true);
  });

  it('does not wait again after the overview has settled once', () => {
    expect(
      isEmbeddedQuestPending({
        questSlug: 'garden',
        matched: false,
        overviewSettledOnce: true,
      }),
    ).toBe(false);
  });
});
