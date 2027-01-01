'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';

import {
  reconcileRecentSpaceOwner,
  withholdRecentSpaceHistory,
} from './app-navigation-session';
import { getDhoSpaceSlugFromPathname } from './get-dho-space-slug-from-pathname';
import {
  RECENT_SPACE_ANONYMOUS_OWNER,
  syncRecentSpacesForActiveSlug,
} from './recent-space-history';

/**
 * Always-mounted visitor that records DHO space navigations into localStorage
 * so home / AI panel "Recently Visited" lists stay live — independent of the
 * AI chat feature flag (AiLeftPanel may be unmounted).
 *
 * It also says whose history that is. Each member has their own, and so does
 * the signed-out visitor: a member finds theirs again after a reload or the
 * next time they sign in, and it is nobody's to read while the session is
 * still being read or from the moment a sign-out starts.
 */
export function RecentSpaceHistoryTracker() {
  const pathname = usePathname();
  const { isAuthenticated, isLoading, isLoggingOut, user } =
    useAuthentication();
  const spaceSlug = useMemo(
    () => getDhoSpaceSlugFromPathname(pathname) ?? null,
    [pathname],
  );
  const memberId = isAuthenticated ? user?.id ?? null : null;
  // Not known yet: the session is still being read, or it is there and the
  // member is not.
  const known = !isLoading && (!isAuthenticated || Boolean(memberId));
  // The member asked to sign out. The session is still there for a moment;
  // their history is already not to be read.
  const leaving = isAuthenticated && isLoggingOut;
  const owner =
    !known || leaving ? null : memberId ?? RECENT_SPACE_ANONYMOUS_OWNER;

  // A layout effect: it runs before the page is painted and before the other
  // effects of the same render, so nothing reads the history of who was here
  // before, and the visit below is recorded for who is here now.
  useLayoutEffect(() => {
    if (owner === null) {
      withholdRecentSpaceHistory({ leaving });
      return;
    }
    reconcileRecentSpaceOwner(
      owner === RECENT_SPACE_ANONYMOUS_OWNER ? null : owner,
    );
  }, [owner, leaving]);

  const recorded = useRef<{ slug: string | null; owner: string } | null>(null);
  useEffect(() => {
    if (owner === null) return;
    const last = recorded.current;
    recorded.current = { slug: spaceSlug, owner };
    // The space on screen is recorded when it is opened, and for the first
    // owner of this page load. Also for a member who signs in with it open.
    // Not for the signed-out visitor a member leaves behind: that space was
    // opened by the member, and is not the visitor's to keep.
    const opened = last === null || last.slug !== spaceSlug;
    const signedIn =
      owner !== RECENT_SPACE_ANONYMOUS_OWNER && last?.owner !== owner;
    if (opened || signedIn) syncRecentSpacesForActiveSlug(spaceSlug);
  }, [owner, spaceSlug]);

  return null;
}
