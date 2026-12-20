// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  isAuthenticated: true,
  setPanelAvailable: vi.fn(),
  open: false,
  calls: false,
  callRecording: false,
  panel: vi.fn((_props: { capabilities: Record<string, boolean> }) => null),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isAuthenticated: harness.isAuthenticated }),
}));
vi.mock('@hypha-platform/epics', () => ({
  ChatSidePanel: ({
    children,
    panel,
  }: {
    children: React.ReactNode;
    panel: React.ReactNode;
  }) => (
    <div>
      {children}
      {panel}
      <div data-side="right">
        <div data-sidebar-gap data-testid="gap" />
      </div>
    </div>
  ),
  HumanRightPanel: harness.panel,
  mainAppChatRoutes: () => ({}),
  useAgentRepliesEnabled: () => false,
  useCallRecordingEnabled: () => harness.callRecording,
  useMemberCallsEnabled: () => harness.calls,
  useHumanChatPanel: () => ({
    open: harness.open,
    openHumanChatPanel: () => {},
    closeHumanChatPanel: () => {},
    setPanelAvailable: harness.setPanelAvailable,
  }),
}));
vi.mock('@hypha-platform/core/hook-registry', () => ({
  HookRegistryProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@hypha-platform/i18n', () => ({ routing: { locales: ['en'] } }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@hypha-platform/notifications/client', () => ({
  useSendNotifications: () => ({ notifyCallStarted: async () => {} }),
}));
vi.mock('@web/hooks/use-members', () => ({ useMembers: () => ({}) }));
vi.mock('../white-label-provider', () => ({
  useWhiteLabel: () => null,
  useWhiteLabelNavigate: () => () => {},
}));

import { WhiteLabelChatPanel } from '../chat-panel';

let resized: () => void = () => {};
globalThis.ResizeObserver = class {
  constructor(callback: () => void) {
    resized = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const tree = (
  <WhiteLabelChatPanel spaceSlug="test-space" lang="en">
    <p>page</p>
  </WhiteLabelChatPanel>
);

afterEach(() => {
  cleanup();
  harness.isAuthenticated = true;
  harness.setPanelAvailable.mockReset();
  harness.open = false;
  harness.calls = false;
  harness.callRecording = false;
  harness.panel.mockClear();
  vi.restoreAllMocks();
});

describe('the right panel on a host', () => {
  it('is available to the page while signed in, and not after it unmounts', () => {
    const { unmount } = render(tree);
    expect(harness.setPanelAvailable).toHaveBeenLastCalledWith(true);
    unmount();
    expect(harness.setPanelAvailable).toHaveBeenLastCalledWith(false);
  });

  it('is not available signed out', () => {
    harness.isAuthenticated = false;
    render(tree);
    expect(harness.setPanelAvailable).not.toHaveBeenCalledWith(true);
  });

  it("offers calls and their recording by the partner site's switches", () => {
    harness.open = true;
    for (const [calls, callRecording] of [
      [false, false],
      [true, false],
      [true, true],
    ] as const) {
      harness.calls = calls;
      harness.callRecording = callRecording;
      harness.panel.mockClear();
      render(tree);
      expect(harness.panel.mock.calls[0]?.[0].capabilities).toMatchObject({
        calls,
        callCapture: callRecording,
      });
      cleanup();
    }
  });

  it('publishes the width it takes for overlays, and clears it on unmount', () => {
    let width = 0;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ width } as DOMRect),
    );
    const root = document.documentElement;
    const { unmount } = render(tree);
    expect(root.style.getPropertyValue('--sidebar-right-width')).toBe('0px');
    width = 320;
    resized();
    expect(root.style.getPropertyValue('--sidebar-right-width')).toBe('320px');
    unmount();
    expect(root.style.getPropertyValue('--sidebar-right-width')).toBe('');
  });
});
