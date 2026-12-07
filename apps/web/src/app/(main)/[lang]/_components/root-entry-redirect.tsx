'use client';

import { useLayoutEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';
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
  const { data: membership, isLoading: isMembershipLoading } =
    useMemberIntelligence();

  const membershipSlugs = useMemo(
    () =>
      (membership?.spaces ?? [])
        .map((space) => space.slug?.trim())
        .filter((slug): slug is string => Boolean(slug)),
    [membership?.spaces],
  );

  const hasVisitedSpace = preferredSpaceSlug() != null;
  const membershipsReady =
    hasVisitedSpace ||
    (!isAuthLoading && (!isAuthenticated || !isMembershipLoading));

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
