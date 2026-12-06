'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import {
  SPACE_DASHBOARD_BOARD_PARAM,
  SPACE_DASHBOARD_BOARD_VALUE,
  SPACE_SECTION_NAV_ICONS,
  namedSpaceScreen,
  type SpaceSectionNavKey,
} from '@hypha-platform/epics';

import { sectionFromPathname, sectionHref } from '@web/lib/white-label/link';
import { showsTabBar, visibleNavKeys } from '@web/lib/white-label/nav';
import { mobileHiddenTabs, screenOfTab } from '@web/lib/white-label/tabs';
import type { Tab } from '@web/lib/white-label/types';
import { useWhiteLabel } from './white-label-provider';
import { useTabAvailability } from './use-tab-availability';

/**
 * Section menu of the white-label tree. Same sections as the main app's Space
 * menu, minus the ones that are not served (see the `wl` pages), with hrefs
 * under `/embed` or, on a mapped host, at the host root.
 */
export function WhiteLabelSectionNav({
  spaceSlug,
  coherenceEnabled,
  memoryEnabled,
}: {
  spaceSlug: string;
  coherenceEnabled: boolean;
  memoryEnabled: boolean;
}) {
  const ctx = useWhiteLabel();
  const { space } = useSpaceBySlug(spaceSlug);
  const pathname = usePathname() ?? '';
  const t = useTranslations('Common');
  const tNav = useTranslations('SelectNavigationAction');
  const tCoherence = useTranslations('CoherenceTab');
  const { available } = useTabAvailability(spaceSlug, {
    coherenceEnabled,
    memoryEnabled,
  });

  // The tabs the client shows (its own minus what the Space hides, or the
  // Space's order; set by the layout), minus what this Space cannot serve.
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

  // The Space's mobile-hidden screens leave the menu below `xl`, as in the main app.
  const mobileHidden = mobileHiddenTabs(space?.screenLayout);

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
    return namedSpaceScreen(
      key,
      fallback,
      space?.screenLayout,
      ctx?.lang ?? 'en',
    );
  };

  // One visible tab (or none): nothing to choose between, no bar. Below `xl`
  // the same rule counts only the tabs the mobile menu keeps.
  if (!ctx || !showsTabBar(keys)) return null;
  const mobileBar = showsTabBar(
    keys.filter((key) => !mobileHidden.includes(key)),
  );

  // /embed/<slug>[/<lang>][/<section>] or, on a mapped host, [/<lang>]/<section>.
  // Rewards lives on the Overview dashboard and Banking under Treasury: their
  // parent stays selected, as in the main app.
  const current = sectionFromPathname(ctx, pathname);
  const active =
    current === 'rewards'
      ? 'overview'
      : current === 'banking'
      ? 'treasury'
      : current;

  return (
    <nav
      aria-label={t('overview')}
      className={cn(
        'mt-4 w-full min-w-0 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        !mobileBar && 'max-xl:hidden',
      )}
    >
      <ul className="flex min-w-max gap-0.5">
        {keys.map((key) => {
          // Names and icons are keyed by the Space's screen key (`context` for
          // the `compass` tab).
          const screen = screenOfTab(key);
          const Icon = SPACE_SECTION_NAV_ICONS[screen];
          const isActive = active === key;
          return (
            <li
              key={key}
              className={
                mobileHidden.includes(key) ? 'max-xl:hidden' : undefined
              }
            >
              <Link
                href={sectionHref(
                  ctx,
                  key,
                  key === 'overview' ? overviewSearch : '',
                )}
                scroll={false}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2 text-sm [&_svg]:size-3.5 [&_svg]:shrink-0',
                  isActive
                    ? 'border-b-2 border-accent-9 font-medium text-foreground'
                    : 'text-neutral-11 hover:text-foreground',
                )}
              >
                <Icon className="craft-icon" strokeWidth={1.25} aria-hidden />
                {label(screen)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
