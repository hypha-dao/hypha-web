// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';

/**
 * Mentions on a host: the real chat panel with a quest room open, under the
 * providers the white-label root layout mounts. Replaced: the router, the
 * network, the media query, the sign-in, the Matrix session, the roster's
 * lookups, and the two parts read here (the composer and the quest helper).
 */

const navigation = vi.hoisted(() => {
  const router = {
    push: () => {},
    replace: () => {},
    prefetch: () => {},
    back: () => {},
    forward: () => {},
    refresh: () => {},
  };
  return async (importOriginal: () => Promise<unknown>) => ({
    ...((await importOriginal()) as object),
    useRouter: () => router,
    usePathname: () => '/en/overview',
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({ lang: 'en' }),
  });
});
vi.mock('next/navigation', navigation);
vi.mock(
  '../../../../../../packages/epics/node_modules/next/navigation',
  navigation,
);
vi.mock('@hypha-platform/i18n', async () => ({
  routing: (await import('../../../../../../packages/i18n/src/routing'))
    .routing,
}));

const roster = vi.hoisted(() => ({
  person: { id: 1, name: 'Ada', surname: 'Member', slug: 'ada' },
}));
vi.mock('@web/hooks/use-members', () => {
  const persons = { data: [roster.person], pagination: { total: 1 } };
  return { useMembers: () => ({ persons, isLoading: false }) };
});

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const noop = () => {};
  const client = {
    getUserId: () => '@viewer:test',
    getRoom: () => null,
    getRooms: () => [],
    getAccountData: () => undefined,
    getProfileInfo: async () => ({}),
    on: noop,
    off: noop,
    removeListener: noop,
    sendTyping: async () => {},
  };
  const matrix = {
    client,
    isMatrixAvailable: true,
    isConnecting: false,
    isAuthenticated: true,
    connectionStatus: 'connected',
    connectionRetryFailed: false,
    sessionRefreshFailedDuringCall: false,
    joinRoom: async () => ({}),
    getRoomMessages: () => [],
    ensureRoomMembers: async () => [],
    markRoomRead: async () => {},
    refreshSession: async () => true,
    retryMatrixConnection: noop,
    subscribeToRoom: () => noop,
    registerRoomListener: () => noop,
    sendMessage: async () => {},
  };
  const ids = { 1: '@ada:test' };
  return {
    ...((await importOriginal()) as object),
    useMatrix: () => matrix,
    useJwt: () => ({ jwt: 'test-token', isLoadingJwt: false }),
    useMatrixUserIdsByPersonIds: () => ({
      personIdToMatrixUserId: ids,
      isLoading: false,
    }),
  };
});

// A signed-in visitor, in the same install the panel reads.
vi.mock('@hypha-platform/authentication', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown> & {
    useAuthentication: () => object;
  };
  return {
    ...actual,
    useAuthentication: () => ({
      ...actual.useAuthentication(),
      isAuthenticated: true,
      isLoading: false,
      user: { id: 'test-user' },
    }),
  };
});

type ComposerProps = {
  mentionCandidates?: { userId: string; rowKey?: string }[];
  mentionPickerEnabled?: boolean;
};
const seen = vi.hoisted(() => ({
  composer: null as unknown,
  helperMounts: 0,
}));
vi.mock(
  '../../../../../../packages/epics/src/common/human-chat-panel/human-chat-panel-chat-bar',
  async (importOriginal) => ({
    ...((await importOriginal()) as object),
    HumanChatPanelChatBar: (props: unknown) => {
      seen.composer = props;
      return <div data-composer />;
    },
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/space-quests/components/quest-discussion-helper',
  async (importOriginal) => ({
    ...((await importOriginal()) as object),
    QuestDiscussionHelper: () => {
      React.useEffect(() => {
        seen.helperMounts += 1;
      }, []);
      return null;
    },
  }),
);

import { defaultMessages } from '@hypha-platform/i18n/messages';
import { AnonymousAuthProvider } from '@hypha-platform/authentication';
import { TooltipProvider } from '@hypha-platform/ui';
import {
  ActionCapabilitiesProvider,
  MemberPresenceProvider,
  PanelProviders,
  SpacesRailProvider,
  useHumanChatPanel,
} from '@hypha-platform/epics';

import { WhiteLabelProvider } from '../white-label-provider';
import { WhiteLabelChatPanel } from '../chat-panel';

function OpenQuestRoom() {
  const { openCoherenceChat } = useHumanChatPanel();
  React.useEffect(() => {
    openCoherenceChat('!room:test', 'A quest', 'a-quest', null, 'test-space', {
      channel: 'quest',
      public: true,
    });
  }, [openCoherenceChat]);
  return null;
}

function HostTree({
  questHelper,
  agentReplies,
}: {
  questHelper: boolean;
  agentReplies: boolean;
}) {
  return (
    <AnonymousAuthProvider>
      <SWRConfig
        value={{
          provider: () => new Map(),
          dedupingInterval: 0,
          shouldRetryOnError: false,
        }}
      >
        <NextIntlClientProvider
          locale="en"
          messages={defaultMessages}
          timeZone="UTC"
          now={new Date('2026-12-14T12:00:00Z')}
          onError={() => {}}
        >
          <TooltipProvider>
            <WhiteLabelProvider
              value={{
                mode: 'host',
                spaceSlug: 'test-space',
                lang: 'en',
                fullAppOrigin: 'https://app.example',
                detailView: 'embedded',
                unsupportedActions: 'hide',
                createActions: [],
                tabs: ['overview', 'messages'],
              }}
            >
              <ActionCapabilitiesProvider
                value={{
                  unsupportedActions: 'hide',
                  fullAppOrigin: 'https://app.example',
                  pipelineData: true,
                  voteLive: true,
                  createActions: [],
                  questHelper,
                  agentReplies,
                }}
              >
                <MemberPresenceProvider>
                  <PanelProviders>
                    <SpacesRailProvider>
                      <OpenQuestRoom />
                      <WhiteLabelChatPanel spaceSlug="test-space" lang="en">
                        <p>page</p>
                      </WhiteLabelChatPanel>
                    </SpacesRailProvider>
                  </PanelProviders>
                </MemberPresenceProvider>
              </ActionCapabilitiesProvider>
            </WhiteLabelProvider>
          </TooltipProvider>
        </NextIntlClientProvider>
      </SWRConfig>
    </AnonymousAuthProvider>
  );
}

async function openQuestRoom({
  questHelper,
  agentReplies = false,
}: {
  questHelper: boolean;
  agentReplies?: boolean;
}) {
  await act(async () => {
    render(<HostTree questHelper={questHelper} agentReplies={agentReplies} />);
  });
  // The panel's content loads after it first opens.
  await vi.waitFor(() => expect(seen.composer).not.toBeNull(), {
    timeout: 10000,
  });
  return seen.composer as ComposerProps;
}

beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: /min-width/.test(query),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: 1440,
  });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
  Element.prototype.scrollTo ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  vi.stubEnv('NEXT_PUBLIC_MATRIX_BOT_USER_ID', '@agent:test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('null', { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  seen.composer = null;
  seen.helperMounts = 0;
});

describe('mentions in the chat panel on a host', () => {
  it('offers the Space’s members, and no AI Agents row', async () => {
    const composer = await openQuestRoom({ questHelper: false });

    expect(composer.mentionPickerEnabled).toBe(true);
    expect(composer.mentionCandidates?.map((c) => c.userId)).toEqual([
      '@ada:test',
    ]);
  });

  it('mounts no quest helper while its switch is off', async () => {
    await openQuestRoom({ questHelper: false });

    expect(seen.helperMounts).toBe(0);
  });

  it('offers the AI Agents row where the partner site turned agent replies on', async () => {
    const composer = await openQuestRoom({
      questHelper: false,
      agentReplies: true,
    });

    expect(composer.mentionCandidates?.map((c) => c.userId)).toEqual(
      expect.arrayContaining(['@ada:test', '@agent:test']),
    );
  });

  it('agent replies on leave the quest helper on its own switch', async () => {
    await openQuestRoom({ questHelper: false, agentReplies: true });

    expect(seen.helperMounts).toBe(0);
  });

  it('mounts the quest helper when its switch is on', async () => {
    await openQuestRoom({ questHelper: true });

    await vi.waitFor(() => expect(seen.helperMounts).toBe(1), {
      timeout: 10000,
    });
  });
});
