// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { translate } from './home-test-utils';

type FakeModalProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Stands in for the chat modal. As a dialog does, it takes focus when it
 * opens, and closing it runs the dialog's close focus step.
 */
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
        ref={(button) => button?.focus()}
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

  it('sizes the trigger like the shared button beside it, and the greeting leaves that room', () => {
    render(
      <HomeShell lang="en" chatGreeting="greeting">
        <p>content</p>
      </HomeShell>,
    );
    // CUSTOMIZE HOME is the shared Button: 40px tall (`h-10`).
    const button = readFileSync(
      resolve(
        __dirname,
        '../../../../../../../../../packages/ui/src/button.tsx',
      ),
      'utf8',
    );
    expect(button).toMatch(/default: 'h-10 min-h-10 /);
    for (const trigger of screen.getAllByTestId('home-chat-trigger')) {
      const classes = trigger.className.split(/\s+/);
      expect(classes).toContain('size-10');
      // `size-9` is 64px in this theme (`--spacing-9`), not 36px.
      expect(classes).not.toContain('size-9');
    }
    const css = readFileSync(resolve(__dirname, '../home-feed.css'), 'utf8');
    expect(css).toContain('--home-chat-trigger: 2.5rem;');
    expect(css).not.toContain('--spacing-9');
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
    // The dialog owns focus while it is open: the opener has lost it, so
    // only a deliberate step can give it back.
    const close = screen.getByRole('button', { name: 'close-chat' });
    expect(document.activeElement).toBe(close);

    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(inlineTrigger);
    expect(document.activeElement).not.toBe(railTrigger);
  });
});
