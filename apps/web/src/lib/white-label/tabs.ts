import {
  normalizeSpaceScreenLayout,
  SPACE_CONTEXT_PATH_SEGMENT,
  type SpaceScreenLayoutInput,
  type SpaceScreenLayoutKey,
} from '@hypha-platform/core/space/screen-layout';

import { WL_LOGIN_ONLY_TABS, WL_TABS } from './constants';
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

/**
 * Space screens whose white-label tab has another id. A tab id is its URL
 * segment (the menu, a client's `tabs`, the 404 and the link guard all compare
 * URL segments); the Space's screen settings use the screen key. Compass is
 * stored as `context` and served at `compass`, as in the main app
 * (`SPACE_CONTEXT_PATH_SEGMENT`). One source for both directions.
 */
const TAB_OF_SCREEN: Readonly<Record<string, Tab>> = {
  context: SPACE_CONTEXT_PATH_SEGMENT,
};

/** The tab id (URL segment) of a Space screen key; other keys are unchanged. Pure. */
export function tabOfScreen(key: string): string {
  return Object.prototype.hasOwnProperty.call(TAB_OF_SCREEN, key)
    ? (TAB_OF_SCREEN[key] as Tab)
    : key;
}

/**
 * The Space screen key of a tab: what the Space's names and icons are keyed
 * by. Every tab is a screen except through `TAB_OF_SCREEN`. Pure.
 */
export function screenOfTab(tab: Tab): SpaceScreenLayoutKey {
  const entry = Object.entries(TAB_OF_SCREEN).find(
    ([, value]) => value === tab,
  );
  return (entry ? entry[0] : tab) as SpaceScreenLayoutKey;
}

/**
 * Sections that are not tabs (not in `WL_TABS`): each follows the tab it is
 * reached from.
 */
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
  return knownTabs(
    order.filter((key) => !hiddenKeys.has(key)).map(tabOfScreen),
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
 * The tabs a request may show: without login (a read-only host, the frame) the
 * tabs that read the visitor's own data are left out, so the menu, the landing
 * and the 404 of the section layouts all follow one list. Pure.
 */
export function withoutLoginOnlyTabs(
  tabs: readonly Tab[],
  login: boolean,
): Tab[] {
  return login
    ? [...tabs]
    : tabs.filter((tab) => !WL_LOGIN_ONLY_TABS.includes(tab));
}

/**
 * Tabs the Space leaves out of its mobile menu (`hiddenMobile`, below the `xl`
 * width as in the main app). They stay in the desktop menu and reachable by
 * URL. Applies to every client. Pure.
 */
export function mobileHiddenTabs(
  layout: SpaceScreenLayoutInput | null | undefined,
): Tab[] {
  return knownTabs(readLayout(layout).hiddenMobile.map(tabOfScreen));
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

/**
 * The landing tab: the first listed (the first in product order for all),
 * skipping tabs that need a signed-in visitor (Wallet): the landing is for
 * everyone, signed in or not. Only a list of nothing else lands on one.
 */
export function landingTab(tabs: readonly Tab[] | undefined): Tab {
  const list = tabs ?? WL_TABS;
  return (
    list.find((tab) => !WL_LOGIN_ONLY_TABS.includes(tab)) ??
    list[0] ??
    WL_TABS[0]
  );
}
