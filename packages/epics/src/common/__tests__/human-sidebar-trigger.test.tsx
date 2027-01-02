// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The chat button of the top bar. It works with the chat panel closed and
 * its body not loaded: the unread-mention dot and the call-elsewhere badge
 * read the panel context and the call registry, not the panel. `onOpenIntent`
 * tells the shell an open is likely; it opens nothing.
 */
const env = vi.hoisted(() => ({
  open: false,
  unreadMentionCount: 0,
  callsElsewhere: [] as { roomId: string }[],
  openHumanChatPanel: (() => {}) as (options?: unknown) => void,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/dho/garden-space-5d1e/agreements',
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@hypha-platform/ui', () => ({
  useCompactPanelsMode: () => false,
  useIsMobile: () => false,
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: null }),
}));
vi.mock('../human-chat-panel-context', () => ({
  useAiPanel: () => ({
    open: false,
    overlayVisible: false,
    closeAiPanel: () => {},
  }),
  useHumanChatPanel: () => ({
    open: env.open,
    toggle: () => {},
    openHumanChatPanel: (options?: unknown) => env.openHumanChatPanel(options),
    focusedSpaceChat: null,
    unreadMentionCount: env.unreadMentionCount,
  }),
}));
vi.mock('../use-is-space-context', () => ({
  showsHumanChatIcon: () => true,
  useIsNetworkContext: () => false,
  useIsSpaceContext: () => true,
}));
vi.mock('../global-call-dock-api', () => ({
  useGlobalCallDock: () => ({ activeRoomId: null }),
}));
vi.mock('../human-chat-panel/use-call-membership-registry', () => ({
  useCallMembershipRegistry: () => env.callsElsewhere,
}));
vi.mock('../use-open-space-public-chat', () => ({
  useOpenSpacePublicChat: () => ({
    openPublicChat: async () => {},
    opening: false,
    error: null,
  }),
}));

import { HumanSidebarTrigger } from '../human-sidebar-trigger';

beforeEach(() => {
  env.open = false;
  env.unreadMentionCount = 0;
  env.callsElsewhere = [];
  env.openHumanChatPanel = () => {};
});
afterEach(cleanup);

describe('HumanSidebarTrigger', () => {
  it('reports the pointer and the keyboard focus as an intent to open, and opens nothing', () => {
    const onOpenIntent = vi.fn();
    const opened = vi.fn();
    env.openHumanChatPanel = opened;
    render(<HumanSidebarTrigger onOpenIntent={onOpenIntent} />);
    const button = screen.getByRole('button');

    fireEvent.pointerEnter(button);
    expect(onOpenIntent).toHaveBeenCalledTimes(1);
    fireEvent.focus(button);
    expect(onOpenIntent).toHaveBeenCalledTimes(2);
    expect(opened).not.toHaveBeenCalled();
  });

  it('opens the Messages inbox on click, with or without an intent handler', () => {
    const opened = vi.fn();
    env.openHumanChatPanel = opened;
    const view = render(<HumanSidebarTrigger />);
    fireEvent.pointerEnter(screen.getByRole('button'));
    fireEvent.focus(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('button'));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenLastCalledWith({ spaceRoom: 'messages' });

    view.rerender(<HumanSidebarTrigger onOpenIntent={() => {}} />);
    fireEvent.click(screen.getByRole('button'));
    expect(opened).toHaveBeenCalledTimes(2);
    expect(opened).toHaveBeenLastCalledWith({ spaceRoom: 'messages' });
  });

  it('shows the unread-mention dot while the panel is closed', () => {
    env.unreadMentionCount = 3;
    render(<HumanSidebarTrigger />);
    expect(screen.getByTestId('human-chat-unread-mention-dot')).toBeTruthy();
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe(
      'openPanelWithUnreadMentions',
    );
  });

  it('shows no dot without unread mentions', () => {
    render(<HumanSidebarTrigger />);
    expect(screen.queryByTestId('human-chat-unread-mention-dot')).toBeNull();
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe(
      'openPanel',
    );
  });

  it('shows the call-elsewhere badge while the panel is closed, unless calls are off', () => {
    env.callsElsewhere = [{ roomId: '!room-elsewhere-41d7:example' }];
    const view = render(<HumanSidebarTrigger />);
    expect(view.container.querySelector('.animate-ping')).not.toBeNull();

    view.rerender(<HumanSidebarTrigger calls={false} />);
    expect(view.container.querySelector('.animate-ping')).toBeNull();
  });

  it('is not rendered while the panel is open', () => {
    env.open = true;
    const view = render(<HumanSidebarTrigger onOpenIntent={() => {}} />);
    expect(view.container.innerHTML).toBe('');
  });
});
