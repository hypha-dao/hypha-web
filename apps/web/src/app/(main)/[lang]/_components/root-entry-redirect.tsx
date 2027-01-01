'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';
import { useJwt } from '@hypha-platform/core/client';
import { useBootHold } from '@hypha-platform/epics/boot-hold';
import {
  preferredSpaceSlug,
  rootEntryPath,
  useMemberIntelligence,
  useRecentSpaceOwner,
} from '@hypha-platform/epics';

/** Memberships that never return must not leave the blank root page up. */
const REDIRECT_GIVE_UP_MS = 8_000;
const REDIRECT_RETRY_MS = 400;
const REDIRECT_ATTEMPTS = 6;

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

  const [gaveUp, setGaveUp] = useState(false);
  // The visit history read below is the signed-in member's own, and is there
  // once it is known who that is: this renders again then.
  useRecentSpaceOwner();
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

  useEffect(() => {
    const timer = window.setTimeout(() => setGaveUp(true), REDIRECT_GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const ready = membershipsReady || gaveUp;
  const destination = rootEntryPath(lang, {
    membershipSlugs: isAuthenticated && membershipsReady ? membershipSlugs : [],
    includeVisitHistory: isAuthenticated,
  });

  // Replace after paint, and retry. A single layout-effect replace during
  // hydration can be ignored, which left the blank underlay on screen.
  useEffect(() => {
    if (!ready) return;
    let attempts = 0;
    let timer = 0;
    const go = () => {
      attempts += 1;
      router.replace(destination);
      if (attempts < REDIRECT_ATTEMPTS) {
        timer = window.setTimeout(go, REDIRECT_RETRY_MS);
      }
    };
    go();
    return () => window.clearTimeout(timer);
  }, [destination, ready, router]);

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
