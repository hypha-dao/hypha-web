'use client';

import * as React from 'react';
import type { ComponentType } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import type { SpaceScreenLayoutInput } from '@hypha-platform/core/space/screen-layout';
import {
  SPACE_DASHBOARD_BOARD_PARAM,
  SPACE_DASHBOARD_BOARD_VALUE,
  SPACE_SECTION_NAV_ICONS,
  namedSpaceScreen,
  type SpaceSectionNavKey,
} from '@hypha-platform/epics';

import { sectionFromPathname, sectionHref } from '@web/lib/white-label/link';
import { visibleNavKeys } from '@web/lib/white-label/nav';
import { mobileHiddenTabs, screenOfTab } from '@web/lib/white-label/tabs';
import type { Tab } from '@web/lib/white-label/types';
import { useWhiteLabel } from './white-label-provider';
import { useTabAvailability } from './use-tab-availability';

export type WhiteLabelMenuItem = {
  key: Tab;
  href: string;
  label: string;
  active: boolean;
  /** The Space leaves this screen out of its phone menu (below `xl`). */
  mobileHidden: boolean;
  Icon: ComponentType<{
    className?: string;
    strokeWidth?: number;
    'aria-hidden'?: boolean;
  }>;
};

/**
 * The white-label menu, one source for every presentation (the frame's tab
 * row, a host's sidebar and its phone bottom bar): the client's `tabs` (or the
 * Space's order, set by the layout) minus what this Space cannot serve, named
 * and ordered by the Space's screen layout, with hrefs from `sectionHref`.
 * Nothing here decides how the menu looks.
 *
 * `initialScreenLayout` is the Space's layout as the server read it: used until
 * the client fetch has it, so names, order and phone-hidden screens are right
 * from the first paint. `settled` is true once the tabs that need a client
 * fetch (energy, pipeline) are known: until then the list can still grow.
 */
export function useWhiteLabelMenuItems(
  spaceSlug: string,
  flags: { coherenceEnabled: boolean; memoryEnabled: boolean },
  initialScreenLayout?: SpaceScreenLayoutInput | null,
): { items: WhiteLabelMenuItem[]; ready: boolean; settled: boolean } {
  const ctx = useWhiteLabel();
  const { space } = useSpaceBySlug(spaceSlug);
  const screenLayout = space?.screenLayout ?? initialScreenLayout ?? undefined;
  const pathname = usePathname() ?? '';
  const t = useTranslations('Common');
  const tNav = useTranslations('SelectNavigationAction');
  const tNavigation = useTranslations('Navigation');
  const tCoherence = useTranslations('CoherenceTab');
  const { available, settled } = useTabAvailability(spaceSlug, flags);

  const clientTabs = ctx?.tabs;
  const tabsKey = clientTabs?.join(',');
  const keys: Tab[] = React.useMemo(
    () => visibleNavKeys(clientTabs, available),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      tabsKey,
      available.energy,
      available.coherence,
      available.pipeline,
      available.memory,
    ],
  );

  if (!ctx) return { items: [], ready: false, settled: false };

  const mobileHidden = mobileHiddenTabs(screenLayout);

  // Energy communities open Overview on the energy dashboard; this flag keeps
  // the Space dashboard reachable, as in the main app's menu.
  const overviewSearch = keys.includes('energy')
    ? `?${SPACE_DASHBOARD_BOARD_PARAM}=${SPACE_DASHBOARD_BOARD_VALUE}`
    : '';

  const label = (key: SpaceSectionNavKey): string => {
    const fallback = (() => {
      switch (key) {
        case 'overview':
          return t('overview');
        case 'context':
          return t('context');
        case 'agreements':
          return t('Agreements');
        case 'quests':
          return t('quests');
        case 'members':
          return t('Members');
        case 'wallet':
          return tNavigation('myWallet');
        case 'treasury':
          return t('Treasury');
        case 'calendar':
          return t('Calendar');
        case 'coherence':
          return t('Signals');
        case 'pipeline':
          return t('Pipeline');
        case 'energy':
          return t('Energy');
        case 'memory':
          return tCoherence('spaceMemory');
        case 'ecosystem-navigation':
          return tNav('ecosystem');
        default:
          return key;
      }
    })();
    return namedSpaceScreen(key, fallback, screenLayout, ctx.lang);
  };

  // Rewards lives on the Overview dashboard and Banking under Treasury: their
  // parent stays selected, as in the main app.
  const current = sectionFromPathname(ctx, pathname);
  const active =
    current === 'rewards'
      ? 'overview'
      : current === 'banking'
      ? 'treasury'
      : current;

  const items = keys.map((key): WhiteLabelMenuItem => {
    // Names and icons are keyed by the Space's screen key (`context` for the
    // `compass` tab).
    const screen = screenOfTab(key);
    return {
      key,
      href: sectionHref(ctx, key, key === 'overview' ? overviewSearch : ''),
      label: label(screen),
      active: active === key,
      mobileHidden: mobileHidden.includes(key),
      Icon: SPACE_SECTION_NAV_ICONS[screen],
    };
  });
  return {
    items,
    ready: true,
    settled: settled.energy && settled.pipeline,
  };
}
