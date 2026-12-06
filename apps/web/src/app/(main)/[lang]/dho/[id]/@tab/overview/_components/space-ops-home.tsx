'use client';

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { spaceScreenShowsBanner } from '@hypha-platform/core/space/screen-layout';
import { SpaceSettingsButton } from '@hypha-platform/epics';
import { cn } from '@hypha-platform/ui-utils';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only. Token holdings live inside the dashboard main
 * column. Equal-height sticky columns, per-column scroll, and chain-to-page
 * at the edge (footer) are owned by SpaceDashboard — tile-agnostic.
 *
 * Top padding stays tight under the sticky chrome so columns meet the banner
 * hairline. A small inset remains when the banner is off so titles are not
 * flush against the menu.
 *
 * Below xl the mobile menu replaces desktop chrome, and sticky settings never
 * paint under md — so overview keeps its own top-right gear while the banner
 * is showing. With the banner off, settings sit in the “In this community” row.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  const lang = useLocale();
  const { space } = useSpaceBySlug(spaceSlug);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1279px)');
    const apply = () => setIsMobileViewport(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const bannerOn = spaceScreenShowsBanner(space?.screenLayout, {
    mobile: isMobileViewport,
  });

  return (
    <div
      className={cn(
        'relative isolate pb-4',
        bannerOn ? 'pt-2' : 'pt-4 md:pt-5',
      )}
    >
      {bannerOn ? (
        <div className="pointer-events-none absolute top-0 right-0 z-20 xl:hidden">
          <SpaceSettingsButton
            lang={lang}
            spaceSlug={spaceSlug}
            variant="chrome"
            className="pointer-events-auto p-1.5"
          />
        </div>
      ) : null}
      <SpaceDashboard
        spaceSlug={spaceSlug}
        showBanner={bannerOn}
        mobileLayout={isMobileViewport}
      />
    </div>
  );
}
