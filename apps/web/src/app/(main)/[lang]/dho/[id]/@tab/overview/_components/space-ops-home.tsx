'use client';

import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MemberHomeBanner } from '@hypha-platform/epics';
import { HomeTokenHoldingsDashboardLazy } from './home-token-holdings-dashboard-lazy';
import { SpaceDashboard } from './space-dashboard';

/**
 * Full viewport up to the top menu. The page pads the column (`pt-4` / `pt-5`
 * plus the space margin), and that padding was a blank strip above the ground.
 * The host is the full column, outside the content inset.
 *
 * Top padding is `py-4` — same as Signals (`@tab/coherence`). When the space
 * photo banner is off, sticky chrome releases scroll to the top so this padding
 * is the only gap under the menu.
 */
const GROUND_FRAME_CLASS =
  'relative isolate -mt-[calc(1rem+2px)] h-[calc(100svh-var(--menu-top-height,4.5rem)-var(--mobile-tab-offset,6rem))] w-full md:-mt-[calc(1.25rem+6px)] xl:h-[calc(100svh-var(--menu-top-height,4.5rem))]';

export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  const [groundHost, setGroundHost] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const host = document.querySelector('[data-space-ground]');
    if (host instanceof HTMLElement) setGroundHost(host);
  }, []);

  return (
    <div className="relative isolate">
      {groundHost
        ? createPortal(
            <div aria-hidden className={GROUND_FRAME_CLASS}>
              <MemberHomeBanner className="member-home-banner--under-plate" />
            </div>,
            groundHost,
          )
        : null}
      <div className="relative z-[1] flex flex-col gap-12 py-4">
        <SpaceDashboard spaceSlug={spaceSlug} />
        <HomeTokenHoldingsDashboardLazy spaceSlug={spaceSlug} />
      </div>
    </div>
  );
}
