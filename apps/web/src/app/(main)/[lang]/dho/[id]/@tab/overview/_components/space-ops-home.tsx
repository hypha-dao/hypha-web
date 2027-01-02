'use client';

import { useLayoutEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  spaceScreenShowsBanner,
  type SpaceScreenLayoutInput,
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
export function SpaceOpsHome({
  spaceSlug,
  initialScreenLayout,
}: {
  spaceSlug: string;
  /** The saved layout from the page's server render, until the space request answers. */
  initialScreenLayout?: SpaceScreenLayoutInput | null;
}) {
  const tCommon = useTranslations('Common');
  const locale = useLocale();
  const { space } = useSpaceBySlug(spaceSlug);
  const screenLayout =
    space?.screenLayout !== undefined
      ? space.screenLayout
      : initialScreenLayout;
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useLayoutEffect(() => {
    const mq = window.matchMedia('(max-width: 1279px)');
    const apply = () => setIsMobileViewport(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const bannerOn = spaceScreenShowsBanner(screenLayout, {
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
          tCommon('overview'),
          screenLayout,
          locale,
        )}
      />
      <SpaceDashboard
        spaceSlug={spaceSlug}
        showBanner={bannerOn}
        mobileLayout={isMobileViewport}
        initialScreenLayout={initialScreenLayout}
      />
    </div>
  );
}
