'use client';

import { useEffect, useState } from 'react';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { spaceScreenShowsBanner } from '@hypha-platform/core/space/screen-layout';
import { cn } from '@hypha-platform/ui-utils';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only. Token holdings live inside the dashboard main
 * column. Equal-height sticky columns, per-column scroll, and chain-to-page
 * at the edge (footer) are owned by SpaceDashboard — tile-agnostic.
 *
 * Top padding tracks the banner: a little more after the hero so overview
 * titles are not flush with the banner footer; a moderate inset when the
 * banner is off so the page does not open with an empty band under the menu.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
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
        bannerOn ? 'pt-6 md:pt-8' : 'pt-4 md:pt-5',
      )}
    >
      <SpaceDashboard spaceSlug={spaceSlug} showBanner={bannerOn} />
    </div>
  );
}
