'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { unstable_serialize, useSWRConfig } from 'swr';
import {
  oauthReturnHoldMs,
  useAuthentication,
} from '@hypha-platform/authentication';
import { lastVisitedSpaceSlug } from '@hypha-platform/epics/app-nav';
import { useScreenPrefetchAllowed } from '@hypha-platform/epics/screen-prefetch';
import { sharedGet } from '@hypha-platform/core/shared-get';
import { spaceEnergyKey } from '@hypha-platform/core/swr-keys';

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MAIN_TABS = [
  'home',
  'messages',
  'my-spaces',
  'my-wallet',
  'network',
] as const;

/**
 * Full-route prefetch of the screens the nav actually opens.
 *
 * `router.prefetch` is used instead of a hidden `<Link prefetch>`. In this
 * Next.js version a link is only prefetched once it is on screen, so a hidden
 * link never starts. The call waits until the browser is idle so these
 * requests do not compete with the first screen.
 *
 * Wallet is included. The spaces control opens the My spaces list, so that
 * list is always prefetched. The last space is warmed too when one is
 * remembered.
 *
 * Eight whole screens: they wait for the document to load and go idle, and
 * are skipped on a slow or data-saving connection (`screen-prefetch.ts`).
 * On a sign-in coming back from a provider they wait for the sign-in, and
 * after any sign-in for the short moment in which it is still finishing
 * (`isPostLoginHold`: the modal closing, the profile, the redirect). A
 * session that was restored waits for neither.
 *
 * The last space's energy data is warmed under the same conditions, and only
 * when nothing on the page has it or is fetching it already.
 */
export function PrefetchMainTabs({ locale }: { locale: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const { cache, mutate } = useSWRConfig();
  const {
    isLoading: authLoading,
    isAuthenticated,
    isPostLoginHold,
    getAccessToken,
  } = useAuthentication();
  // A sign-in coming back from a provider is completed first, and a sign-in
  // that has just completed is left to finish.
  const [oauthReturnHeld, setOauthReturnHeld] = useState(true);
  useEffect(() => {
    const holdMs = isAuthenticated ? 0 : oauthReturnHoldMs();
    if (holdMs <= 0) {
      setOauthReturnHeld(false);
      return;
    }
    const timer = window.setTimeout(() => setOauthReturnHeld(false), holdMs);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated]);
  // Read while rendering: an effect would let one render through in which the
  // person is signed in and nothing is held. Bounded: the hold always ends.
  const signInHeld = oauthReturnHeld || Boolean(isPostLoginHold);
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const [start, setStart] = useState(false);
  const prefetchAllowed = useScreenPrefetchAllowed();

  useEffect(() => {
    const enable = () => setStart(true);
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(enable, { timeout: 1200 });
      return () => cancelIdleCallback(id);
    }
    const timer = window.setTimeout(enable, 400);
    return () => window.clearTimeout(timer);
  }, []);

  const spaceSlug =
    start && typeof window !== 'undefined' ? lastVisitedSpaceSlug() : null;

  useEffect(() => {
    if (!start || !prefetchAllowed || signInHeld) return;
    const hrefs = [
      ...MAIN_TABS.map((tab) => `/${locale}/${tab}`),
      ...(spaceSlug
        ? [
            `/${locale}/dho/${spaceSlug}`,
            `/${locale}/dho/${spaceSlug}/wallet`,
            `/${locale}/dho/${spaceSlug}/energy`,
          ]
        : []),
    ];
    for (const href of hrefs) {
      router.prefetch(href);
    }
  }, [start, prefetchAllowed, signInHeld, locale, spaceSlug, router]);

  // The space on screen reads its own energy data (tabs, hero, tab bar): a
  // warm-up for it would be the same request a second time.
  const onThatSpace =
    spaceSlug != null &&
    new RegExp(`/dho/${escapeRegExp(spaceSlug)}(/|$)`).test(pathname ?? '');

  useEffect(() => {
    if (!start || authLoading || !spaceSlug) return;
    // Work for a screen nobody asked for yet: same rules as the screens above.
    if (!prefetchAllowed || signInHeld || onThatSpace) return;
    // The key `useSpaceEnergy` reads: one builder for both.
    const key = spaceEnergyKey(spaceSlug);
    const [path] = key;
    // Already there, or on its way: nothing to warm.
    const known = cache.get(unstable_serialize(key));
    if (known?.data !== undefined || known?.isLoading || known?.isValidating) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const token = await getAccessTokenRef.current();
        if (cancelled) return;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        // Shared while it is on its way: if the energy screen opens now and
        // asks for the same URL with the same token, it takes this answer
        // instead of sending the request a second time.
        const outcome = await sharedGet(path, headers);
        if (outcome.kind !== 'ok' || cancelled) return;
        // Same key as useSpaceEnergy, so the dashboard can paint from this
        // response instead of waiting for a second round trip.
        await mutate(key, outcome.data, { revalidate: false });
      } catch {
        // A failed warmup must not become the screen's error.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    start,
    authLoading,
    spaceSlug,
    prefetchAllowed,
    signInHeld,
    onThatSpace,
    cache,
    mutate,
  ]);

  return null;
}
