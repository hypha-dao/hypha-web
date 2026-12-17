// @vitest-environment jsdom
import * as React from 'react';
import { renderToString } from 'react-dom/server';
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
const chatButton = vi.fn();
let callsOn = false;
vi.mock('@hypha-platform/epics', () => ({
  useMemberCallsEnabled: () => callsOn,
  APP_CHROME_AVATAR_TRIGGER: 'avatar-trigger',
  APP_CHROME_ICON_TRIGGER: 'icon-trigger',
  HumanSidebarTrigger: (props: { calls?: boolean }) => {
    chatButton(props);
    return <span data-testid="chat" />;
  },
  PersonAvatar: ({ avatarSrc }: { avatarSrc?: string }) => (
    <img alt="me" src={avatarSrc} />
  ),
}));
// The menu's content is drawn open: this tests what it holds, not Radix.
vi.mock('@hypha-platform/ui', () => ({
  Button: ({
    children,
    onClick,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" onClick={onClick} {...rest}>
      {children}
    </button>
  ),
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
  WhiteLabelLanguageControl: () => <div data-testid="language" />,
}));

import { WhiteLabelTopBarControls } from '../profile-menu';

const menuItems = () =>
  screen.queryAllByRole('menuitem').map((b) => b.textContent);
const q = (selector: string) =>
  document.querySelector(selector) as HTMLElement | null;
/** The controls in order, by their marker (language first). */
const order = () =>
  Array.from(
    q('[data-wl-top-bar-controls]')?.children ?? [],
    (el) =>
      (el as HTMLElement).dataset.testid ??
      Object.keys((el as HTMLElement).dataset).join(','),
  );

describe('white-label top-bar controls', () => {
  beforeEach(() => {
    auth = { isAuthenticated: false, isLoading: false };
    theme = 'light';
    callsOn = false;
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('read-only host (no login): the language button, then a theme button; no account', () => {
    render(<WhiteLabelTopBarControls showAuthControl={false} />);
    expect(order()).toEqual(['language', 'wlThemeToggle']);
    expect(q('[data-wl-sign-in]')).toBeNull();
    expect(q('[data-wl-profile-trigger]')).toBeNull();
    expect(meRead).not.toHaveBeenCalled();
  });

  it('login host, signed out: language, theme, Sign in; sign in calls login', () => {
    render(<WhiteLabelTopBarControls showAuthControl />);
    expect(order()).toEqual(['language', 'wlThemeToggle', 'wlSignIn']);
    fireEvent.click(screen.getByText('signIn'));
    expect(login).toHaveBeenCalled();
    expect(meRead).not.toHaveBeenCalled();
  });

  it('login host, signed in: language, then the profile picture; its menu holds theme and sign out', () => {
    auth = { isAuthenticated: true, isLoading: false };
    render(<WhiteLabelTopBarControls showAuthControl />);
    expect(order()[0]).toBe('language');
    expect(q('[data-wl-profile-trigger]')).not.toBeNull();
    expect(q('[data-wl-theme-toggle]')).toBeNull();
    expect(screen.getByAltText('me').getAttribute('src')).toBe('/me.png');
    expect(menuItems()).toEqual(['switchToDarkMode', 'logout']);
    fireEvent.click(screen.getByText('logout'));
    // `false`: no redirect to the main app's network page.
    expect(logout).toHaveBeenCalledWith(false);
  });

  it('login host with chat, signed in: language, the chat button (no call dot), then the profile picture', () => {
    auth = { isAuthenticated: true, isLoading: false };
    render(<WhiteLabelTopBarControls showAuthControl chatOn />);
    expect(order()[0]).toBe('language');
    expect(order()[1]).toBe('chat');
    expect(q('[data-wl-profile-trigger]')).not.toBeNull();
    expect(chatButton).toHaveBeenCalledWith({ calls: false });
  });

  it('the chat button gets the call dot where the partner site has calls on', () => {
    auth = { isAuthenticated: true, isLoading: false };
    callsOn = true;
    render(<WhiteLabelTopBarControls showAuthControl chatOn />);
    expect(chatButton).toHaveBeenCalledWith({ calls: true });
  });

  it('no chat button signed out, without chat, or without login', () => {
    render(<WhiteLabelTopBarControls showAuthControl chatOn />);
    expect(screen.queryByTestId('chat')).toBeNull();
    cleanup();
    auth = { isAuthenticated: true, isLoading: false };
    render(<WhiteLabelTopBarControls showAuthControl />);
    expect(screen.queryByTestId('chat')).toBeNull();
    cleanup();
    render(<WhiteLabelTopBarControls showAuthControl={false} chatOn />);
    expect(screen.queryByTestId('chat')).toBeNull();
    expect(chatButton).not.toHaveBeenCalled();
  });

  it("the server's render does not depend on the stored theme (no hydration error)", () => {
    theme = 'dark';
    const html = renderToString(
      <WhiteLabelTopBarControls showAuthControl={false} />,
    );
    expect(html).toContain('switchToDarkMode');
    expect(html).not.toContain('switchToLightMode');
  });

  it('theme switches both ways (button and menu row)', () => {
    render(<WhiteLabelTopBarControls showAuthControl={false} />);
    fireEvent.click(q('[data-wl-theme-toggle]')!);
    expect(setTheme).toHaveBeenCalledWith('dark');
    cleanup();
    theme = 'dark';
    auth = { isAuthenticated: true, isLoading: false };
    render(<WhiteLabelTopBarControls showAuthControl />);
    fireEvent.click(screen.getByText('switchToLightMode'));
    expect(setTheme).toHaveBeenCalledWith('light');
  });

  it('while the sign-in state loads: a placeholder as wide as the signed-out controls, so a signed-out visitor sees no shift', () => {
    auth = { isAuthenticated: false, isLoading: true };
    render(<WhiteLabelTopBarControls showAuthControl />);
    const slot = q('[data-wl-account-loading]') as HTMLElement;
    expect(slot.className).toContain('h-[36px]');
    expect(q('[data-wl-sign-in]')).toBeNull();
    expect(q('[data-wl-profile-trigger]')).toBeNull();
    expect(meRead).not.toHaveBeenCalled();
    const loadingWidth = Number.parseInt(slot.style.width, 10);
    cleanup();

    // Loading -> signed out: the theme button (36) + gap (8) + Sign in.
    auth = { isAuthenticated: false, isLoading: false };
    render(<WhiteLabelTopBarControls showAuthControl />);
    const signIn = q('[data-wl-sign-in]') as HTMLElement;
    const theme = q('[data-wl-theme-toggle]') as HTMLElement;
    expect(theme).not.toBeNull();
    expect(36 + 8 + Number.parseInt(signIn.style.width, 10)).toBe(loadingWidth);
  });
});
