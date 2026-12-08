'use client';

import { useLayoutEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';
import { useJwt } from '@hypha-platform/core/client';
import { useBootHold } from '@hypha-platform/epics/boot-hold';
import {
  preferredSpaceSlug,
  rootEntryPath,
  useMemberIntelligence,
} from '@hypha-platform/epics';

/**
 * `app.hypha.earth` and `/{lang}` only. Opens the last space opened while
 * signed in, else the first membership, else Network. Visit history from a
 * prior signed-in session is ignored when signed out.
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

  const hasVisitedSpace = isAuthenticated && preferredSpaceSlug() != null;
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

  // Keep the splash until this redirect unmounts — otherwise fonts/page can
  // settle on `/{lang}` and lift the frame onto a blank underlay.
  useBootHold('root-entry', true);

  useLayoutEffect(() => {
    if (!membershipsReady) return;
    router.replace(
      rootEntryPath(lang, {
        membershipSlugs: isAuthenticated ? membershipSlugs : [],
        includeVisitHistory: isAuthenticated,
      }),
    );
  }, [isAuthenticated, lang, membershipSlugs, membershipsReady, router]);

  // Sit under the boot frame (z-[80]) so the branded splash stays visible
  // while memberships resolve — same first paint as the shell perf work,
  // without short-circuiting signed-in users to /home.
  return (
    <div
      className="fixed inset-0 z-[70] bg-page-background"
      aria-busy="true"
      aria-live="polite"
    />
  );
}
