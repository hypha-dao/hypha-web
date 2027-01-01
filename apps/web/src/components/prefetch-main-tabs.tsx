'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { mutate } from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import { lastVisitedSpaceSlug } from '@hypha-platform/epics/app-nav';
import { useNavPrefetchGate } from '@hypha-platform/epics/energy-gate';

const MAIN_TABS = ['home', 'messages', 'my-wallet', 'network'] as const;

/**
 * Full-route prefetch of the screens the nav actually opens.
 *
 * `router.prefetch` is used instead of a hidden `<Link prefetch>`. In this
 * Next.js version a link is only prefetched once it is on screen, so a hidden
 * link never starts. The call waits until the browser is idle so these
 * requests do not compete with the first screen. On a proposal opened by its
 * own URL it also waits for the proposal, like the nav links do.
 *
 * This component stays mounted for the whole session, and that wait closes
 * and opens again every time a proposal is opened. So what has been warmed
 * is kept apart from the wait: the wait only holds back work that has not
 * started, and a locale and space that were already warmed are not done
 * again when it opens.
 *
 * Wallet is included. The spaces control opens the last space, not the
 * catalog of every space, so that catalog is prefetched only when there is
 * no remembered space.
 */
export function PrefetchMainTabs({ locale }: { locale: string }) {
  const router = useRouter();
  const { isLoading: authLoading, getAccessToken } = useAuthentication();
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const [idle, setIdle] = useState(false);
  const navPrefetchReady = useNavPrefetchGate();
  const start = idle && navPrefetchReady;

  useEffect(() => {
    const enable = () => setIdle(true);
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(enable, { timeout: 1200 });
      return () => cancelIdleCallback(id);
    }
    const timer = window.setTimeout(enable, 400);
    return () => window.clearTimeout(timer);
  }, []);

  const spaceSlug =
    start && typeof window !== 'undefined' ? lastVisitedSpaceSlug() : null;
  const prefetchedForRef = useRef<string | null>(null);
  const energyWarmedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!start) return;
    const target = `${locale}\n${spaceSlug ?? ''}`;
    if (prefetchedForRef.current === target) return;
    prefetchedForRef.current = target;
    const hrefs = [
      ...MAIN_TABS.map((tab) => `/${locale}/${tab}`),
      ...(spaceSlug
        ? [
            `/${locale}/dho/${spaceSlug}`,
            `/${locale}/dho/${spaceSlug}/wallet`,
            `/${locale}/dho/${spaceSlug}/energy`,
          ]
        : [`/${locale}/my-spaces`]),
    ];
    for (const href of hrefs) {
      router.prefetch(href);
    }
  }, [start, locale, spaceSlug, router]);

  useEffect(() => {
    if (!start || authLoading || !spaceSlug) return;
    if (energyWarmedForRef.current === spaceSlug) return;
    energyWarmedForRef.current = spaceSlug;
    const path = `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/energy`;
    let cancelled = false;
    let answered = false;
    void (async () => {
      try {
        const token = await getAccessTokenRef.current();
        if (cancelled) return;
        const headers: HeadersInit = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(path, { headers });
        answered = true;
        if (!response.ok || cancelled) return;
        const body: unknown = await response.json();
        if (cancelled) return;
        // Same key as useSpaceEnergy, so the dashboard can paint from this
        // response instead of waiting for a second round trip.
        await mutate([path], body, { revalidate: false });
      } catch {
        // A failed warmup must not become the screen's error.
        answered = true;
      }
    })();
    return () => {
      cancelled = true;
      // Stopped before the server answered: it has not been done, so the
      // next time the wait opens it starts again.
      if (!answered && energyWarmedForRef.current === spaceSlug) {
        energyWarmedForRef.current = null;
      }
    };
  }, [start, authLoading, spaceSlug]);

  return null;
}
