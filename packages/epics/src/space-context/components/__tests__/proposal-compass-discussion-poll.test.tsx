// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A Compass proposal's overlay reads the space's Compass sections only to
 * find the section's discussion room. It must not re-read them at the Compass
 * cards' live pace for as long as the vote is open.
 */

type Section = {
  status?: string;
  proposalDocumentId?: number | null;
  ratifiedDocumentId?: number | null;
  chatRoomId?: string | null;
};

const context = vi.hoisted(() => ({
  calls: [] as Array<{
    spaceSlug: string | undefined;
    refreshInterval?: (latest: { sections: Section[] } | undefined) => number;
  }>,
}));

vi.mock('../../hooks/use-space-context', () => ({
  useSpaceContext: (
    spaceSlug: string | undefined,
    options: {
      refreshInterval?: (latest: { sections: Section[] } | undefined) => number;
    } = {},
  ) => {
    context.calls.push({ spaceSlug, refreshInterval: options.refreshInterval });
    return { overview: undefined, isLoading: true, error: undefined };
  },
}));

import { POLL } from '@hypha-platform/core/client';
import {
  compassProposalRoomPollInterval,
  useCompassProposalDiscussionRoom,
} from '../proposal-compass-discussion';

const DOCUMENT_ID = 987_654_321;
const ROOM = '!section:matrix.example';

describe('compassProposalRoomPollInterval', () => {
  it('stops once the section of this proposal has its room', () => {
    expect(
      compassProposalRoomPollInterval(
        [
          {
            status: 'proposed',
            proposalDocumentId: DOCUMENT_ID,
            chatRoomId: ROOM,
          },
        ],
        DOCUMENT_ID,
      ),
    ).toBe(0);
  });

  it('stops for a ratified section that kept its room', () => {
    expect(
      compassProposalRoomPollInterval(
        [
          {
            status: 'ratified',
            ratifiedDocumentId: DOCUMENT_ID,
            chatRoomId: ROOM,
          },
          { status: 'proposed', proposalDocumentId: 5, chatRoomId: null },
        ],
        DOCUMENT_ID,
      ),
    ).toBe(0);
  });

  it('looks again at the proposal pace while the room is not there yet', () => {
    const interval = compassProposalRoomPollInterval(
      [
        {
          status: 'proposed',
          proposalDocumentId: DOCUMENT_ID,
          chatRoomId: '  ',
        },
      ],
      DOCUMENT_ID,
    );
    expect(interval).toBe(POLL.ACTIVE);
    expect(interval).toBeGreaterThan(POLL.LIVE);
  });

  it("does not count another proposal's room as this one's", () => {
    expect(
      compassProposalRoomPollInterval(
        [{ status: 'proposed', proposalDocumentId: 5, chatRoomId: ROOM }],
        DOCUMENT_ID,
      ),
    ).toBe(POLL.ACTIVE);
  });

  it('does not poll when no section is on voting', () => {
    expect(compassProposalRoomPollInterval([], DOCUMENT_ID)).toBe(0);
    expect(
      compassProposalRoomPollInterval(
        [
          {
            status: 'ratified',
            ratifiedDocumentId: DOCUMENT_ID,
            chatRoomId: null,
          },
        ],
        DOCUMENT_ID,
      ),
    ).toBe(0);
  });
});

describe('useCompassProposalDiscussionRoom', () => {
  beforeEach(() => {
    context.calls.length = 0;
  });
  afterEach(() => {
    cleanup();
  });

  const lastCall = () => context.calls[context.calls.length - 1]!;

  it('reads the sections with its own pace, not the Compass cards live poll', () => {
    renderHook(() =>
      useCompassProposalDiscussionRoom({
        enabled: true,
        spaceSlug: 'sandbox',
        documentId: DOCUMENT_ID,
        documentChatRoomId: null,
        documentResolved: true,
      }),
    );

    const { spaceSlug, refreshInterval } = lastCall();
    expect(spaceSlug).toBe('sandbox');
    expect(refreshInterval).toBeTypeOf('function');
    expect(
      refreshInterval!({
        sections: [
          {
            status: 'proposed',
            proposalDocumentId: DOCUMENT_ID,
            chatRoomId: ROOM,
          },
        ],
      }),
    ).toBe(0);
    expect(
      refreshInterval!({
        sections: [
          {
            status: 'proposed',
            proposalDocumentId: DOCUMENT_ID,
            chatRoomId: null,
          },
        ],
      }),
    ).toBe(POLL.ACTIVE);
    expect(refreshInterval!(undefined)).toBe(0);
  });

  it('does not read the sections for a proposal that is not a Compass one', () => {
    renderHook(() =>
      useCompassProposalDiscussionRoom({
        enabled: false,
        spaceSlug: 'sandbox',
        documentId: DOCUMENT_ID,
        documentChatRoomId: ROOM,
        documentResolved: true,
      }),
    );
    expect(lastCall().spaceSlug).toBeUndefined();
  });
});
