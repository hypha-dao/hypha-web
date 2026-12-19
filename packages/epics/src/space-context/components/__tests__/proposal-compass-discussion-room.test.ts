import { describe, expect, it } from 'vitest';
import {
  compassProposalDiscussionRoom,
  matchCompassSectionsForProposal,
  SPACE_CONTEXT_DOCUMENT_LABEL,
} from '@hypha-platform/core/client';
import { isCompassProposalLabel } from '../proposal-compass-discussion';

describe('isCompassProposalLabel', () => {
  it('matches the Space Context document label only', () => {
    expect(isCompassProposalLabel(SPACE_CONTEXT_DOCUMENT_LABEL)).toBe(true);
    expect(isCompassProposalLabel('Quest')).toBe(false);
    expect(isCompassProposalLabel(undefined)).toBe(false);
  });
});

describe('compass overlay room through the proposal lifecycle', () => {
  const section = (over: {
    proposalDocumentId?: number | null;
    ratifiedDocumentId?: number | null;
    chatRoomId?: string | null;
  }) => ({
    proposalDocumentId: over.proposalDocumentId ?? 44,
    ratifiedDocumentId: over.ratifiedDocumentId ?? null,
    chatRoomId: over.chatRoomId ?? '!section:matrix.example',
  });

  it('keeps the draft room when the section is submitted as a proposal', () => {
    const matched = matchCompassSectionsForProposal(
      [section({ proposalDocumentId: 44 })],
      44,
    );
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: '!doc:matrix.example',
        documentResolved: true,
        sectionsLoading: false,
        sectionChatRoomIds: matched.map((item) => item.chatRoomId),
      }),
    ).toEqual({
      chatRoomId: '!section:matrix.example',
      chatRoomResolved: true,
    });
  });

  it('keeps the same room after the proposal is ratified', () => {
    const matched = matchCompassSectionsForProposal(
      [
        section({
          proposalDocumentId: null,
          ratifiedDocumentId: 44,
          chatRoomId: '!section:matrix.example',
        }),
      ],
      44,
    );
    expect(matched).toHaveLength(1);
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: '!section:matrix.example',
        documentResolved: true,
        sectionsLoading: false,
        sectionChatRoomIds: matched.map((item) => item.chatRoomId),
      }).chatRoomId,
    ).toBe('!section:matrix.example');
  });

  it('falls back to a leftover proposal room when the section never stored one', () => {
    expect(
      compassProposalDiscussionRoom({
        documentChatRoomId: '!doc:matrix.example',
        documentResolved: true,
        sectionsLoading: false,
        sectionChatRoomIds: [null],
      }),
    ).toEqual({
      chatRoomId: '!doc:matrix.example',
      chatRoomResolved: true,
    });
  });
});
