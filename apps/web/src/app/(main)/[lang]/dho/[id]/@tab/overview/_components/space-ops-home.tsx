'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { spaceScreenShowsBanner } from '@hypha-platform/core/space/screen-layout';
import { cn } from '@hypha-platform/ui-utils';
import { TabScreenTitle } from '../../_components/tab-screen-title';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only. Token holdings live inside the dashboard main
 * column. Equal-height sticky columns, per-column scroll, and chain-to-page
 * at the edge (footer) are owned by SpaceDashboard — tile-agnostic.
 *
 * Top padding stays tight under the sticky chrome so columns meet the banner
 * hairline. A small inset remains when the banner is off so titles are not
 * flush against the menu. Settings live on the banner / sticky chrome (or the
 * profile menu when the banner is off) — not again on the first dashboard tile.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  const t = useTranslations('OverviewOps');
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
        'relative isolate flex flex-col gap-4 pb-4',
        bannerOn ? 'pt-2' : 'pt-4 md:pt-5',
      )}
    >
      <TabScreenTitle title={t('pageTitle')} />
      <SpaceDashboard
        spaceSlug={spaceSlug}
        showBanner={bannerOn}
        mobileLayout={isMobileViewport}
      />
    </div>
  );
}
