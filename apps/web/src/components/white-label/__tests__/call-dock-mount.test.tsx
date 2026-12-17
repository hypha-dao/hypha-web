// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';

/**
 * Calls on a host: the real call engine and floating window
 * (`WhiteLabelCallDock`), the real chat panel, the Space's join banner and
 * the chat button, mounted under the context providers the white-label root
 * layout mounts (see `app/(wl)/layout.tsx`), with the partner site's `calls`
 * switch on and off. Only the edges are replaced: the router, the network,
 * the media query and the notification sender. Nothing may fall into a crash
 * fallback or log a crash. For the window's own controls, the engine's
 * published value is overlaid with a connected call (no media servers here).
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
// The main app's call-started sender (a Server Action behind it).
const mainAppSend = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@hypha-platform/notifications/client', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  useSendNotifications: () => ({ notifyCallStarted: mainAppSend }),
}));

const connected = vi.hoisted(() => ({
  call: null as Record<string, unknown> | null,
}));
vi.mock('@hypha-platform/epics/call-dock-api', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/epics/call-dock-api')
  >();
  return {
    ...actual,
    publishCallDock: (value: object) =>
      actual.publishCallDock(
        connected.call ? { ...value, ...connected.call } : value,
      ),
  };
});

import { defaultMessages } from '@hypha-platform/i18n/messages';
import { AnonymousAuthProvider } from '@hypha-platform/authentication';
import { TooltipProvider } from '@hypha-platform/ui';
import {
  ActionCapabilitiesProvider,
  HumanSidebarTrigger,
  MemberPresenceProvider,
  PanelProviders,
  SpaceCallJoinHeroBanner,
  SpacesRailProvider,
  useGlobalCallDock,
  useHumanChatPanel,
  useMemberCallsEnabled,
} from '@hypha-platform/epics';
import { resetCallDockForTests } from '@hypha-platform/epics/call-dock-api';

import { WhiteLabelProvider } from '../white-label-provider';
import { WhiteLabelChatPanel, useHostSendNotifications } from '../chat-panel';
import { WhiteLabelCallDock } from '../call-dock';
import { ConnectedGlobalCallDock } from '../../connected-global-call-dock';
import { CallDockEngine } from '../../call-dock-engine';

const MESSAGES = defaultMessages as unknown as Record<
  string,
  Record<string, string>
>;
const CRASH_TEXT = MESSAGES.HumanChatPanel!.chatThreadCrashedDescription!;

/** What the probe saw. The live engine publishes its connection quality. */
const seen: { engineLive?: boolean; calls?: boolean; sends?: boolean } = {};

function Probe() {
  const dock = useGlobalCallDock() as unknown as Record<string, unknown>;
  seen.engineLive = typeof dock.connectionQuality === 'object';
  seen.calls = useMemberCallsEnabled();
  const sender = useHostSendNotifications({ authToken: 'token' });
  seen.sends = sender.notifyCallStarted === mainAppSend;
  return null;
}

function OpenOnMount() {
  const { openHumanChatPanel } = useHumanChatPanel();
  React.useEffect(() => {
    openHumanChatPanel();
  }, [openHumanChatPanel]);
  return null;
}

function HostTree({
  calls,
  callRecording = false,
  dock = <WhiteLabelCallDock />,
}: {
  calls: boolean;
  callRecording?: boolean;
  dock?: React.ReactNode;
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
          now={new Date('2026-12-16T12:00:00Z')}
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
                tabs: ['overview', 'messages', 'members'],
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
                  calls,
                  callRecording,
                }}
              >
                <MemberPresenceProvider>
                  <PanelProviders>
                    <SpacesRailProvider>
                      <OpenOnMount />
                      <Probe />
                      <HumanSidebarTrigger calls={calls} />
                      <WhiteLabelChatPanel spaceSlug="test-space" lang="en">
                        {calls ? (
                          <SpaceCallJoinHeroBanner
                            spaceSlug="test-space"
                            chatRoomId="!room:matrix.example"
                            web3SpaceId={1}
                            spaceTitle="Test Space"
                          />
                        ) : null}
                        <p>page</p>
                      </WhiteLabelChatPanel>
                      {calls ? dock : null}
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
  connected.call = null;
  resetCallDockForTests();
  for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
});

async function mount(
  calls: boolean,
  options: { callRecording?: boolean; dock?: React.ReactNode } = {},
) {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await act(async () => {
    render(<HostTree calls={calls} {...options} />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const crashLogs = errors.mock.calls.filter((args) =>
    args.some((arg) => /crash|error boundary/i.test(String(arg))),
  );
  errors.mockRestore();
  return crashLogs;
}

describe('calls on a host with login', () => {
  it('switch on: the engine, the window, the panel and the banner mount without a crash', async () => {
    const crashLogs = await mount(true);
    expect(crashLogs).toEqual([]);
    expect(screen.queryByText(CRASH_TEXT)).toBeNull();
    expect(document.querySelector('[data-sidebar="sidebar"]')).not.toBeNull();
    expect(seen.engineLive).toBe(true);
    expect(seen.calls).toBe(true);
    // The host sends call-started notifications with the main app's sender.
    expect(seen.sends).toBe(true);
  });

  it('switch off: no engine, the panel still opens, nothing is sent', async () => {
    const crashLogs = await mount(false);
    expect(crashLogs).toEqual([]);
    expect(screen.queryByText(CRASH_TEXT)).toBeNull();
    expect(document.querySelector('[data-sidebar="sidebar"]')).not.toBeNull();
    expect(seen.engineLive).toBe(false);
    expect(seen.calls).toBe(false);
    expect(seen.sends).toBe(false);
  });
});

describe('the window of a connected call on a host', () => {
  const inCall = (dockMode: 'thumbnail' | 'fullscreen') => {
    connected.call = {
      activeRoomId: '!room:matrix.example',
      activeSpaceSlug: 'test-space',
      showFloatingDock: true,
      dockMode,
      callState: 'connected',
      callKind: 'video',
      roomGroupCallDeviceCount: 1,
    };
  };
  const callWindow = () =>
    document.querySelector('[data-testid="global-call-dock"]');
  const buttons = () =>
    Array.from(callWindow()?.querySelectorAll('button') ?? []).map(
      (button) => button.getAttribute('aria-label') ?? '',
    );
  const spaceLabel = MESSAGES.GlobalCallDock!.openSpaceLabel!;
  const leaveLabel = MESSAGES.HumanChatPanel!.callLeave!;
  const hasRecordMenu = () =>
    buttons().some((label) =>
      label.startsWith(`${MESSAGES.HumanChatPanel!.callCaptureLabel!}:`),
    );

  it('has no Space button; the main app’s window, in the same call, has it', async () => {
    inCall('thumbnail');
    expect(await mount(true)).toEqual([]);
    expect(buttons()).toContain(leaveLabel);
    expect(buttons()).not.toContain(spaceLabel);
    cleanup();
    resetCallDockForTests();

    await mount(true, {
      dock: (
        <>
          <CallDockEngine />
          <ConnectedGlobalCallDock />
        </>
      ),
    });
    expect(buttons()).toContain(spaceLabel);
  });

  it('offers the record menu only where the partner site has recording on', async () => {
    inCall('fullscreen');
    expect(await mount(true, { callRecording: true })).toEqual([]);
    expect(buttons()).toContain(leaveLabel);
    expect(hasRecordMenu()).toBe(true);
    cleanup();
    resetCallDockForTests();

    expect(await mount(true, { callRecording: false })).toEqual([]);
    expect(buttons()).toContain(leaveLabel);
    expect(hasRecordMenu()).toBe(false);
  });
});
