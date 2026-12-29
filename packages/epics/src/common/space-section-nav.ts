import { getActiveTabFromPath } from './get-active-tab-from-path';
import {
  isSpaceScreenLayoutKey,
  normalizeSpaceScreenLayout,
  resolveSpaceScreenLabel,
  SPACE_CONTEXT_PATH_SEGMENT,
  type SpaceScreenLayoutInput,
  type SpaceScreenLayoutKey,
} from '@hypha-platform/core/space/screen-layout';

export type SpaceSectionNavKey =
  | 'overview'
  | 'agreements'
  | 'quests'
  | 'members'
  | 'treasury'
  | 'wallet'
  | 'messages'
  | 'calendar'
  | 'coherence'
  | 'pipeline'
  | 'task-board'
  | 'energy'
  | 'rewards'
  | 'memory'
  | 'context'
  | 'ecosystem-navigation';

export type SpaceSectionNavGroup = 'primary' | 'more';

/** Primary strip vs overflow “More” — features preserved under More. */
export const SPACE_SECTION_NAV_GROUP: Record<
  SpaceSectionNavKey,
  SpaceSectionNavGroup
> = {
  overview: 'primary',
  coherence: 'primary',
  members: 'primary',
  agreements: 'primary',
  quests: 'primary',
  treasury: 'primary',
  wallet: 'primary',
  messages: 'primary',
  memory: 'primary',
  context: 'primary',
  'ecosystem-navigation': 'primary',
  pipeline: 'primary',
  'task-board': 'primary',
  calendar: 'primary',
  energy: 'primary',
  rewards: 'more',
};

/** These screens live on the space dashboard. The menu keeps Overview selected there. */
const HOME_DASHBOARD_TABS = new Set<string>(['rewards']);

/** Overview link that stays on the space dashboard inside an energy community. */
export const SPACE_DASHBOARD_BOARD_PARAM = 'board';
export const SPACE_DASHBOARD_BOARD_VALUE = 'space';

export type SpaceSectionNavItem = {
  key: SpaceSectionNavKey;
  href: string;
  active: boolean;
  group: SpaceSectionNavGroup;
};

export type BuildSpaceSectionNavItemsOptions = {
  lang: string;
  spaceSlug: string;
  pathname: string;
  pipelineEnabled?: boolean;
  taskBoardEnabled?: boolean;
  energyEnabled?: boolean;
  /** When false, Signals/Coherence is omitted. Default true for AI rail parity. */
  coherenceEnabled?: boolean;
  memoryEnabled?: boolean;
  /**
   * Saved order and hidden screens. Pipeline and Task Board visibility follow
   * `pipelineEnabled` and `taskBoardEnabled`.
   */
  screenLayout?: SpaceScreenLayoutInput | null;
  /**
   * When true, also omit screens listed in `screenLayout.hiddenMobile`
   * (mobile bottom nav). Desktop tabs and the AI rail leave this false.
   */
  forMobile?: boolean;
};

function sectionHref(
  lang: string,
  spaceSlug: string,
  section: SpaceSectionNavKey,
): string {
  const segment = section === 'context' ? SPACE_CONTEXT_PATH_SEGMENT : section;
  return `/${lang}/dho/${spaceSlug}/${segment}`;
}

function navItem(
  key: SpaceSectionNavKey,
  lang: string,
  spaceSlug: string,
  active: boolean,
): SpaceSectionNavItem {
  return {
    key,
    href: sectionHref(lang, spaceSlug, key),
    active,
    group: SPACE_SECTION_NAV_GROUP[key],
  };
}

/**
 * Canonical space section links for main-column tabs and AI left rail.
 * Flag/space gates omit items; destinations stay route-compatible.
 *
 * An energy community keeps Energy directly under Overview unless the space
 * saved another order. Existing spaces with no saved layout follow the default
 * configuration order: Overview · Energy (when on) · Compass · Signals ·
 * Quests · Agreements · Treasury · Pipeline (when on) · Task Board (when on) ·
 * Members · Memory (when on) · Calendar.
 * Wallet, Messages, and Ecosystem stay off until a space opts in (saved order)
 * or is created with those screens enabled. Rewards stays on the space dashboard.
 */
export function buildSpaceSectionNavItems({
  lang,
  spaceSlug,
  pathname,
  pipelineEnabled = false,
  taskBoardEnabled = false,
  energyEnabled = false,
  coherenceEnabled = true,
  memoryEnabled = false,
  screenLayout = null,
  forMobile = false,
}: BuildSpaceSectionNavItemsOptions): SpaceSectionNavItem[] {
  const rawActiveTab = getActiveTabFromPath(pathname);
  // Banking lives under Treasury. Space-dashboard sections keep Overview selected.
  const activeTab =
    rawActiveTab === 'banking'
      ? 'treasury'
      : HOME_DASHBOARD_TABS.has(rawActiveTab)
      ? 'overview'
      : rawActiveTab;
  const isActive = (key: SpaceSectionNavKey) => activeTab === key;
  const layout = normalizeSpaceScreenLayout(screenLayout);
  const hidden = new Set(layout.hidden);
  const hiddenMobile = new Set(layout.hiddenMobile);

  const available = (key: SpaceScreenLayoutKey): boolean => {
    if (hidden.has(key)) return false;
    if (forMobile && hiddenMobile.has(key)) return false;
    switch (key) {
      case 'energy':
        return energyEnabled;
      case 'coherence':
        return coherenceEnabled;
      case 'pipeline':
        return pipelineEnabled;
      case 'task-board':
        return taskBoardEnabled;
      case 'memory':
        return memoryEnabled;
      default:
        return true;
    }
  };

  const items: SpaceSectionNavItem[] = [];
  for (const key of layout.order) {
    if (!available(key)) continue;
    const item = navItem(key, lang, spaceSlug, isActive(key));
    if (key === 'overview' && energyEnabled) {
      item.href = `${item.href}?${SPACE_DASHBOARD_BOARD_PARAM}=${SPACE_DASHBOARD_BOARD_VALUE}`;
    }
    items.push(item);
  }

  return items;
}

/**
 * Partition space section nav for the main tab strip.
 *
 * Primary tabs stay fixed from {@link SPACE_SECTION_NAV_GROUP}:
 * Overview, Energy, Compass, Ecosystem, Signals, Wallet, Messages, Quests,
 * Agreements, Treasury, Pipeline, Task Board, Members, Memory, and Calendar.
 */
export function partitionSpaceSectionNavForTabs(items: SpaceSectionNavItem[]): {
  primary: SpaceSectionNavItem[];
  more: SpaceSectionNavItem[];
} {
  const withDefaultGroups = items.map((item) => ({
    ...item,
    group: SPACE_SECTION_NAV_GROUP[item.key],
  }));

  return {
    primary: withDefaultGroups.filter((item) => item.group === 'primary'),
    more: withDefaultGroups.filter((item) => item.group === 'more'),
  };
}

/** A custom screen name for this language, or the translated default. */
export function namedSpaceScreen(
  key: string,
  fallback: string,
  layout: SpaceScreenLayoutInput | null | undefined,
  locale: string,
): string {
  if (!isSpaceScreenLayoutKey(key)) return fallback;
  return resolveSpaceScreenLabel(layout?.labels, key, locale, fallback);
}

/** The same default strings the left menu uses for each screen. */
export type SpaceMenuLabelText = {
  overview: string;
  agreements: string;
  quests: string;
  members: string;
  treasury: string;
  wallet: string;
  messages: string;
  calendar: string;
  signals: string;
  pipeline: string;
  taskBoard: string;
  energy: string;
  rewards: string;
  memory: string;
  context: string;
  ecosystem: string;
};

const MENU_LABEL_FIELD: Record<SpaceSectionNavKey, keyof SpaceMenuLabelText> = {
  overview: 'overview',
  agreements: 'agreements',
  quests: 'quests',
  members: 'members',
  treasury: 'treasury',
  wallet: 'wallet',
  messages: 'messages',
  calendar: 'calendar',
  coherence: 'signals',
  pipeline: 'pipeline',
  'task-board': 'taskBoard',
  energy: 'energy',
  rewards: 'rewards',
  memory: 'memory',
  context: 'context',
  'ecosystem-navigation': 'ecosystem',
};

/** The left-menu name for a screen: saved label, or that menu's own default. */
export function spaceMenuLabel(
  key: SpaceSectionNavKey,
  text: SpaceMenuLabelText,
  layout: SpaceScreenLayoutInput | null | undefined,
  locale: string,
): string {
  return namedSpaceScreen(key, text[MENU_LABEL_FIELD[key]], layout, locale);
}
