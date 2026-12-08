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
 * The host's top-bar controls, as in the main app: the language button, then
 * the account. Signed in, the profile picture opens light / dark and sign out.
 * Signed out on a host with login, a theme button and Sign in. A read-only
 * host (no login) has no account: the theme button only.
 *
 * Not `ConnectedButtonProfile`: that one needs Privy (a read-only host has
 * none) and links to member areas a host does not serve. Wallet is not here:
 * a separate step of the white-label epic.
 */
export function WhiteLabelTopBarControls({
  showAuthControl,
}: {
  showAuthControl: boolean;
}) {
  return (
    <div className="flex items-center gap-2" data-wl-top-bar-controls>
      <WhiteLabelLanguageControl variant="header" />
      {showAuthControl ? <AccountControl /> : <ThemeButton />}
    </div>
  );
}

function useThemeToggle() {
  const t = useTranslations('Navigation');
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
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
 * A host with login. While the sign-in state loads, a 36px placeholder holds
 * the place of the profile picture (the signed-in case, the common one on a
 * return visit), so the language button does not move when it settles.
 */
function AccountControl() {
  const t = useTranslations('Navigation');
  const { isAuthenticated, isLoading, login } = useAuthentication();

  if (isLoading) {
    return (
      <span
        aria-hidden
        data-wl-account-loading
        className="block h-[36px] w-[36px] shrink-0"
      />
    );
  }
  if (isAuthenticated) return <ProfileMenu />;
  return (
    <>
      <ThemeButton />
      <Button onClick={() => void login()} data-wl-sign-in>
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
