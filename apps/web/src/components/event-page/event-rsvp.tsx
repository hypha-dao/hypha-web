'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import type { PublicRsvpEvent } from '@hypha-platform/core/rsvp';
import {
  createRsvpApi,
  RsvpForm,
  type RsvpAuth,
} from '@hypha-platform/epics/rsvp';

import { tokenOf } from './token-of';

const SUPPORT_URL = 'https://hypha.earth/support';

/** Privy's window takes the page's colours: its variable, and the form's it comes from. */
const PRIVY_THEME = {
  '--privy-color-background': '--rsvp-background',
  '--privy-color-background-2': '--rsvp-field',
  '--privy-color-foreground': '--rsvp-text',
  '--privy-color-foreground-2': '--rsvp-text',
  '--privy-color-foreground-3': '--rsvp-muted',
  '--privy-color-foreground-4': '--rsvp-border',
  '--privy-color-accent': '--rsvp-accent',
  '--privy-color-accent-dark': '--rsvp-accent',
  '--privy-color-foreground-accent': '--rsvp-field',
} as const;

/** The window is drawn at the end of `<body>`, so the values are copied there. */
function usePrivyTheme() {
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = getComputedStyle(anchor.current!);
    const { style } = document.body;
    for (const [own, from] of Object.entries(PRIVY_THEME)) {
      const value = page.getPropertyValue(from).trim();
      if (value) style.setProperty(own, value);
    }
    style.colorScheme = page.colorScheme;
    return () => {
      for (const own of Object.keys(PRIVY_THEME)) style.removeProperty(own);
      style.removeProperty('color-scheme');
    };
  }, []);
  return anchor;
}

/** The RSVP form with Privy as its sign-in: the only place where the two meet. */
export function EventRsvp({
  event,
  langs,
  homeUrl,
}: {
  event: PublicRsvpEvent;
  langs: readonly string[];
  homeUrl: string;
}) {
  const {
    isLoading,
    isAuthenticated,
    user,
    openLoginModal,
    isModalOpen,
    logout,
    getAccessToken,
  } = useAuthentication();
  const anchor = usePrivyTheme();
  const accountId = isAuthenticated ? user?.id ?? null : null;
  const auth: RsvpAuth = {
    ready: !isLoading,
    accountId,
    email: user?.email,
    openSignIn: openLoginModal,
    isSignInOpen: isModalOpen,
    signOut: () => logout(false),
    getToken: getAccessToken,
  };
  const token = useRef(getAccessToken);
  token.current = getAccessToken;
  // One per account: what one account filled in is never sent as another.
  const api = useMemo(
    () =>
      createRsvpApi(event.slug, async () =>
        tokenOf(accountId, await token.current()),
      ),
    [event.slug, accountId],
  );
  return (
    <div ref={anchor}>
      <RsvpForm
        event={event}
        langs={langs}
        auth={auth}
        api={api}
        homeUrl={homeUrl}
        supportUrl={SUPPORT_URL}
      />
    </div>
  );
}
