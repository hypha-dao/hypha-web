// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let auth = { isAuthenticated: false, isLoading: false };
let theme = 'light';
const login = vi.fn();
const logout = vi.fn();
const setTheme = vi.fn();
const meRead = vi.fn();

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: theme, setTheme }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ ...auth, login, logout }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => {
    meRead();
    return { person: { avatarUrl: '/me.png', name: 'Ada' }, isLoading: false };
  },
}));
vi.mock('@hypha-platform/epics', () => ({
  APP_CHROME_AVATAR_TRIGGER: 'avatar-trigger',
  PersonAvatar: ({ avatarSrc }: { avatarSrc?: string }) => (
    <img alt="me" src={avatarSrc} />
  ),
}));
// The menu's content is drawn open: this tests what it holds, not Radix.
vi.mock('@hypha-platform/ui', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuItem: ({
    children,
    onSelect,
  }: {
    children: React.ReactNode;
    onSelect?: () => void;
  }) => (
    <button type="button" role="menuitem" onClick={onSelect}>
      {children}
    </button>
  ),
}));
vi.mock('../language-control', () => ({
  WhiteLabelLanguageControl: ({ variant }: { variant: string }) => (
    <div data-testid="language" data-variant={variant} />
  ),
}));

import { WhiteLabelProfileMenu } from '../profile-menu';

const items = () => screen.queryAllByRole('menuitem').map((b) => b.textContent);
const trigger = () =>
  document.querySelector('[data-wl-profile-trigger]') as HTMLElement;

describe('white-label profile menu', () => {
  beforeEach(() => {
    auth = { isAuthenticated: false, isLoading: false };
    theme = 'light';
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('read-only host (no login): language and theme only, no sign in or out', () => {
    render(<WhiteLabelProfileMenu showAuthControl={false} />);
    expect(screen.getByTestId('language').getAttribute('data-variant')).toBe(
      'menu',
    );
    expect(items()).toEqual(['switchToDarkMode']);
    expect(meRead).not.toHaveBeenCalled();
  });

  it('login host, signed out: Sign in, language, theme; sign in calls login', () => {
    render(<WhiteLabelProfileMenu showAuthControl />);
    expect(items()).toEqual(['signIn', 'switchToDarkMode']);
    expect(screen.getByTestId('language')).toBeTruthy();
    fireEvent.click(screen.getByText('signIn'));
    expect(login).toHaveBeenCalled();
    expect(meRead).not.toHaveBeenCalled();
  });

  it('login host, signed in: the profile picture, sign out stays on the host', () => {
    auth = { isAuthenticated: true, isLoading: false };
    render(<WhiteLabelProfileMenu showAuthControl />);
    expect(screen.getByAltText('me').getAttribute('src')).toBe('/me.png');
    expect(items()).toEqual(['switchToDarkMode', 'logout']);
    fireEvent.click(screen.getByText('logout'));
    // `false`: no redirect to the main app's network page.
    expect(logout).toHaveBeenCalledWith(false);
  });

  it('theme row switches both ways', () => {
    render(<WhiteLabelProfileMenu showAuthControl={false} />);
    fireEvent.click(screen.getByText('switchToDarkMode'));
    expect(setTheme).toHaveBeenCalledWith('dark');
    cleanup();
    theme = 'dark';
    render(<WhiteLabelProfileMenu showAuthControl={false} />);
    fireEvent.click(screen.getByText('switchToLightMode'));
    expect(setTheme).toHaveBeenCalledWith('light');
  });

  it('while the sign-in state loads: no sign in / out rows and the same trigger size, so nothing shifts', () => {
    auth = { isAuthenticated: false, isLoading: true };
    render(<WhiteLabelProfileMenu showAuthControl />);
    expect(items()).toEqual(['switchToDarkMode']);
    const loading = trigger().className;
    cleanup();
    auth = { isAuthenticated: false, isLoading: false };
    render(<WhiteLabelProfileMenu showAuthControl />);
    const out = trigger().className;
    cleanup();
    auth = { isAuthenticated: true, isLoading: false };
    render(<WhiteLabelProfileMenu showAuthControl />);
    const inn = trigger().className;
    // One footprint (the box comes from the shared 36px chrome class) in all states.
    for (const cls of [loading, out, inn])
      expect(cls).toContain('avatar-trigger');
    expect(loading).toBe(out);
  });
});
