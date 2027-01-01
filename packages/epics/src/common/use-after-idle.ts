'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';

import { useEnergySevenDaySettled } from './energy-seven-day-settled';
import { isEnergyTabPath } from './get-active-tab-from-path';
import { useScreenPrefetchAllowed } from './screen-prefetch';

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

/**
 * Gate for links that prefetch a whole screen (`toScreenLinkPrefetch`,
 * `toLinkPrefetch`). The energy rule above, and the app-wide one: not before
 * the document has loaded and gone idle, and not on a slow or data-saving
 * connection (`screen-prefetch.ts`).
 */
export function useScreenPrefetchGate(): boolean {
  const energyReady = useEnergyOverviewIdleGate();
  const allowed = useScreenPrefetchAllowed();
  return energyReady && allowed;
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
