'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LogOut, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useAuthentication } from '@hypha-platform/authentication';
import { useMe } from '@hypha-platform/core/client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { APP_CHROME_ICON_TRIGGER } from '../common/chrome-radius';
import { PersonAvatar } from '../people/components/person-avatar';

function shortWallet(address: string | undefined) {
  if (!address) return null;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function BuyAccountButton() {
  const t = useTranslations('Navigation');
  const { isAuthenticated, isLoading, logout, user } = useAuthentication();
  const { person, isLoading: profileLoading } = useMe();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || isLoading) {
    return <span className="size-9" aria-hidden />;
  }

  // Sign-in lives on the page, not a second header CTA.
  if (!isAuthenticated) {
    return null;
  }

  const profileName = [person?.name, person?.surname]
    .filter(Boolean)
    .join(' ')
    .trim();
  const label = user?.email ?? shortWallet(user?.wallet?.address);
  const avatarName = profileName || label || undefined;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('openProfileMenu')}
          aria-haspopup="menu"
          className="flex h-[36px] items-center gap-2 pe-2 text-foreground transition-colors duration-200 hover:bg-neutral-2"
        >
          <PersonAvatar
            size="toolbar"
            shape="square"
            avatarSrc={person?.avatarUrl}
            userName={avatarName}
            isLoading={profileLoading && !person}
            showPresence={false}
          />
          {label ? (
            <span className="hidden max-w-36 truncate text-1 sm:inline">
              {label}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="min-w-44 rounded-none"
      >
        {label || person?.avatarUrl ? (
          <div className="flex items-center gap-2 px-2 py-2">
            <PersonAvatar
              size="sm"
              shape="square"
              avatarSrc={person?.avatarUrl}
              userName={avatarName}
              showPresence={false}
            />
            {label ? (
              <p className="min-w-0 truncate text-1 text-neutral-11">{label}</p>
            ) : null}
          </div>
        ) : null}
        <DropdownMenuItem
          onClick={() => {
            void logout(false);
          }}
        >
          <LogOut aria-hidden />
          {t('logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function BuyThemeToggle() {
  const t = useTranslations('Navigation');
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // This page defaults to dark. Before next-themes hydrates, resolvedTheme is
  // undefined and would otherwise label a dark page as "Switch to dark mode".
  const dark = (resolvedTheme ?? 'dark') === 'dark';

  return (
    <button
      type="button"
      aria-label={dark ? t('switchToLightMode') : t('switchToDarkMode')}
      className={cn(APP_CHROME_ICON_TRIGGER)}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {mounted ? (
        dark ? (
          <Sun className="size-4" strokeWidth={1.5} aria-hidden />
        ) : (
          <Moon className="size-4" strokeWidth={1.5} aria-hidden />
        )
      ) : (
        <span className="size-4" aria-hidden />
      )}
    </button>
  );
}
