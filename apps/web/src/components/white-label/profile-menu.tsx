'use client';

import * as React from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import { useMe } from '@hypha-platform/core/client';
import {
  APP_CHROME_AVATAR_TRIGGER,
  APP_CHROME_ICON_TRIGGER,
  HumanSidebarTrigger,
  useMemberCallsEnabled,
  PersonAvatar,
} from '@hypha-platform/epics';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';

import { WhiteLabelLanguageControl } from './language-control';

const ROW_CLASS =
  'flex min-h-10 w-full cursor-pointer items-center gap-2 px-3 text-2 text-foreground [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-muted-foreground';

/**
 * The white-label top-bar controls, as in the main app: the language button,
 * the chat button (signed in, on a host whose chat runs), then the account.
 * Signed in, the profile picture opens light / dark and sign out.
 * Signed out on a host with login, a theme button and Sign in. A read-only
 * host (no login) and the frame have no account: the theme button only.
 *
 * Not `ConnectedButtonProfile`: that one needs Privy (a read-only host has
 * none) and links to member areas a host does not serve. Wallet is not here:
 * a separate step of the white-label epic.
 */
export function WhiteLabelTopBarControls({
  showAuthControl,
  chatOn = false,
}: {
  showAuthControl: boolean;
  /** The chat engine and panel run here (a host with login, Messages shown). */
  chatOn?: boolean;
}) {
  return (
    <div className="flex items-center gap-2" data-wl-top-bar-controls>
      <WhiteLabelLanguageControl />
      {showAuthControl && chatOn ? <ChatButton /> : null}
      {showAuthControl ? <AccountControl /> : <ThemeButton />}
    </div>
  );
}

/**
 * The main app's chat button: opens the Messages list in the right-hand panel,
 * with the unread-mention dot. Signed in only; the call dot only where the
 * partner site has calls on. It hides itself while the panel is open, as in
 * the main app.
 */
function ChatButton() {
  const { isAuthenticated } = useAuthentication();
  const calls = useMemberCallsEnabled();
  if (!isAuthenticated) return null;
  return <HumanSidebarTrigger calls={calls} />;
}

function useThemeToggle() {
  const t = useTranslations('Navigation');
  const { resolvedTheme, setTheme } = useTheme();
  // The server does not know the stored theme: the first render matches it,
  // so a visitor with dark mode gets no hydration error.
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === 'dark';
  return {
    dark,
    label: dark ? t('switchToLightMode') : t('switchToDarkMode'),
    toggle: () => setTheme(dark ? 'light' : 'dark'),
  };
}

function ThemeButton() {
  const { dark, label, toggle } = useThemeToggle();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      data-wl-theme-toggle
      className={APP_CHROME_ICON_TRIGGER}
    >
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </button>
  );
}

/**
 * The signed-out footprint, in px: the theme button, the gap between controls
 * (`gap-2`) and a Sign in button of fixed width. While the sign-in state loads
 * a placeholder of the same width holds the place, so a signed-out visitor
 * (most visitors of a partner host) sees nothing move. As in the main app,
 * which also shows a fixed-width loader before its Sign in buttons. A
 * signed-in visitor gets one small step (the picture is narrower).
 * Inline sizes: the shared stylesheet is not generated from classes that only
 * `apps/web` uses.
 */
const SIGN_IN_WIDTH_PX = 88;
const SIGNED_OUT_WIDTH_PX = 36 + 8 + SIGN_IN_WIDTH_PX;

/** A host with login: loading, signed in, or signed out. */
function AccountControl() {
  const t = useTranslations('Navigation');
  const { isAuthenticated, isLoading, login } = useAuthentication();

  if (isLoading) {
    return (
      <span
        aria-hidden
        data-wl-account-loading
        className="block h-[36px] shrink-0"
        style={{ width: SIGNED_OUT_WIDTH_PX }}
      />
    );
  }
  if (isAuthenticated) return <ProfileMenu />;
  return (
    <>
      <ThemeButton />
      <Button
        onClick={() => void login()}
        data-wl-sign-in
        style={{ width: SIGN_IN_WIDTH_PX }}
      >
        {t('signIn')}
      </Button>
    </>
  );
}

/** The signed-in person's photo and menu. `useMe` reads `/me` (signed in only). */
function ProfileMenu() {
  const t = useTranslations('Navigation');
  const { logout } = useAuthentication();
  const { person, isLoading } = useMe();
  const theme = useThemeToggle();

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('myProfile')}
          aria-haspopup="menu"
          data-wl-profile-trigger
          className={APP_CHROME_AVATAR_TRIGGER}
        >
          <PersonAvatar
            size="toolbar"
            shape="square"
            avatarSrc={person?.avatarUrl ?? undefined}
            userName={person?.name ?? undefined}
            isLoading={isLoading && !person}
            showPresence={false}
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="z-[120] min-w-[12rem] rounded-none border border-border/90 p-0"
      >
        <DropdownMenuItem className={ROW_CLASS} onSelect={theme.toggle}>
          {theme.dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
          {theme.label}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Sign out stays on the host: the main app's default (redirect to its
            network page) would leave the Space. */}
        <DropdownMenuItem
          className={ROW_CLASS}
          onSelect={() => void logout(false)}
        >
          <LogOut aria-hidden />
          {t('logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
