// @vitest-environment jsdom
import * as React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';

/**
 * People search on a host: the host's real Messages screen (the shared
 * list with the host's features), signed in, under the providers the
 * white-label root layout mounts. Replaced: the router, the network, the
 * media query, the sign-in and the Matrix session. The search box is shown,
 * and a search asks only for people who share a Space with the visitor.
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
    usePathname: () => '/en/messages',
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

/** A token whose subject is the signed-in visitor (the list checks it). */
const TOKEN = vi.hoisted(() => {
  const encode = (value: object) =>
    btoa(JSON.stringify(value))
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode({ alg: 'none' })}.${encode({ sub: 'test-user' })}.sig`;
});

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

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const noop = () => {};
  // A synced client with no rooms; any other method answers nothing.
  const known: Record<string, unknown> = {
    getUserId: () => '@viewer:test',
    getRoom: () => null,
    getRooms: () => [],
    getSyncState: () => 'SYNCING',
    isInitialSyncComplete: () => true,
  };
  const client = new Proxy(known, {
    get: (target, key) =>
      key === 'then' || typeof key === 'symbol'
        ? undefined
        : key in target
        ? target[key]
        : () => undefined,
  });
  const matrix = {
    client,
    isMatrixAvailable: true,
    isConnecting: false,
    isAuthenticated: true,
    connectionStatus: 'connected',
    ensureRoomMembers: async () => [],
    markRoomRead: async () => {},
    subscribeToRoom: () => noop,
    registerRoomListener: () => noop,
  };
  return {
    ...((await importOriginal()) as object),
    useMatrix: () => matrix,
    useJwt: () => ({ jwt: TOKEN, isLoadingJwt: false }),
  };
});

import { defaultMessages } from '@hypha-platform/i18n/messages';
import { AnonymousAuthProvider } from '@hypha-platform/authentication';
import { TooltipProvider } from '@hypha-platform/ui';
import {
  ActionCapabilitiesProvider,
  MemberPresenceProvider,
  PanelProviders,
  SpacesRailProvider,
} from '@hypha-platform/epics';

import { WhiteLabelProvider } from '../white-label-provider';
import { WhiteLabelMessagesScreen } from '../../../app/(wl)/wl/[id]/[lang]/messages/messages-screen-client';

const SEARCH_LABEL = (
  defaultMessages as unknown as Record<string, Record<string, string>>
).Connections!.search!;

const CONNECTIONS = (
  defaultMessages as unknown as Record<string, Record<string, string>>
).Connections!;

const requested: string[] = [];
/** Set to make the people search request fail. */
let searchStatus = 200;

function HostTree() {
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
                  questHelper: false,
                }}
              >
                <MemberPresenceProvider>
                  <PanelProviders>
                    <SpacesRailProvider>
                      <WhiteLabelMessagesScreen spaceSlug="test-space" />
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
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      requested.push(String(input));
      const isSearch = String(input).includes('/people/me/intelligence?q=');
      // A healthy search answers an empty list; anything else answers nothing.
      return new Response(isSearch ? '{"connections":[]}' : 'null', {
        status: isSearch ? searchStatus : 200,
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  requested.length = 0;
  searchStatus = 200;
});

async function renderAndSearch(term: string) {
  await act(async () => {
    render(<HostTree />);
  });
  const box = await vi.waitFor(
    () => {
      const found = screen
        .getAllByPlaceholderText(SEARCH_LABEL)
        .find((input) => input.tagName === 'INPUT');
      expect(found).toBeDefined();
      return found!;
    },
    { timeout: 10000 },
  );
  await act(async () => {
    fireEvent.change(box, { target: { value: term } });
  });
  await vi.waitFor(
    () =>
      expect(requested).toContain(`/api/v1/people/me/intelligence?q=${term}`),
    { timeout: 10000 },
  );
  return box;
}

describe('people search in Messages on a host', () => {
  it('shows the search box, and searches only people who share a Space', async () => {
    await renderAndSearch('Ada');

    // A healthy search with no result is "no match", not a failure.
    await screen.findByText(
      CONNECTIONS.noMembersMatchSearch!,
      {},
      { timeout: 10000 },
    );
    expect(screen.queryByText(CONNECTIONS.peopleSearchFailed!)).toBeNull();
    expect(requested.some((url) => url.includes('/people/search'))).toBe(false);
  });

  it('says the search failed, not that nobody matches', async () => {
    searchStatus = 503;
    const box = await renderAndSearch('Ada');

    await vi.waitFor(
      () =>
        expect(screen.getByRole('alert').textContent).toBe(
          CONNECTIONS.peopleSearchFailed,
        ),
      { timeout: 10000 },
    );
    expect(screen.queryByText(CONNECTIONS.noMembersMatchSearch!)).toBeNull();

    // Clearing the search clears the error.
    await act(async () => {
      fireEvent.change(box, { target: { value: '' } });
    });
    expect(screen.queryByText(CONNECTIONS.peopleSearchFailed!)).toBeNull();
  });
});
