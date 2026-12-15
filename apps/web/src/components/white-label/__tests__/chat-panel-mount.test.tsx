// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';

/**
 * The real chat panel (`HumanRightPanel` and everything under it), mounted
 * by the host's `WhiteLabelChatPanel` under the context providers the
 * white-label root layout mounts (see `app/(wl)/layout.tsx`), signed out.
 * Only the edges are replaced: the router, the network and the media query.
 * The panel must render its own content, not the crash fallback, and the page
 * beside it must take the room the panel leaves. The top bar's chat button
 * (the main app's `HumanSidebarTrigger`, no calls) opens it.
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
    // A host page's route has the Space as `id` (`/wl/[id]/[lang]/...`).
    useParams: () => ({ id: 'test-space', lang: 'en' }),
  });
});
vi.mock('next/navigation', navigation);
// `packages/epics` resolves its own install of Next (another peer set).
vi.mock(
  '../../../../../../packages/epics/node_modules/next/navigation',
  navigation,
);
// The i18n index also loads the Next middleware; only the routing is read.
vi.mock('@hypha-platform/i18n', async () => ({
  routing: (await import('../../../../../../packages/i18n/src/routing'))
    .routing,
}));
vi.mock('@web/hooks/use-members', () => ({
  useMembers: () => ({
    persons: { data: [], pagination: { total: 0 } },
    isLoading: false,
  }),
}));

import { defaultMessages } from '@hypha-platform/i18n/messages';
import { AnonymousAuthProvider } from '@hypha-platform/authentication';
import { TooltipProvider } from '@hypha-platform/ui';
import {
  ActionCapabilitiesProvider,
  HumanSidebarTrigger,
  MemberPresenceProvider,
  PanelProviders,
  SpacesRailProvider,
  useHumanChatPanel,
} from '@hypha-platform/epics';

import { WhiteLabelProvider } from '../white-label-provider';
import { WhiteLabelChatPanel } from '../chat-panel';

/** A value that cannot come from the app: the page beside the panel. */
const PAGE_TEXT = 'page-beside-the-panel-7f3c';
const CRASH_TEXT = (
  defaultMessages as unknown as Record<string, Record<string, string>>
).HumanChatPanel!.chatThreadCrashedDescription!;

function OpenOnMount() {
  const { openHumanChatPanel } = useHumanChatPanel();
  React.useEffect(() => {
    openHumanChatPanel();
  }, [openHumanChatPanel]);
  return null;
}

function HostTree({
  open,
  withButton = false,
}: {
  open: boolean;
  withButton?: boolean;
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
                  questHelper: false,
                  discussion: true,
                  agentReplies: false,
                }}
              >
                <MemberPresenceProvider>
                  <PanelProviders>
                    <SpacesRailProvider>
                      {open ? <OpenOnMount /> : null}
                      {withButton ? (
                        <HumanSidebarTrigger calls={false} />
                      ) : null}
                      <WhiteLabelChatPanel spaceSlug="test-space" lang="en">
                        <p>{PAGE_TEXT}</p>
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

beforeAll(() => {
  // Wide screen: the docked panel, not the phone sheet.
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
  // No network: every request answers empty.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('null', { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
});

describe('the chat panel on a host with login', () => {
  it('opens to its own content, not the crash fallback', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      render(<HostTree open />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(document.querySelector('[data-sidebar="sidebar"]')).not.toBeNull();
    expect(screen.queryByText(CRASH_TEXT)).toBeNull();
    const crashLogs = errors.mock.calls.filter((args) =>
      args.some((arg) => String(arg).includes('Chat panel crashed')),
    );
    expect(crashLogs).toEqual([]);
    errors.mockRestore();
  });

  it('lets the page beside the panel grow into the row', async () => {
    await act(async () => {
      render(<HostTree open={false} />);
    });
    const page = screen.getByText(PAGE_TEXT).parentElement;
    const row = document.querySelector('[data-sidebar="wrapper"]');
    // The page's box is a direct child of the row, and it grows.
    expect(page?.parentElement).toBe(row);
    expect(page?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['flex-1', 'min-w-0']),
    );
  });

  it('the chat button opens the panel, then steps aside while it is open', async () => {
    const label = (
      defaultMessages as unknown as Record<string, Record<string, string>>
    ).HumanChatPanel!.openPanel!;
    await act(async () => {
      render(<HostTree open={false} withButton />);
    });
    const button = screen.getByRole('button', { name: label });
    // No call dot: hosts have no calls.
    expect(button.parentElement?.querySelector('.animate-ping')).toBeNull();
    await act(async () => {
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(document.querySelector('[data-sidebar="sidebar"]')).not.toBeNull();
    expect(screen.queryByText(CRASH_TEXT)).toBeNull();
    expect(screen.queryByRole('button', { name: label })).toBeNull();
  });
});
