// @vitest-environment jsdom

import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Typing in the discussion composer (proposal discussion, Compass section
 * chat) must not re-render the thread's timeline. The real composer is used:
 * only the timeline is replaced, by a stub that counts its renders.
 */

const matrix = vi.hoisted(() => {
  const client = {
    getUserId: () => '@me:example.org',
    getRoom: () => null,
    kick: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
  return {
    timelineRenders: 0,
    setComposerTyping: vi.fn(),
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
    sendMessage: vi.fn(async (input: { message: string }) => void input),
    ensureRoomMembers: vi.fn(async () => []),
    editRoomMessage: vi.fn(),
    redactRoomEvent: vi.fn(),
    toggleReaction: vi.fn(),
  };
});

vi.mock('next-intl', () => {
  const t = (key: string) => key;
  const formatter = { dateTime: () => '', number: () => '' };
  return {
    useTranslations: () => t,
    useFormatter: () => formatter,
    useLocale: () => 'en',
  };
});

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));

vi.mock('swr', () => {
  const roster = { data: [] };
  return { default: () => roster };
});

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ user: null, isAuthenticated: true }),
}));

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  const me = {
    person: { id: 99, name: 'Me', surname: 'User', avatarUrl: null },
  };
  const matrixIds = { personIdToMatrixUserId: {}, isLoading: false };
  const matrixApi = {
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
  };
  return {
    ...actual,
    useJwt: () => ({ jwt: 'token', isLoadingJwt: false }),
    useMe: () => me,
    useSpaceBySlug: () => ({ space: undefined }),
    useMatrixUserIdsByPersonIds: () => matrixIds,
    usePersonBySub: () => ({ person: null, isLoading: false }),
    useUserPrivyIdByMatrixId: () => ({
      privyUserId: undefined,
      isLoading: false,
    }),
    useMatrix: () => matrixApi,
  };
});

vi.mock('../human-chat-panel', async () => {
  const { HumanChatPanelChatBar } = await import(
    '../human-chat-panel/human-chat-panel-chat-bar'
  );
  return {
    HumanChatPanelChatBar,
    HumanChatPanelMessages: () => {
      matrix.timelineRenders += 1;
      return <div data-testid="timeline" />;
    },
  };
});

vi.mock('../human-chat-panel/human-chat-panel-typing-indicator', () => ({
  HumanChatPanelTypingIndicator: () => null,
}));

vi.mock('../human-chat-panel/use-chat-room-typing', () => ({
  useChatRoomTyping: () => ({
    typingPeers: [],
    setComposerTyping: matrix.setComposerTyping,
  }),
}));

import { HYPHA_ROOM_TYPES } from '@hypha-platform/core/client';
import { MatrixDiscussionThread } from '../matrix-discussion-thread';

const ROOM = '!proposal:example.org';
const TYPED = 'typed-sentinel 987654321';

const persistRoomId = async (roomId: string) => roomId;

function thread({
  initialChatRoomId = ROOM as string | null,
  spaceSlug = 'sandbox',
} = {}) {
  return (
    <MatrixDiscussionThread
      threadKey="proposal-1"
      initialChatRoomId={initialChatRoomId}
      chatRoomResolved
      roomTitle="Proposal discussion"
      roomType={HYPHA_ROOM_TYPES.proposal}
      persistRoomId={persistRoomId}
      spaceSlug={spaceSlug}
      agent={{ label: 'AI Agents', skills: [] }}
      agentContext={{ kind: 'proposal', documentSlug: 'proposal-1' }}
      placeholder="Say something"
      connectingLabel="Connecting"
      unavailableLabel="Unavailable"
      logLabel="ProposalDiscussionChat"
    />
  );
}

/** Mounts the thread and waits until the room has loaded and settled. */
async function mountThread(): Promise<HTMLTextAreaElement> {
  render(thread());
  await screen.findByTestId('timeline');
  await waitFor(() => {
    expect(matrix.loadRoomHistory).toHaveBeenCalled();
  });
  // Let the room load finish, so only typing can render from here on.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return screen.getByPlaceholderText('Say something') as HTMLTextAreaElement;
}

async function type(composer: HTMLTextAreaElement, text: string) {
  for (let end = 1; end <= text.length; end += 1) {
    await act(async () => {
      fireEvent.change(composer, { target: { value: text.slice(0, end) } });
    });
  }
}

describe('MatrixDiscussionThread composer typing', () => {
  beforeEach(() => {
    class NoopObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', NoopObserver);
    vi.stubGlobal('IntersectionObserver', NoopObserver);
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    matrix.timelineRenders = 0;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('does not re-render the timeline while the person types', async () => {
    const composer = await mountThread();
    const rendersBeforeTyping = matrix.timelineRenders;
    expect(rendersBeforeTyping).toBeGreaterThan(0);

    await type(composer, TYPED);

    expect(composer.value).toBe(TYPED);
    expect(matrix.timelineRenders).toBe(rendersBeforeTyping);
  });

  it('still reports typing to the room on each change', async () => {
    const composer = await mountThread();

    await type(composer, 'hi');
    expect(matrix.setComposerTyping).toHaveBeenLastCalledWith(true);

    await act(async () => {
      fireEvent.change(composer, { target: { value: '   ' } });
    });
    expect(matrix.setComposerTyping).toHaveBeenLastCalledWith(false);
  });

  it('sends what was typed and clears the composer', async () => {
    const composer = await mountThread();
    await type(composer, TYPED);

    await act(async () => {
      fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter' });
    });

    await waitFor(() => {
      expect(matrix.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(matrix.sendMessage.mock.calls[0]?.[0]).toMatchObject({
      roomId: ROOM,
      message: TYPED,
    });
    await waitFor(() => {
      expect(composer.value).toBe('');
    });
  });

  it('puts the text back when the send fails', async () => {
    matrix.sendMessage.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const composer = await mountThread();
    await type(composer, TYPED);

    await act(async () => {
      fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter' });
    });

    expect(await screen.findByText('sendFailed')).toBeTruthy();
    expect(composer.value).toBe(TYPED);
    warn.mockRestore();
  });

  it('keeps what was typed when the room fails and then comes back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let failCreate: (error: Error) => void = () => undefined;
    matrix.createRoom.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failCreate = reject;
        }),
    );
    const view = render(thread({ initialChatRoomId: null }));
    const composer = (await screen.findByPlaceholderText(
      'Say something',
    )) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(matrix.createRoom).toHaveBeenCalledTimes(1);
    });
    await type(composer, TYPED);

    // The room could not be made: the error line replaces the composer.
    await act(async () => {
      failCreate(new Error('offline'));
    });
    expect(await screen.findByText('Unavailable')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Say something')).toBeNull();

    // A later attempt succeeds and the composer returns.
    matrix.createRoom.mockResolvedValueOnce({ roomId: ROOM });
    view.rerender(thread({ initialChatRoomId: null, spaceSlug: 'sandbox-2' }));

    const back = (await screen.findByPlaceholderText(
      'Say something',
    )) as HTMLTextAreaElement;
    expect(back.value).toBe(TYPED);
    warn.mockRestore();
  });
});
