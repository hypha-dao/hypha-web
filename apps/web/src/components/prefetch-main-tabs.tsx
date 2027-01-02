'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { mutate } from 'swr';
import {
  oauthReturnHoldMs,
  useAuthentication,
} from '@hypha-platform/authentication';
import { lastVisitedSpaceSlug } from '@hypha-platform/epics/app-nav';
import { useScreenPrefetchAllowed } from '@hypha-platform/epics/screen-prefetch';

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
 * On a sign-in coming back from a provider they wait for the sign-in.
 */
export function PrefetchMainTabs({ locale }: { locale: string }) {
  const router = useRouter();
  const {
    isLoading: authLoading,
    isAuthenticated,
    getAccessToken,
  } = useAuthentication();
  // A sign-in coming back from a provider is completed first.
  const [signInHeld, setSignInHeld] = useState(true);
  useEffect(() => {
    const holdMs = isAuthenticated ? 0 : oauthReturnHoldMs();
    if (holdMs <= 0) {
      setSignInHeld(false);
      return;
    }
    const timer = window.setTimeout(() => setSignInHeld(false), holdMs);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated]);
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

  useEffect(() => {
    if (!start || authLoading || !spaceSlug) return;
    const path = `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/energy`;
    let cancelled = false;
    void (async () => {
      try {
        const token = await getAccessTokenRef.current();
        if (cancelled) return;
        const headers: HeadersInit = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(path, { headers });
        if (!response.ok || cancelled) return;
        const body: unknown = await response.json();
        if (cancelled) return;
        // Same key as useSpaceEnergy, so the dashboard can paint from this
        // response instead of waiting for a second round trip.
        await mutate([path], body, { revalidate: false });
      } catch {
        // A failed warmup must not become the screen's error.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [start, authLoading, spaceSlug]);

  return null;
}
