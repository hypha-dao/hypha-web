'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';

import {
  isProposalDetailPath,
  useDetailScreenSettled,
} from './detail-screen-settled';
import { useEnergySevenDaySettled } from './energy-seven-day-settled';
import { isEnergyTabPath } from './get-active-tab-from-path';

/**
 * When `wait` is true, stays false until the first paint plus idle (or
 * `timeoutMs`). When `wait` is false, returns true immediately.
 * A false→true flip resets on that render so callers do not skip the delay.
 */
export function useAfterIdle(wait: boolean, timeoutMs = 1_200): boolean {
  const [ready, setReady] = React.useState(!wait);
  const [armedWait, setArmedWait] = React.useState(wait);

  if (wait !== armedWait) {
    setArmedWait(wait);
    setReady(!wait);
  }

  React.useEffect(() => {
    if (!wait) {
      return;
    }

    let idleId = 0;
    let timeoutId = 0;
    const enable = () => setReady(true);
    const afterPaint = () => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(enable, { timeout: timeoutMs });
        return;
      }
      timeoutId = window.setTimeout(enable, Math.min(400, timeoutMs));
    };
    const raf = window.requestAnimationFrame(afterPaint);

    return () => {
      window.cancelAnimationFrame(raf);
      if (idleId && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      window.clearTimeout(timeoutId);
    };
  }, [timeoutMs, wait]);

  return wait ? ready : true;
}

/**
 * `next/link` prefetch: `false` while waiting, `null` (viewport auto) when
 * ready. Viewport auto stops at `loading.tsx`, so a tap still waits.
 */
export function toLinkPrefetch(ready: boolean): boolean | null {
  return ready ? null : false;
}

/**
 * Full prefetch for a screen the person can open next. Dynamic screens ship
 * a `loading.tsx`, and the default prefetch stops there. `true` loads the
 * page before the tap. Stays off while the energy overview is still painting.
 */
export function toScreenLinkPrefetch(ready: boolean): boolean {
  return ready;
}

/** Background fetches wait until 7d telemetry has settled on `/energy`. */
export function useEnergyOverviewIdleGate(): boolean {
  const pathname = usePathname();
  const sevenDaySettled = useEnergySevenDaySettled();
  // Fail closed until the router has a path — an empty first paint used to
  // look like overview and fire intelligence on `/energy`.
  if (!pathname) return false;
  if (!isEnergyTabPath(pathname)) return true;
  return sevenDaySettled;
}

/** A detail screen that never reports in must not hold prefetch for good. */
const DETAIL_SETTLE_LIMIT_MS = 8_000;

/**
 * Prefetch of the screens the nav opens. Waits like every energy-gated
 * background fetch. On a proposal opened by its own URL it also waits until
 * the proposal has loaded (or `DETAIL_SETTLE_LIMIT_MS`): the nav bars
 * prefetch a dozen full screens, and they were loading ahead of the one the
 * person asked for.
 */
export function useNavPrefetchGate(): boolean {
  const pathname = usePathname();
  const energyReady = useEnergyOverviewIdleGate();
  const detailSettled = useDetailScreenSettled();
  const waiting = isProposalDetailPath(pathname) && !detailSettled;
  // The limit belongs to one visit. Leaving the screen ends the visit, so
  // coming back to the same proposal waits again instead of reusing a limit
  // that passed earlier.
  const [visit, setVisit] = React.useState({ pathname, expired: false });
  if (visit.pathname !== pathname) {
    setVisit({ pathname, expired: false });
  }
  const expired = visit.pathname === pathname && visit.expired;

  React.useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(
      () =>
        setVisit((current) =>
          current.pathname === pathname ? { pathname, expired: true } : current,
        ),
      DETAIL_SETTLE_LIMIT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [pathname, waiting]);

  if (!energyReady) return false;
  return !waiting || expired;
}

/** Drop a SWR key while the energy route is still waiting on 7d. */
export function useEnergyGatedSWRKey<T>(key: T | null | undefined): T | null {
  const ready = useEnergyOverviewIdleGate();
  if (!ready || key == null) return null;
  return key;
}

/**
 * Direct member-intelligence fetches (not SWR) must use this so the
 * always-mounted mobile create sheet cannot race 7d.
 */
export function shouldFetchEnergyGatedIntelligence(
  energyReady: boolean,
  options: { enabled?: boolean; hasProvidedData?: boolean } = {},
): boolean {
  const { enabled = true, hasProvidedData = false } = options;
  return enabled && energyReady && !hasProvidedData;
}
