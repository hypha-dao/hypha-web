// @vitest-environment jsdom

import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '@hypha-platform/core/client';
import type {
  ChatMentionCandidate,
  HumanChatPanelChatBar,
} from '../human-chat-panel';

type ChatBarProps = React.ComponentProps<typeof HumanChatPanelChatBar>;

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
      getMentionComposerLabel?: ChatBarProps['getMentionComposerLabel'];
      onMergeMentionDisplayLabel?: ChatBarProps['onMergeMentionDisplayLabel'];
    },
    roster: [] as Person[],
    personIdToMatrixUserId: {} as Record<number, string>,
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
  default: () => ({ data: matrix.roster }),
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
      personIdToMatrixUserId: matrix.personIdToMatrixUserId,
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
    getMentionComposerLabel,
    onMergeMentionDisplayLabel,
  }: {
    mentionCandidates?: ChatMentionCandidate[];
    onChange: (value: string) => void;
    onSend: () => Promise<void>;
    getMentionComposerLabel?: ChatBarProps['getMentionComposerLabel'];
    onMergeMentionDisplayLabel?: ChatBarProps['onMergeMentionDisplayLabel'];
  }) => {
    matrix.chatBar = {
      onChange,
      onSend,
      getMentionComposerLabel,
      onMergeMentionDisplayLabel,
    };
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

function person(id: number, name: string, surname?: string): Person {
  return {
    id,
    name,
    surname,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

/** Pick a row as the chat bar does; returns the inserted composer token. */
function pick(userId: string, resolvedLabel?: string): string {
  const member = lastMentions().find((c) => c.userId === userId)!;
  const label = resolvedLabel ?? member.displayLabel;
  const tokenLabel = matrix.chatBar!.getMentionComposerLabel!(member, label);
  act(() =>
    matrix.chatBar!.onMergeMentionDisplayLabel!(userId, label, tokenLabel),
  );
  return formatComposerMentionToken(tokenLabel);
}

async function send(text: string) {
  act(() => matrix.chatBar!.onChange(text));
  await act(() => matrix.chatBar!.onSend());
}

beforeEach(() => {
  matrix.roster = [person(1, 'Ada', 'Lovelace')];
  matrix.personIdToMatrixUserId = { 1: '@ada:example.org' };
});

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

describe('MatrixDiscussionThread early picks', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('still mentions a person picked under a name the roster later replaced', async () => {
    matrix.roster = [person(1, 'ada99')];
    const { rerender } = render(thread());
    await waitFor(() => {
      expect(lastMentions().map((c) => c.displayLabel)).toContain('ada99');
    });
    const token = pick('@ada:example.org');
    expect(token).toBe(formatComposerMentionToken('ada99'));

    matrix.roster = [person(1, 'Ada', 'Lovelace')];
    rerender(thread());
    expect(lastMentions().map((c) => c.displayLabel)).toContain('Ada Lovelace');
    expect(lastMentions().map((c) => c.displayLabel)).not.toContain('ada99');

    await send(`${token}hi`);
    expect(matrix.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '@ada:example.org hi',
        mentionUserIds: ['@ada:example.org'],
      }),
    );
  });

  it('keeps every token of a person picked under two names', async () => {
    matrix.roster = [person(1, 'Ada', 'Lovelace'), person(2, 'Bob')];
    matrix.personIdToMatrixUserId = {
      1: '@ada:example.org',
      2: '@bob:example.org',
    };
    render(thread());
    await waitFor(() => expect(matrix.ensureRoomMembers).toHaveBeenCalled());

    const early = pick('@ada:example.org', 'ada99');
    const late = pick('@ada:example.org', 'Ada Lovelace');
    // The earlier name is still in the message, so nobody else may take it.
    const other = pick('@bob:example.org', 'ada99');
    expect(new Set([early, late, other]).size).toBe(3);

    await send(`${early}${late}${other}hi`);
    expect(matrix.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '@ada:example.org @ada:example.org @bob:example.org hi',
      }),
    );
  });

  it('keeps a token when someone else is then picked under the same name', async () => {
    matrix.roster = [person(1, 'Alice'), person(2, 'Bob')];
    matrix.personIdToMatrixUserId = {
      1: '@alice:example.org',
      2: '@bob:example.org',
    };
    render(thread());
    await waitFor(() => expect(matrix.ensureRoomMembers).toHaveBeenCalled());

    const bob = pick('@bob:example.org');
    const alice = pick('@alice:example.org', 'Bob');
    expect(bob).toBe(formatComposerMentionToken('Bob'));
    expect(alice).not.toBe(bob);

    await send(`${bob}${alice}hi`);
    expect(matrix.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '@bob:example.org @alice:example.org hi',
        mentionUserIds: ['@bob:example.org', '@alice:example.org'],
      }),
    );
  });

  it('tells same-named people apart when their shortened ids match', async () => {
    const first = '@prod_privy_did_privy_x11111:example.org';
    const second = '@prod_privy_did_privy_x22222:example.org';
    matrix.roster = [person(1, 'Sam', 'Lee'), person(2, 'Sam', 'Lee')];
    matrix.personIdToMatrixUserId = { 1: first, 2: second };
    render(thread());
    await waitFor(() => expect(matrix.ensureRoomMembers).toHaveBeenCalled());

    const tokens = [pick(first), pick(second)];
    expect(tokens[0]).not.toBe(tokens[1]);

    await send(`${tokens.join('')}hi`);
    expect(matrix.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ message: `${first} ${second} hi` }),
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
