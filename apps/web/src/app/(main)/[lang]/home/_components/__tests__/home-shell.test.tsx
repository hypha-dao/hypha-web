// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { translate } from './home-test-utils';

type FakeModalProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** Stands in for the chat modal: closing it runs the dialog's close focus step. */
function FakeChatModal({
  open,
  onOpenChange,
  onCloseAutoFocus,
}: FakeModalProps) {
  if (!open) return null;
  return (
    <div role="dialog">
      <button
        type="button"
        onClick={() => {
          onOpenChange?.(false);
          onCloseAutoFocus?.(new Event('focusout', { cancelable: true }));
        }}
      >
        close-chat
      </button>
    </div>
  );
}

vi.mock('next/dynamic', () => ({ default: () => FakeChatModal }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('next-intl', () => ({ useTranslations: () => translate }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: null, isLoadingJwt: false }),
}));
vi.mock('@hypha-platform/core/use-me', () => ({
  useMe: () => ({ person: null, isLoading: false, revalidate: vi.fn() }),
}));
vi.mock('@hypha-platform/epics', () => ({
  resolveSpaceDisplayLogoUrl: () => null,
}));
vi.mock('@hypha-platform/epics/boot-hold', () => ({
  useBootHold: () => undefined,
}));
vi.mock('@hypha-platform/epics/member-home-phase', () => ({
  resolveMemberHomeGreetingName: () => null,
  resolveMemberHomePhase: () => 'ready',
}));
vi.mock('@hypha-platform/epics/member-home-people', () => ({
  MemberHomePeople: () => null,
}));
vi.mock('@hypha-platform/epics/member-home-person-actions', () => ({
  useMemberHomePersonActions: () => ({
    chat: { register: () => undefined, invoke: async () => false },
    call: { register: () => undefined, invoke: async () => false },
    video: { register: () => undefined, invoke: async () => false },
    reach: {
      chat: async () => false,
      call: async () => false,
      video: async () => false,
    },
  }),
}));
vi.mock('@hypha-platform/epics/user-space-state', () => ({
  UserSpaceState: { NOT_LOGGED_IN: 'NOT_LOGGED_IN' },
}));
vi.mock('@hypha-platform/ui', () => ({
  Button: (props: React.ComponentProps<'button'>) => <button {...props} />,
  Container: (props: React.ComponentProps<'div'>) => <div {...props} />,
  Heading: (props: React.ComponentProps<'h1'>) => <h1 {...props} />,
}));
vi.mock('../use-home-feed', () => ({ useHomeFeed: () => ({}) }));

import { HomeShell } from '../home-shell';

describe('HomeShell chat trigger', () => {
  afterEach(cleanup);

  it('does not claim min-h-full so short pages leave room for the sticky footer', () => {
    const { container } = render(
      <HomeShell lang="en" chatGreeting="greeting">
        <p>content</p>
      </HomeShell>,
    );
    const shell = container.firstElementChild as HTMLElement;
    expect(shell.className.split(/\s+/)).not.toContain('min-h-full');
  });

  it('shows the Hypha AI Sparkles mark on the rail and inline triggers', () => {
    render(
      <HomeShell lang="en" chatGreeting="greeting">
        <p>content</p>
      </HomeShell>,
    );
    const triggers = screen.getAllByTestId('home-chat-trigger');
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) {
      expect(trigger.querySelector('svg.lucide-sparkles')).not.toBeNull();
      expect(trigger.querySelector('svg.lucide-panel-left')).toBeNull();
    }
  });

  it('returns focus to the control that opened Hypha AI', () => {
    render(
      <HomeShell lang="en" chatGreeting="greeting">
        <p>content</p>
      </HomeShell>,
    );
    const [railTrigger, inlineTrigger] =
      screen.getAllByTestId('home-chat-trigger');
    inlineTrigger!.focus();
    fireEvent.click(inlineTrigger!);
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'close-chat' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(inlineTrigger);
    expect(document.activeElement).not.toBe(railTrigger);
  });
});
