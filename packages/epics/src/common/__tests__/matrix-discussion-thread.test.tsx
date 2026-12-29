// @vitest-environment jsdom

import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMentionCandidate } from '../human-chat-panel';

const matrix = vi.hoisted(() => {
  const syncedRoom = (roomId: string) => ({
    roomId,
    getJoinedMembers: () => [],
    getMember: () => null,
    findEventById: () => undefined,
    on: () => undefined,
    off: () => undefined,
  });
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
    // A room sync has already delivered, unless a test says otherwise.
    getRoom: vi.fn((roomId: string): unknown => syncedRoom(roomId)),
    kick,
    on: vi.fn(),
    off: vi.fn(),
  };
  return {
    syncedRoom,
    chatBarMentions: [] as ChatMentionCandidate[][],
    chatBar: null as null | {
      value: string;
      replyPreview?: unknown;
      editPreview?: unknown;
      onChange: (value: string) => void;
      onSend: () => Promise<void>;
    },
    messageList: null as null | {
      onReply: (messageId: string) => void;
      onEditMessage: (messageId: string) => void;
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
    value,
    replyPreview,
    editPreview,
    onChange,
    onSend,
  }: {
    mentionCandidates?: ChatMentionCandidate[];
    value: string;
    replyPreview?: unknown;
    editPreview?: unknown;
    onChange: (value: string) => void;
    onSend: () => Promise<void>;
  }) => {
    matrix.chatBar = { value, replyPreview, editPreview, onChange, onSend };
    matrix.chatBarMentions.push(mentionCandidates ?? []);
    return <div data-testid="chat-bar" />;
  },
  HumanChatPanelMessages: (props: {
    onReply: (messageId: string) => void;
    onEditMessage: (messageId: string) => void;
  }) => {
    matrix.messageList = props;
    return <div data-testid="messages" />;
  },
}));

vi.mock('../human-chat-panel/human-chat-panel-typing-indicator', () => ({
  HumanChatPanelTypingIndicator: () => null,
}));

vi.mock('../human-chat-panel/use-chat-room-typing', () => ({
  useChatRoomTyping: () => ({ typingPeers: [], setComposerTyping: vi.fn() }),
}));

import {
  HYPHA_ROOM_TYPES,
  MatrixRoomMembersOnlyError,
} from '@hypha-platform/core/client';
import { formatComposerMentionToken } from '../human-chat-panel/human-chat-display-mention';
import { MatrixDiscussionThread } from '../matrix-discussion-thread';
import {
  ROOM_OPEN_RETRY_DELAYS_MS,
  ROOM_SYNC_TIMEOUT_MS,
} from '../open-matrix-room';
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

describe('MatrixDiscussionThread opening', () => {
  const ROOM = '!proposal:example.org';
  const persistRoomId = vi.fn(async (roomId: string) => roomId);
  const tries = ROOM_OPEN_RETRY_DELAYS_MS.length + 1;

  const proposalThread = (
    initialChatRoomId: string | null,
    threadKey = 'proposal-1',
  ) => (
    <MatrixDiscussionThread
      threadKey={threadKey}
      initialChatRoomId={initialChatRoomId}
      chatRoomResolved
      roomTitle="Proposal discussion"
      roomType={HYPHA_ROOM_TYPES.proposal}
      persistRoomId={persistRoomId}
      spaceSlug="sandbox"
      agent={{ label: 'AI Agents', skills: [] }}
      agentContext={{ kind: 'proposal', documentSlug: 'proposal-1' }}
      placeholder="Say something"
      connectingLabel="Connecting"
      unavailableLabel="Unavailable"
      logLabel="ProposalDiscussionChat"
    />
  );
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const messagesOf = (roomId: string) => {
    // As the provider: reading a room the client does not have throws.
    if (!matrix.client.getRoom(roomId)) throw new Error('Room not found');
    return [
      {
        id: '$msg1',
        sender: '@me:example.org',
        content: 'hello',
        msgtype: 'm.text' as const,
        timestamp: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    matrix.getRoomMessages.mockImplementation(messagesOf as never);
    matrix.createRoom.mockResolvedValue({ roomId: '!new:example.org' });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    matrix.client.getRoom.mockImplementation(matrix.syncedRoom);
    matrix.joinRoom.mockImplementation(async (roomId: string) => roomId);
    matrix.createRoom.mockReset();
  });

  it('waits for the first sync to deliver the stored room', async () => {
    matrix.client.getRoom.mockReturnValue(null);
    render(proposalThread(ROOM));

    await advance(ROOM_SYNC_TIMEOUT_MS / 2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(matrix.registerRoomListener).not.toHaveBeenCalled();

    matrix.client.getRoom.mockImplementation(matrix.syncedRoom);
    await advance(1000);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(matrix.registerRoomListener).toHaveBeenCalledTimes(1);
    expect(matrix.getRoomMessages).toHaveBeenCalledWith(ROOM);
    expect(matrix.joinRoom).toHaveBeenCalledTimes(1);
  });

  it('retries a join that failed once', async () => {
    matrix.joinRoom.mockRejectedValueOnce(new Error('timeout'));
    render(proposalThread(ROOM));
    await advance(ROOM_OPEN_RETRY_DELAYS_MS[0]);

    expect(matrix.joinRoom).toHaveBeenCalledTimes(2);
    expect(matrix.registerRoomListener).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the error once every try failed, and logs it', async () => {
    const failure = new Error('homeserver down');
    matrix.joinRoom.mockRejectedValue(failure);
    render(proposalThread(ROOM));
    await advance(60_000);

    expect(matrix.joinRoom).toHaveBeenCalledTimes(tries);
    expect(screen.getByRole('alert').textContent).toBe('Unavailable');
    expect(console.warn).toHaveBeenCalledWith(
      '[ProposalDiscussionChat] join failed',
      failure,
    );
  });

  it('does not ask again when the room is for members only', async () => {
    matrix.joinRoom.mockRejectedValue(new MatrixRoomMembersOnlyError());
    render(proposalThread(ROOM));
    await advance(60_000);

    expect(matrix.joinRoom).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toBe('membersOnlyRoom');
  });

  it('stops retrying after the panel closes', async () => {
    matrix.joinRoom.mockRejectedValue(new Error('timeout'));
    const { unmount } = render(proposalThread(ROOM));
    await advance(0);
    unmount();
    await advance(60_000);

    expect(matrix.joinRoom).toHaveBeenCalledTimes(1);
  });

  it('retries a failed create, then stores and opens that one room', async () => {
    matrix.createRoom.mockRejectedValueOnce(new Error('Failed to create room'));
    render(proposalThread(null));
    await advance(ROOM_OPEN_RETRY_DELAYS_MS[0]);

    expect(matrix.createRoom).toHaveBeenCalledTimes(2);
    expect(persistRoomId).toHaveBeenCalledWith('!new:example.org');
    expect(matrix.registerRoomListener.mock.calls[0]?.[0]).toBe(
      '!new:example.org',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stores a new room at once and makes no other while its join fails', async () => {
    matrix.joinRoom.mockRejectedValueOnce(new Error('timeout'));
    render(proposalThread(null));
    await advance(0);
    expect(persistRoomId).toHaveBeenCalledWith('!new:example.org');

    await advance(ROOM_OPEN_RETRY_DELAYS_MS[0]);
    expect(matrix.createRoom).toHaveBeenCalledTimes(1);
    expect(matrix.registerRoomListener).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens the room another member stored instead of creating again', async () => {
    matrix.createRoom.mockRejectedValue(new Error('Failed to create room'));
    const { rerender } = render(proposalThread(null));
    await advance(0);
    rerender(proposalThread(ROOM));
    await advance(60_000);

    expect(matrix.createRoom).toHaveBeenCalledTimes(1);
    expect(matrix.registerRoomListener.mock.calls[0]?.[0]).toBe(ROOM);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops an earlier error when the stored room arrives', async () => {
    matrix.createRoom.mockRejectedValue(new Error('Failed to create room'));
    const { rerender } = render(proposalThread(null));
    await advance(60_000);
    expect(screen.getByRole('alert').textContent).toBe('Unavailable');

    rerender(proposalThread(ROOM));
    await advance(0);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(matrix.registerRoomListener.mock.calls[0]?.[0]).toBe(ROOM);
  });

  describe('sending while the active room is replaced', () => {
    const NEW_ROOM = '!new:example.org';
    const synced = new Set<string>();
    const startSend = async (text: string) => {
      act(() => matrix.chatBar!.onChange(text));
      // Not awaited: the send is waiting for sync.
      await act(async () => {
        void matrix.chatBar!.onSend();
      });
    };

    beforeEach(() => {
      synced.clear();
      matrix.client.getRoom.mockImplementation((roomId: string) =>
        synced.has(roomId) ? matrix.syncedRoom(roomId) : null,
      );
    });

    it('sends to the room that was stored, not to the discarded one', async () => {
      let keep!: (roomId: string) => void;
      persistRoomId.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            keep = resolve;
          }),
      );
      render(proposalThread(null));
      await advance(0);
      expect(persistRoomId).toHaveBeenCalledWith(NEW_ROOM);

      await startSend('my message');
      await advance(500);
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      await act(async () => keep(ROOM));
      synced.add(NEW_ROOM);
      await advance(500);
      // The discarded room is readable now, the stored one is not yet.
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      synced.add(ROOM);
      await advance(1000);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: ROOM, message: 'my message' }),
      );
      expect(persistRoomId).toHaveBeenCalledTimes(1);
      expect(matrix.chatBar!.value).toBe('');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the text when the stored room never arrives', async () => {
      persistRoomId.mockResolvedValueOnce(ROOM);
      render(proposalThread(null));
      synced.add(NEW_ROOM);
      await advance(0);
      await startSend('my message');
      await advance(ROOM_SYNC_TIMEOUT_MS + 100);

      expect(matrix.sendMessage).not.toHaveBeenCalled();
      expect(matrix.chatBar!.value).toBe('my message');
      expect(screen.getByText('sendFailed')).toBeTruthy();
    });

    it.each(['onReply', 'onEditMessage'] as const)(
      'keeps the text of an %s whose message is in the discarded room',
      async (action) => {
        synced.add(NEW_ROOM);
        const { rerender } = render(proposalThread(NEW_ROOM));
        await advance(1000);
        act(() => matrix.messageList![action]('$msg1'));
        synced.delete(NEW_ROOM);
        await startSend('my message');
        await advance(100);

        rerender(proposalThread(ROOM));
        synced.add(NEW_ROOM);
        synced.add(ROOM);
        await advance(1000);

        expect(matrix.sendMessage).not.toHaveBeenCalled();
        expect(matrix.editRoomMessage).not.toHaveBeenCalled();
        expect(matrix.chatBar!.value).toBe('my message');
        expect(matrix.chatBar!.replyPreview).toBeUndefined();
        expect(matrix.chatBar!.editPreview).toBeUndefined();
        expect(screen.getByText('sendFailed')).toBeTruthy();
      },
    );

    it('waits for pending persistence when the new room synced first', async () => {
      let keep!: (roomId: string) => void;
      persistRoomId.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            keep = resolve;
          }),
      );
      synced.add(NEW_ROOM);
      synced.add(ROOM);
      render(proposalThread(null));
      await advance(0);
      expect(persistRoomId).toHaveBeenCalledWith(NEW_ROOM);

      await startSend('my message');
      await advance(500);
      expect(matrix.sendMessage).not.toHaveBeenCalled();
      await act(async () => keep(ROOM));
      await advance(1000);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: ROOM, message: 'my message' }),
      );
    });

    it('does not wait for a discarded room that never syncs', async () => {
      let keep!: (roomId: string) => void;
      persistRoomId.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            keep = resolve;
          }),
      );
      render(proposalThread(null));
      await advance(0);
      let settled = false;
      act(() => matrix.chatBar!.onChange('my message'));
      await act(async () => {
        void matrix.chatBar!.onSend().then(() => {
          settled = true;
        });
      });
      await advance(500);
      expect(settled).toBe(false);

      synced.add(ROOM);
      await act(async () => keep(ROOM));
      await advance(100);

      expect(synced.has(NEW_ROOM)).toBe(false);
      expect(settled).toBe(true);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: ROOM, message: 'my message' }),
      );
      expect(matrix.getRoomMessages).toHaveBeenLastCalledWith(ROOM);
      expect(matrix.chatBar!.value).toBe('');
    });

    it('sends to the room given by a changed initialChatRoomId', async () => {
      const { rerender } = render(proposalThread(NEW_ROOM));
      await advance(0);
      await startSend('my message');
      await advance(100);
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      rerender(proposalThread(ROOM));
      synced.add(NEW_ROOM);
      await advance(100);
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      synced.add(ROOM);
      await advance(100);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: ROOM, message: 'my message' }),
      );
      expect(persistRoomId).not.toHaveBeenCalledWith(NEW_ROOM);
      expect(matrix.chatBar!.value).toBe('');
    });

    it('sends once after sync when the room does not change', async () => {
      render(proposalThread(ROOM));
      await advance(0);
      await startSend('my message');
      await advance(500);
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      synced.add(ROOM);
      await advance(1000);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: ROOM, message: 'my message' }),
      );
      expect(matrix.chatBar!.value).toBe('');
    });

    it.each(['onReply', 'onEditMessage'] as const)(
      'keeps %s in the new room when that room has the message',
      async (action) => {
        synced.add(NEW_ROOM);
        const { rerender } = render(proposalThread(NEW_ROOM));
        await advance(1000);
        act(() => matrix.messageList![action]('$msg1'));
        synced.delete(NEW_ROOM);
        await startSend('my message');
        await advance(100);

        matrix.client.getRoom.mockImplementation((id: string) =>
          synced.has(id)
            ? { ...matrix.syncedRoom(id), findEventById: () => ({}) }
            : null,
        );
        rerender(proposalThread(ROOM));
        synced.add(ROOM);
        await advance(1000);

        if (action === 'onReply') {
          expect(matrix.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({ roomId: ROOM, replyToEventId: '$msg1' }),
          );
        } else {
          expect(matrix.editRoomMessage).toHaveBeenCalledWith(
            expect.objectContaining({
              roomId: ROOM,
              targetEventId: '$msg1',
            }),
          );
        }
      },
    );

    it('still sends and stores the room when the first store fails', async () => {
      let fail!: (error: Error) => void;
      persistRoomId.mockImplementationOnce(
        () =>
          new Promise<string>((_resolve, reject) => {
            fail = reject;
          }),
      );
      synced.add(NEW_ROOM);
      render(proposalThread(null));
      await advance(0);
      await startSend('my message');
      await advance(100);
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      await act(async () => fail(new Error('offline')));
      await advance(100);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: NEW_ROOM, message: 'my message' }),
      );
      expect(persistRoomId).toHaveBeenCalledTimes(2);
    });

    it('waits for persistence when the send itself waits for room creation', async () => {
      let created!: (v: { roomId: string }) => void;
      matrix.createRoom.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            created = resolve;
          }),
      );
      let keep!: (roomId: string) => void;
      persistRoomId.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            keep = resolve;
          }),
      );
      synced.add(NEW_ROOM);
      synced.add(ROOM);
      render(proposalThread(null));
      await advance(0);
      await startSend('my message');
      await act(async () => {
        created({ roomId: NEW_ROOM });
      });
      await advance(100);
      expect(persistRoomId).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).not.toHaveBeenCalled();

      await act(async () => keep(ROOM));
      await advance(1000);
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
      expect(matrix.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: ROOM, message: 'my message' }),
      );
    });

    it('does not send to another proposal opened in the meantime', async () => {
      const { rerender } = render(proposalThread(NEW_ROOM));
      await advance(0);
      await startSend('my message');
      await advance(100);

      rerender(proposalThread(ROOM, 'proposal-2'));
      synced.add(NEW_ROOM);
      synced.add(ROOM);
      await advance(1000);

      expect(matrix.sendMessage).not.toHaveBeenCalled();
      expect(matrix.chatBar!.value).toBe('my message');
      expect(screen.getByText('sendFailed')).toBeTruthy();
    });
  });
});
