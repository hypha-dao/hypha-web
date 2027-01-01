// @vitest-environment jsdom

import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMentionCandidate } from '../human-chat-panel';

const matrix = vi.hoisted(() => {
  const kick = vi.fn(
    async (_roomId: string, _userId: string, _reason?: string) => undefined,
  );
  const ensureRoomMembers = vi.fn(
    async (
      roomId: string,
      _matrixUserIds: readonly string[],
      options?: { pruneAbsent?: boolean },
    ) => {
      // Mirror production: pruneAbsent is what makes `client.kick` run.
      if (options?.pruneAbsent) {
        await kick(
          roomId,
          '@former:example.org',
          'No longer a member of this space',
        );
      }
      return [];
    },
  );
  const client = {
    getUserId: () => '@me:example.org',
    getRoom: () => null,
    kick,
    on: vi.fn(),
    off: vi.fn(),
  };
  return {
    chatBarMentions: [] as ChatMentionCandidate[][],
    chatBar: null as null | {
      onChange: (value: string) => void;
      onSend: () => Promise<void>;
    },
    kick,
    ensureRoomMembers,
    client,
    joinRoom: vi.fn(async (roomId: string) => roomId),
    getRoomMessages: vi.fn(() => [
      {
        id: '$msg1',
        sender: '@me:example.org',
        content: 'hello',
        msgtype: 'm.text' as const,
        timestamp: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]),
    loadRoomHistory: vi.fn(async () => ({ hasMoreOlder: false })),
    getRoomMembers: vi.fn(async () => []),
    registerRoomListener: vi.fn(),
    unregisterRoomListener: vi.fn(),
    createRoom: vi.fn(),
    sendMessage: vi.fn(),
    editRoomMessage: vi.fn(),
    redactRoomEvent: vi.fn(),
    toggleReaction: vi.fn(),
  };
});

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));

vi.mock('swr', () => ({
  default: () => ({
    data: [
      {
        id: 1,
        name: 'Ada',
        surname: 'Lovelace',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
  }),
}));

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return {
    ...actual,
    useJwt: () => ({ jwt: 'token', isLoadingJwt: false }),
    useMe: () => ({
      person: { id: 99, name: 'Me', surname: 'User', avatarUrl: null },
    }),
    useSpaceBySlug: () => ({ space: undefined }),
    useMatrixUserIdsByPersonIds: () => ({
      personIdToMatrixUserId: { 1: '@ada:example.org' },
      isLoading: false,
    }),
    useMatrix: () => ({
      client: matrix.client,
      createRoom: matrix.createRoom,
      joinRoom: matrix.joinRoom,
      getRoomMessages: matrix.getRoomMessages,
      loadRoomHistory: matrix.loadRoomHistory,
      getRoomMembers: matrix.getRoomMembers,
      registerRoomListener: matrix.registerRoomListener,
      unregisterRoomListener: matrix.unregisterRoomListener,
      sendMessage: matrix.sendMessage,
      ensureRoomMembers: matrix.ensureRoomMembers,
      editRoomMessage: matrix.editRoomMessage,
      redactRoomEvent: matrix.redactRoomEvent,
      toggleReaction: matrix.toggleReaction,
    }),
  };
});

vi.mock('../human-chat-panel', () => ({
  HumanChatPanelChatBar: ({
    mentionCandidates,
    onChange,
    onSend,
  }: {
    mentionCandidates?: ChatMentionCandidate[];
    onChange: (value: string) => void;
    onSend: () => Promise<void>;
  }) => {
    matrix.chatBar = { onChange, onSend };
    matrix.chatBarMentions.push(mentionCandidates ?? []);
    return <div data-testid="chat-bar" />;
  },
  HumanChatPanelMessages: () => <div data-testid="messages" />,
}));

vi.mock('../human-chat-panel/human-chat-panel-typing-indicator', () => ({
  HumanChatPanelTypingIndicator: () => null,
}));

vi.mock('../human-chat-panel/use-chat-room-typing', () => ({
  useChatRoomTyping: () => ({ typingPeers: [], setComposerTyping: vi.fn() }),
}));

import { HYPHA_ROOM_TYPES } from '@hypha-platform/core/client';
import { formatComposerMentionToken } from '../human-chat-panel/human-chat-display-mention';
import { MatrixDiscussionThread } from '../matrix-discussion-thread';
import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../action-capabilities';

function thread() {
  return (
    <MatrixDiscussionThread
      threadKey="proposal-1"
      initialChatRoomId="!proposal:example.org"
      chatRoomResolved
      roomTitle="Proposal discussion"
      roomType={HYPHA_ROOM_TYPES.proposal}
      persistRoomId={async (roomId) => roomId}
      spaceSlug="sandbox"
      agent={{ label: 'AI Agents', skills: [] }}
      agentContext={{ kind: 'proposal', documentSlug: 'proposal-1' }}
      placeholder="Say something"
      connectingLabel="Connecting"
      unavailableLabel="Unavailable"
      logLabel="ProposalDiscussionChat"
    />
  );
}

const lastMentions = () =>
  matrix.chatBarMentions[matrix.chatBarMentions.length - 1] ?? [];

describe('MatrixDiscussionThread agent row', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_BOT_USER_ID', '@hypha-bot:example.org');
    matrix.chatBarMentions.length = 0;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('offers AI Agents where agent replies are on (main app: no provider)', async () => {
    render(thread());
    await waitFor(() => {
      expect(lastMentions().some((c) => c.rowKey === 'agent')).toBe(true);
    });
  });

  it('does not offer AI Agents where the delivery turned agent replies off', async () => {
    const caps: ActionCapabilitiesValue = {
      unsupportedActions: 'hide',
      fullAppOrigin: 'https://app.example',
      pipelineData: true,
      voteLive: true,
      discussion: true,
      agentReplies: false,
    };
    render(
      <ActionCapabilitiesProvider value={caps}>
        {thread()}
      </ActionCapabilitiesProvider>,
    );
    await waitFor(() => {
      expect(matrix.chatBarMentions.length).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(lastMentions().length).toBeGreaterThan(0);
    });
    expect(lastMentions().some((c) => c.rowKey === 'agent')).toBe(false);
    expect(
      lastMentions().some((c) => c.userId === '@hypha-bot:example.org'),
    ).toBe(false);
  });
});

describe('MatrixDiscussionThread mentions', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it.each([
    ['tells the author when a mentioned person was not added', true],
    ['says nothing when everyone mentioned was added', false],
  ])('%s', async (_name, refused) => {
    render(thread());
    await waitFor(() => {
      expect(lastMentions().some((c) => c.userId === '@ada:example.org')).toBe(
        true,
      );
      expect(matrix.ensureRoomMembers).toHaveBeenCalled();
    });
    matrix.ensureRoomMembers.mockClear();
    if (refused) {
      matrix.ensureRoomMembers.mockResolvedValueOnce([
        '@ada:example.org',
      ] as never);
    }
    const ada = lastMentions().find((c) => c.userId === '@ada:example.org')!;
    act(() =>
      matrix.chatBar!.onChange(
        `${formatComposerMentionToken(ada.displayLabel)}can you check?`,
      ),
    );
    await act(() => matrix.chatBar!.onSend());

    expect(matrix.ensureRoomMembers).toHaveBeenCalledWith(
      '!proposal:example.org',
      ['@ada:example.org'],
    );
    expect(screen.queryByText('discussionMentionNotNotified') !== null).toBe(
      refused,
    );
  });
});

describe('MatrixDiscussionThread presence reads', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  /**
   * The thread shows no presence. Reading it costs one Matrix request per
   * room member, so it must not happen on open or on each incoming message.
   */
  it("does not read every member's presence on open or on an incoming message", async () => {
    render(thread());
    await waitFor(() => {
      expect(matrix.loadRoomHistory).toHaveBeenCalled();
      expect(matrix.registerRoomListener).toHaveBeenCalled();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(matrix.getRoomMembers).not.toHaveBeenCalled();

    const onMessage = matrix.registerRoomListener.mock.calls[0]?.[1] as (
      message: unknown,
    ) => Promise<void>;
    await act(async () => {
      await onMessage({
        id: '$incoming-987654321',
        sender: '@me:example.org',
        content: 'a new message',
        msgtype: 'm.text',
        timestamp: new Date('2026-01-01T00:01:00.000Z'),
      });
    });
    expect(matrix.getRoomMembers).not.toHaveBeenCalled();
  });
});

describe('MatrixDiscussionThread membership sync on mount', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('never kicks Matrix members just because the thread mounted', async () => {
    render(
      <MatrixDiscussionThread
        threadKey="proposal-1"
        initialChatRoomId="!proposal:example.org"
        chatRoomResolved
        roomTitle="Proposal discussion"
        roomType={HYPHA_ROOM_TYPES.proposal}
        persistRoomId={async (roomId) => roomId}
        spaceSlug="sandbox"
        agent={{ label: 'AI Agents', skills: [] }}
        agentContext={{ kind: 'proposal', documentSlug: 'proposal-1' }}
        placeholder="Say something"
        connectingLabel="Connecting"
        unavailableLabel="Unavailable"
        logLabel="ProposalDiscussionChat"
      />,
    );

    await waitFor(() => {
      expect(matrix.ensureRoomMembers).toHaveBeenCalled();
    });

    expect(matrix.kick).not.toHaveBeenCalled();
    for (const [, , options] of matrix.ensureRoomMembers.mock.calls) {
      expect(options?.pruneAbsent).not.toBe(true);
    }
  });

  it('resolves Compass typing names from the space roster, not raw Matrix ids', () => {
    const source = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../matrix-discussion-thread.tsx',
      ),
      'utf8',
    );
    expect(source).toContain('mentionLabelByUserId.get(userId)');
    expect(source).toContain('pickUserVisibleMemberLabel');
    expect(source).toContain("unknownLabel: tChat('unknownMember')");
  });
});
