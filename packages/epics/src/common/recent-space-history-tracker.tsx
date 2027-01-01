'use client';

import { useEffect, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';

import { reconcileRecentSpaceOwner } from './app-navigation-session';
import { getDhoSpaceSlugFromPathname } from './get-dho-space-slug-from-pathname';
import { syncRecentSpacesForActiveSlug } from './recent-space-history';

/**
 * Always-mounted visitor that records DHO space navigations into localStorage
 * so home / AI panel "Recently Visited" lists stay live — independent of the
 * AI chat feature flag (AiLeftPanel may be unmounted).
 *
 * It also keeps that history to the member it belongs to: it is dropped the
 * moment a sign-out starts, when the session has ended, and when another
 * member signs in, with or without a reload in between.
 */
export function RecentSpaceHistoryTracker() {
  const pathname = usePathname();
  const { isAuthenticated, isLoading, isLoggingOut, user } =
    useAuthentication();
  const spaceSlug = useMemo(
    () => getDhoSpaceSlugFromPathname(pathname) ?? null,
    [pathname],
  );
  const memberId = isAuthenticated && !isLoggingOut ? user?.id ?? null : null;
  // Not known yet: the session is still being read, or it is there and the
  // member is not. Nothing is dropped on a guess.
  const known = !isLoading && (!isAuthenticated || Boolean(user?.id));

  // Before the visit below is recorded, so a space opened now is the new
  // owner's, and a space left open through a sign-out is not recorded again.
  useEffect(() => {
    if (!known) return;
    reconcileRecentSpaceOwner(memberId);
  }, [known, memberId]);

  useEffect(() => {
    syncRecentSpacesForActiveSlug(spaceSlug);
  }, [spaceSlug]);

  return null;
}
