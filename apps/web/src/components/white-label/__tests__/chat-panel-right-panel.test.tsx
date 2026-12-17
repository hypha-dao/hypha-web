// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  isAuthenticated: true,
  setPanelAvailable: vi.fn(),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isAuthenticated: harness.isAuthenticated }),
}));
vi.mock('@hypha-platform/epics', () => ({
  ChatSidePanel: ({ children }: { children: React.ReactNode }) => (
    <div>
      {children}
      <div data-side="right">
        <div data-sidebar-gap data-testid="gap" />
      </div>
    </div>
  ),
  HumanRightPanel: () => null,
  mainAppChatRoutes: () => ({}),
  useAgentRepliesEnabled: () => false,
  useMemberCallsEnabled: () => false,
  useHumanChatPanel: () => ({
    open: false,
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
