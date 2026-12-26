// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  openCoherenceChat: vi.fn(),
  matrix: {
    isAuthenticated: true,
    ensureDirectRoom: vi.fn(),
    client: {
      getUserId: () => '@ada:test',
      getSyncState: () => 'SYNCING',
      getRoom: () => null,
      getRooms: () => [],
    },
  },
}));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: 'token' }),
  useMatrix: () => mocks.matrix,
  useMatrixUserIdsByPersonIds: mocks.lookup,
  findJoinedDirectRoomId: () => null,
  waitUntil: async () => undefined,
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: 'token' }),
}));
vi.mock('@hypha-platform/core/matrix-context', () => ({
  useMatrix: () => mocks.matrix,
}));
vi.mock('@hypha-platform/core/matrix-user-ids', () => ({
  useMatrixUserIdsByPersonIds: mocks.lookup,
}));
vi.mock('../../../common/global-call-dock-api', () => ({
  useGlobalCallDock: () => ({
    startAudioForRoom: vi.fn(),
    startVideoForRoom: vi.fn(),
  }),
}));
vi.mock('../../../common/human-chat-panel-context', () => ({
  useHumanChatPanel: () => ({ openCoherenceChat: mocks.openCoherenceChat }),
}));

import {
  MemberHomePeople,
  type MemberHomeOpenChat,
} from '../member-home-people';
import { useMemberDirectoryConnect } from '../use-member-directory-connect';

const person = {
  id: 7,
  slug: 'basil',
  name: 'Basil',
  surname: null,
  nickname: null,
  avatarUrl: null,
};
const people = [person];

const lookupReturns = (ids: Record<number, string>, error?: Error) =>
  mocks.lookup.mockReturnValue({
    personIdToMatrixUserId: ids,
    isLoading: false,
    error,
  });

/** Runs an action that waits for the lookup, without waiting in real time. */
const settle = (action: () => Promise<unknown>) =>
  act(async () => {
    const done = action();
    await vi.runAllTimersAsync();
    await done;
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  window.localStorage.clear();
  mocks.matrix.ensureDirectRoom.mockResolvedValue({ roomId: '!room:test' });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useMemberDirectoryConnect', () => {
  async function openChat() {
    const { result } = renderHook(() => useMemberDirectoryConnect(people));
    // The notice clears itself after a while, so only run the lookup's wait.
    await act(async () => {
      const done = result.current.openChat(person);
      await vi.advanceTimersByTimeAsync(5000);
      await done;
    });
    return result;
  }

  it('says the chat could not be opened when the lookup failed', async () => {
    lookupReturns({}, new Error('Sign in to continue.'));
    expect((await openChat()).current.notice).toBe('matrixFailed');
    expect(mocks.openCoherenceChat).not.toHaveBeenCalled();
  });

  it('says the person has no chat when the lookup found no account', async () => {
    lookupReturns({});
    expect((await openChat()).current.notice).toBe('matrixPersonUnavailable');
  });

  it('opens the chat with an id it already has, even after a failed refresh', async () => {
    lookupReturns({ 7: '@basil:test' }, new Error('Sign in to continue.'));
    expect((await openChat()).current.notice).toBeNull();
    expect(mocks.openCoherenceChat.mock.calls[0]?.[0]).toBe('!room:test');
  });
});

describe('MemberHomePeople', () => {
  async function openChat() {
    let open: MemberHomeOpenChat | undefined;
    render(
      <MemberHomePeople
        people={people}
        chatSpaceSlug={null}
        fallbackName="Member"
        onOpenChatReady={(next) => {
          open = next;
        }}
      />,
    );
    await settle(() => open!(person));
  }

  it('says the chat could not be opened when the lookup failed', async () => {
    lookupReturns({}, new Error('Sign in to continue.'));
    await openChat();
    expect(screen.getByRole('alert').textContent).toBe('matrixFailed');
    expect(mocks.openCoherenceChat).not.toHaveBeenCalled();
  });

  it('starts a conversation when the lookup found no account', async () => {
    lookupReturns({});
    await openChat();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mocks.openCoherenceChat.mock.calls[0]?.[0]).toBeNull();
  });
});
