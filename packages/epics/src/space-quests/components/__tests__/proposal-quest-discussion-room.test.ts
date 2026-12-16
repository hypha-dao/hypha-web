import { describe, expect, it } from 'vitest';
import {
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
  it('uses the document room when the overlay already has it', () => {
    expect(
      questProposalDiscussionRoom({
        documentChatRoomId: '!doc:example.org',
        documentResolved: true,
        questsLoading: true,
        questChatRoomId: '!quest:example.org',
      }),
    ).toEqual({
      chatRoomId: '!doc:example.org',
      chatRoomResolved: true,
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

  it('resolves empty only after both the document and the quest list have settled', () => {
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
