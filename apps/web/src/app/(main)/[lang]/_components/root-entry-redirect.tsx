'use client';

import { useLayoutEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';
import { useJwt } from '@hypha-platform/core/client';
import {
  preferredSpaceSlug,
  rootEntryPath,
  useMemberIntelligence,
} from '@hypha-platform/epics';

/**
 * `app.hypha.earth` and `/{lang}` only. Opens the last space opened, else the
 * first membership, else Network. Covers the shell while deciding so the
 * footer does not flash on an empty page.
 */
export function RootEntryRedirect({ lang }: { lang: string }) {
  const router = useRouter();
  const { isAuthenticated, isLoading: isAuthLoading } = useAuthentication();
  const { jwt, isLoadingJwt } = useJwt();
  const {
    data: membership,
    error: membershipError,
    isLoading: isMembershipLoading,
  } = useMemberIntelligence();

  const membershipSlugs = useMemo(
    () =>
      (membership?.spaces ?? [])
        .map((space) => space.slug?.trim())
        .filter((slug): slug is string => Boolean(slug)),
    [membership?.spaces],
  );

  const hasVisitedSpace = preferredSpaceSlug() != null;
  // Authenticated + no JWT yet: useMemberIntelligence has a null key and
  // reports isLoading=false. Wait for the token (or its failure) before
  // treating memberships as ready, or a one-shot replace lands on Network.
  const membershipsReady =
    hasVisitedSpace ||
    (!isAuthLoading &&
      (!isAuthenticated ||
        (!isLoadingJwt &&
          (!jwt ||
            (!isMembershipLoading &&
              (membership !== undefined || Boolean(membershipError)))))));

  useLayoutEffect(() => {
    if (!membershipsReady) return;
    router.replace(rootEntryPath(lang, { membershipSlugs }));
  }, [lang, membershipSlugs, membershipsReady, router]);

  return (
    <div
      className="fixed inset-0 z-[9999] bg-background"
      aria-busy="true"
      aria-live="polite"
    />
  );
}
