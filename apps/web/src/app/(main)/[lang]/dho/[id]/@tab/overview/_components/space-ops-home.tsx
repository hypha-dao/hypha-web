'use client';

import { useLayoutEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  resolveSpaceOverviewTitle,
  spaceScreenShowsBanner,
} from '@hypha-platform/core/space/screen-layout';
import { namedSpaceScreen } from '@hypha-platform/epics';
import { cn } from '@hypha-platform/ui-utils';
import { TabScreenTitle } from '../../_components/tab-screen-title';
import { OVERVIEW_PAGE_PAD_CLASS } from './overview-spacing';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only. Token holdings live inside the dashboard main
 * column. Equal-height sticky columns, per-column scroll, and chain-to-page
 * at the edge (footer) are owned by SpaceDashboard — tile-agnostic.
 *
 * Page pad matches Coherence / Signals / Quests (`py-4` under the sticky
 * banner). Settings live on the banner / sticky chrome (or the profile menu
 * when the banner is off) — not again on the first dashboard tile.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  const locale = useLocale();
  const { space } = useSpaceBySlug(spaceSlug);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useLayoutEffect(() => {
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
        'relative isolate flex flex-col gap-6',
        OVERVIEW_PAGE_PAD_CLASS,
      )}
    >
      <TabScreenTitle
        title={namedSpaceScreen(
          'overview',
          resolveSpaceOverviewTitle(space?.screenLayout?.noun, locale),
          space?.screenLayout,
          locale,
        )}
      />
      <SpaceDashboard
        spaceSlug={spaceSlug}
        showBanner={bannerOn}
        mobileLayout={isMobileViewport}
      />
    </div>
  );
}
