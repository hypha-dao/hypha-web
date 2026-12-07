'use client';

import * as React from 'react';
import { LogIn, LogOut, Moon, Sun, UserIcon } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import { useMe } from '@hypha-platform/core/client';
import { APP_CHROME_AVATAR_TRIGGER, PersonAvatar } from '@hypha-platform/epics';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { WhiteLabelLanguageControl } from './language-control';

const ROW_CLASS =
  'flex min-h-10 w-full cursor-pointer items-center gap-2 px-3 text-2 text-foreground [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-muted-foreground';

/** The signed-in person's photo. Mounted only when signed in: `useMe` reads `/me`. */
function SignedInAvatar() {
  const { person, isLoading } = useMe();
  return (
    <PersonAvatar
      size="toolbar"
      shape="square"
      avatarSrc={person?.avatarUrl ?? undefined}
      userName={person?.name ?? undefined}
      isLoading={isLoading && !person}
      showPresence={false}
    />
  );
}

/**
 * The host's profile menu, in the top bar (the main app's profile button,
 * reduced to what a host can serve): sign in / sign out (a host with login
 * only), language and theme. The trigger is one 36px square in every state
 * (loading, signed out, signed in), so nothing moves when the sign-in state
 * settles. Its rows are only drawn when the menu opens.
 *
 * Not `ConnectedButtonProfile`: that one needs Privy (a read-only host has
 * none), the wallet, MFA and member-area links.
 */
export function WhiteLabelProfileMenu({
  showAuthControl,
}: {
  showAuthControl: boolean;
}) {
  const t = useTranslations('Navigation');
  const { isAuthenticated, isLoading, login, logout } = useAuthentication();
  const { resolvedTheme, setTheme } = useTheme();
  const signedIn = showAuthControl && isAuthenticated;
  const dark = resolvedTheme === 'dark';

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('myProfile')}
          aria-haspopup="menu"
          data-wl-profile-trigger
          className={cn(
            APP_CHROME_AVATAR_TRIGGER,
            !signedIn && 'border border-border/70 text-muted-foreground',
          )}
        >
          {signedIn ? (
            <SignedInAvatar />
          ) : (
            <UserIcon className="size-4" strokeWidth={1.25} aria-hidden />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="z-[120] min-w-[12rem] rounded-none border border-border/90 p-0"
      >
        {showAuthControl && !isLoading && !isAuthenticated ? (
          <DropdownMenuItem className={ROW_CLASS} onSelect={() => void login()}>
            <LogIn aria-hidden />
            {t('signIn')}
          </DropdownMenuItem>
        ) : null}
        <WhiteLabelLanguageControl variant="menu" />
        <DropdownMenuItem
          className={ROW_CLASS}
          onSelect={() => setTheme(dark ? 'light' : 'dark')}
        >
          {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
          {dark ? t('switchToLightMode') : t('switchToDarkMode')}
        </DropdownMenuItem>
        {showAuthControl && !isLoading && isAuthenticated ? (
          <>
            <DropdownMenuSeparator />
            {/* Sign out stays on the host: the main app's default (redirect to
                its network page) would leave the Space. */}
            <DropdownMenuItem
              className={ROW_CLASS}
              onSelect={() => void logout(false)}
            >
              <LogOut aria-hidden />
              {t('logout')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
