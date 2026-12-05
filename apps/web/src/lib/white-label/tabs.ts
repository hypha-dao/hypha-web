import {
  normalizeSpaceScreenLayout,
  type SpaceScreenLayoutInput,
} from '@hypha-platform/core/space/screen-layout';

import { WL_TABS } from './constants';
import type { Tab } from './types';

const KNOWN: readonly string[] = WL_TABS;

/**
 * Keeps the known tab ids of a list, in the list's order, without duplicates.
 * Pure; the parsers of the config and of the request header share it.
 */
export function knownTabs(values: readonly unknown[]): Tab[] {
  return [
    ...new Set(
      values.filter(
        (value): value is Tab =>
          typeof value === 'string' && KNOWN.includes(value),
      ),
    ),
  ];
}

/** Sections that are not menu tabs: each follows the tab it is reached from. */
const PARENT_TAB: Readonly<Record<string, Tab>> = {
  banking: 'treasury',
  rewards: 'overview',
};

/**
 * The Space's layout as the main app reads it. A saved value that does not
 * parse (the column is free-form JSON) is the default layout, never an error.
 */
function readLayout(layout: SpaceScreenLayoutInput | null | undefined) {
  try {
    return normalizeSpaceScreenLayout(layout);
  } catch {
    return normalizeSpaceScreenLayout(null);
  }
}

/**
 * The tabs the Space's own screen settings allow, in the Space's order. Same
 * rule as the main app's menu (`normalizeSpaceScreenLayout`: saved order and
 * hidden screens, with the default hiding of Calendar and Ecosystem), limited
 * to what white-label can serve (`WL_TABS`). No saved layout (or one that does
 * not parse) is the default order. The availability filter (energy, signals,
 * pipeline, memory) comes after this (see `visibleNavKeys`). Pure.
 */
export function spaceAllowedTabs(
  layout: SpaceScreenLayoutInput | null | undefined,
): Tab[] {
  const { order, hidden } = readLayout(layout);
  const hiddenKeys = new Set<string>(hidden);
  return knownTabs(order.filter((key) => !hiddenKeys.has(key))).filter(
    (tab) => !(tab in PARENT_TAB),
  );
}

/**
 * The tabs a client shows, in its order: its own `tabs` when it lists some,
 * minus the tabs the Space hides (a client never shows more than the Space
 * exposes), or, when it lists none, the Space's order. Pure.
 */
export function spaceTabs(
  clientTabs: readonly Tab[] | undefined,
  layout: SpaceScreenLayoutInput | null | undefined,
): Tab[] {
  const allowed = spaceAllowedTabs(layout);
  if (clientTabs === undefined) return allowed;
  return knownTabs(clientTabs).filter((tab) => allowed.includes(tab));
}

/**
 * Tabs the Space leaves out of its mobile menu (`hiddenMobile`, below the `xl`
 * width as in the main app). They stay in the desktop menu and reachable by
 * URL. Applies to every client. Pure.
 */
export function mobileHiddenTabs(
  layout: SpaceScreenLayoutInput | null | undefined,
): Tab[] {
  return knownTabs(readLayout(layout).hiddenMobile);
}

/**
 * True when `section` is shown for a list of tabs (absent means all). A
 * section that is not a tab is not decided here (returns true), except
 * `banking`, which follows `treasury`, and `rewards`, which follows `overview`.
 */
export function isTabVisible(
  tabs: readonly Tab[] | undefined,
  section: string,
): boolean {
  if (tabs === undefined) return true;
  const tab = PARENT_TAB[section] ?? section;
  if (!KNOWN.includes(tab)) return true;
  return (tabs as readonly string[]).includes(tab);
}

/** The landing tab: the first listed (the first in product order for all). */
export function landingTab(tabs: readonly Tab[] | undefined): Tab {
  return tabs?.[0] ?? WL_TABS[0];
}
