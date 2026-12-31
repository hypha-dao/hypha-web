/**
 * Order and visibility of the screens in a space.
 * Pipeline activation is `spaces.pipeline_enabled` and Task Board activation is
 * `spaces.task_board_enabled`, not hidden flags.
 * Energy and memory are omitted by their own gates. Overview can be hidden.
 */

/**
 * Default menu order for space configuration and spaces with no saved layout.
 * Energy only appears for energy communities. Calendar stays available but sits
 * after Memory when the space has not customized order.
 *
 * Overview · Energy (when on) · Compass · Ecosystem · Signals · Wallet ·
 * Messages · Quests · Agreements · Treasury · Pipeline · Task Board · Members ·
 * Memory · Calendar
 */
export const SPACE_SCREEN_LAYOUT_KEYS = [
  'overview',
  'energy',
  'context',
  'ecosystem-navigation',
  'coherence',
  'wallet',
  'messages',
  'quests',
  'agreements',
  'treasury',
  'pipeline',
  'task-board',
  'members',
  'memory',
  'calendar',
] as const;

export type SpaceScreenLayoutKey = (typeof SPACE_SCREEN_LAYOUT_KEYS)[number];

/**
 * Public path for the Compass screen. The stored screen key stays `context`.
 */
export const SPACE_CONTEXT_PATH_SEGMENT = 'compass';

export {
  isSpaceScreenLabelLocale,
  SPACE_SCREEN_LABEL_LOCALES,
  type SpaceScreenLabelLocale,
} from './label-locales';
import {
  isSpaceScreenLabelLocale,
  SPACE_SCREEN_LABEL_LOCALES,
  type SpaceScreenLabelLocale,
} from './label-locales';

export type SpaceScreenLabelMap = Partial<
  Record<SpaceScreenLayoutKey, Partial<Record<SpaceScreenLabelLocale, string>>>
>;

const SCREEN_LABEL_MAX = 48;

/**
 * Parts of the overview. Saved inside `screen_layout`, not a new column.
 * Unset overview and blank layouts use
 * {@link DEFAULT_OVERVIEW_VISIBLE_SECTIONS}. Newly created spaces use
 * {@link NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS}, which also shows Core
 * contributors. A saved layout that never listed the widgets in
 * {@link EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS} keeps those off until the
 * space opts in.
 */
export const SPACE_OVERVIEW_SECTION_KEYS = [
  'people',
  'around',
  'ask',
  'needs',
  'signals',
  'quarter',
  'activity',
  'governance',
  'ecosystem',
  'treasury',
  'token-holdings',
  'mission',
  'stats',
  'upcoming-calls',
  'quests',
  'top-signals',
  'liquid-treasury',
  'core-contributors',
] as const;

export type SpaceOverviewSectionKey =
  (typeof SPACE_OVERVIEW_SECTION_KEYS)[number];

/**
 * Overview widgets that used to be in {@link SPACE_OVERVIEW_SECTION_KEYS}.
 * Saved `screen_layout.overview` JSON may still list them; runtime
 * sanitizers drop them so old layouts do not crash or leave empty slots.
 * Calendar duplicated Upcoming Calls and was removed from Space Overview.
 */
export const RETIRED_OVERVIEW_SECTION_KEYS = ['calendar'] as const;

export type RetiredOverviewSectionKey =
  (typeof RETIRED_OVERVIEW_SECTION_KEYS)[number];

export type SpaceOverviewLabelMap = Partial<
  Record<
    SpaceOverviewSectionKey,
    Partial<Record<SpaceScreenLabelLocale, string>>
  >
>;

export type SpaceOverviewLayoutInput = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  /**
   * Overview sections that render as tiles in the right panel (desktop) /
   * below the main column (mobile). An explicit empty array = no right panel.
   * Missing / empty `overview` uses {@link DEFAULT_OVERVIEW_RAIL_SECTIONS}
   * (upcoming-calls + liquid-treasury). Membership only — tile order
   * follows `order` among these keys. Keys must also be visible (not in
   * `hidden`) to appear.
   */
  rail?: readonly string[] | null;
  /**
   * Overview sections visible on web but omitted below `xl` (mobile menu).
   * Missing / empty → mobile follows web. Keys already in `hidden` are ignored.
   */
  hiddenMobile?: readonly string[] | null;
  /** Custom section titles. Missing locale uses the dashboard title, then any saved language. */
  labels?: SpaceOverviewLabelMap | null;
};

export type {
  SpaceNoun,
  SpaceNounCopy,
  SpaceNounCustomMap,
  SpaceNounInput,
  SpaceNounKind,
} from './space-noun';
export {
  SPACE_NOUN_KINDS,
  isSpaceNounKind,
  resolveSpaceNounCopy,
  resolveSpaceNounLabel,
  resolveSpaceOverviewTitle,
  sanitizeSpaceNoun,
} from './space-noun';

import {
  sanitizeSpaceNoun,
  type SpaceNoun,
  type SpaceNounInput,
} from './space-noun';

export type SpaceScreenLayoutInput = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  /**
   * Screens visible on web/desktop but omitted from the mobile bottom nav.
   * Missing / empty → mobile follows web. Keys already in `hidden` are ignored.
   */
  hiddenMobile?: readonly string[] | null;
  /** False hides the space photo and name. Missing keeps the saved default for that space. */
  showBanner?: boolean | null;
  /**
   * False hides the banner below the `xl` breakpoint when `showBanner` is on.
   * Missing → mobile follows web. Ignored when the web banner is off.
   */
  showBannerMobile?: boolean | null;
  overview?: SpaceOverviewLayoutInput | null;
  /** Custom names. Missing locale uses the app's translation, then any saved language. */
  labels?: SpaceScreenLabelMap | null;
  /** How this space prefers to be named in the product copy. */
  noun?: SpaceNounInput | null;
};

export type SpaceScreenLayout = {
  order: SpaceScreenLayoutKey[];
  hidden: SpaceScreenLayoutKey[];
  hiddenMobile: SpaceScreenLayoutKey[];
  showBanner: boolean;
  showBannerMobile: boolean;
  overview: {
    order: SpaceOverviewSectionKey[];
    hidden: SpaceOverviewSectionKey[];
    rail: SpaceOverviewSectionKey[];
    hiddenMobile: SpaceOverviewSectionKey[];
    labels: SpaceOverviewLabelMap;
  };
  labels: SpaceScreenLabelMap;
  noun: SpaceNoun;
};

/**
 * Default overview `order` for unset layouts, blank layouts, and newly
 * created spaces. Visible main then rail, then the remaining (hidden)
 * sections. Core contributors sits after the stats cards (Members, Quests,
 * Signals, Agreements). New spaces show it; blank / unconfigured spaces
 * keep it hidden. Saved layouts keep their own `order`.
 */
export const DEFAULT_OVERVIEW_ORDER = [
  'people',
  'mission',
  'stats',
  'core-contributors',
  'quests',
  'top-signals',
  'ask',
  'upcoming-calls',
  'liquid-treasury',
  'around',
  'needs',
  'signals',
  'quarter',
  'activity',
  'governance',
  'ecosystem',
  'treasury',
  'token-holdings',
] as const satisfies readonly SpaceOverviewSectionKey[];

/**
 * Overview for existing / unconfigured spaces (blank `screen_layout` and
 * unset `overview`). Newly created spaces use
 * {@link NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS} instead.
 *
 * Main (web + mobile): people, mission, stats, quests, top-signals, ask.
 * Right panel: upcoming-calls, liquid-treasury.
 * Hidden: core-contributors, around, needs, signals, quarter, activity,
 * governance, ecosystem, treasury, token-holdings.
 * Core contributors stays in {@link DEFAULT_OVERVIEW_ORDER} after the stats
 * cards so a space that opts in, or a newly created space, gets that slot.
 * A section is never on both — rail membership removes it from main.
 */
export const DEFAULT_OVERVIEW_VISIBLE_SECTIONS = [
  'people',
  'mission',
  'stats',
  'quests',
  'top-signals',
  'ask',
  'upcoming-calls',
  'liquid-treasury',
] as const satisfies readonly SpaceOverviewSectionKey[];

export const DEFAULT_OVERVIEW_HIDDEN_SECTIONS: readonly SpaceOverviewSectionKey[] =
  DEFAULT_OVERVIEW_ORDER.filter(
    (key) =>
      !(DEFAULT_OVERVIEW_VISIBLE_SECTIONS as readonly string[]).includes(key),
  );

/**
 * Default right-panel membership. Tile order follows overview `order`.
 */
export const DEFAULT_OVERVIEW_RAIL_SECTIONS = [
  'upcoming-calls',
  'liquid-treasury',
] as const satisfies readonly SpaceOverviewSectionKey[];

/**
 * Unset / new-space overview shows the same widgets on mobile as on web.
 */
export const DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS: readonly SpaceOverviewSectionKey[] =
  [];

/**
 * Overview written for a newly created space. Same as
 * {@link DEFAULT_OVERVIEW_VISIBLE_SECTIONS} plus Core contributors after
 * the stats cards, on web and mobile (empty {@link NEW_SPACE_OVERVIEW_HIDDEN_MOBILE_SECTIONS}).
 */
export const NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS = [
  'people',
  'mission',
  'stats',
  'core-contributors',
  'quests',
  'top-signals',
  'ask',
  'upcoming-calls',
  'liquid-treasury',
] as const satisfies readonly SpaceOverviewSectionKey[];

export const NEW_SPACE_OVERVIEW_HIDDEN_SECTIONS: readonly SpaceOverviewSectionKey[] =
  DEFAULT_OVERVIEW_ORDER.filter(
    (key) =>
      !(NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS as readonly string[]).includes(key),
  );

export const NEW_SPACE_OVERVIEW_RAIL_SECTIONS = DEFAULT_OVERVIEW_RAIL_SECTIONS;

export const NEW_SPACE_OVERVIEW_HIDDEN_MOBILE_SECTIONS =
  DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS;

/**
 * Screens added after many spaces already had a saved layout. They stay off
 * unless a space opts in by listing them in its saved `order` (and not hiding
 * them). Blank layouts also keep them off via {@link LEGACY_DEFAULT_HIDDEN_SCREENS}.
 */
export const EXISTING_SPACE_OPT_IN_SCREENS = [
  'wallet',
  'messages',
  'ecosystem-navigation',
  'calendar',
] as const satisfies readonly SpaceScreenLayoutKey[];

/**
 * Overview widgets added after spaces already had a saved `overview` layout.
 * Saved layouts only stored `hidden` for the original keys (calendar was
 * later retired). Appending these
 * to `order` would turn them on unless they are treated as hidden until the
 * space lists them in saved `order` and not in `hidden`.
 * Blank / unconfigured spaces use {@link DEFAULT_OVERVIEW_VISIBLE_SECTIONS}
 * (those widgets are on, except `core-contributors`, which stays off until
 * a space opts in). Newly created spaces use
 * {@link NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS} and show Core contributors.
 */
export const EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS = [
  'mission',
  'stats',
  'upcoming-calls',
  'quests',
  'top-signals',
  'liquid-treasury',
  'core-contributors',
] as const satisfies readonly SpaceOverviewSectionKey[];

/**
 * Where Core contributors sits when a space turns it on: after the stats
 * cards (Members, Quests, Signals, Agreements). Fall back to mission, then
 * people, when a saved layout never listed `stats`.
 */
export const CORE_CONTRIBUTORS_OVERVIEW_AFTER = [
  'stats',
  'mission',
  'people',
] as const satisfies readonly SpaceOverviewSectionKey[];

/**
 * Screens off for spaces that never saved a layout (Visibility sheet —
 * existing web). Energy, pipeline, task board, and memory still use their own gates on web;
 * Compass + Memory are web-on and mobile-off via {@link LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS}.
 */
export const LEGACY_DEFAULT_HIDDEN_SCREENS = [
  ...EXISTING_SPACE_OPT_IN_SCREENS,
] as const satisfies readonly SpaceScreenLayoutKey[];

/**
 * Mobile-only screen hides for blank / existing defaults (Visibility sheet).
 * Compass + Memory stay on web; Calendar is already web-hidden.
 */
export const LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS = [
  'context',
  'memory',
] as const satisfies readonly SpaceScreenLayoutKey[];

/**
 * Screens off when a space is first created (Visibility sheet — new web).
 * Visible: Overview, Compass, Signals, Quests, Agreements, Treasury, Members.
 * Energy / Pipeline / Task Board use their own gates (the last two stay off
 * until enabled).
 */
export const NEW_SPACE_HIDDEN_SCREENS = [
  'ecosystem-navigation',
  'calendar',
  'wallet',
  'messages',
  'memory',
] as const satisfies readonly SpaceScreenLayoutKey[];

/**
 * Mobile-only screen hides written for a newly created space.
 * Compass stays on web; Memory is already web-hidden.
 */
export const NEW_SPACE_HIDDEN_MOBILE_SCREENS = [
  'context',
] as const satisfies readonly SpaceScreenLayoutKey[];

/**
 * Spaces that never saved a banner flag still show it on web. Defaults hide
 * the banner below `xl` (`showBannerMobile: false`) per the Visibility sheet.
 * New spaces also write web banner on via `defaultNewSpaceScreenLayout`.
 *
 * Pass `{ mobile: true }` for the below-`xl` chrome: when the web banner is
 * on, missing `showBannerMobile` follows web; explicit `false` hides it.
 */
export function spaceScreenShowsBanner(
  layout?: SpaceScreenLayoutInput | null,
  options?: { mobile?: boolean },
): boolean {
  const web = layout?.showBanner !== false;
  if (!options?.mobile) return web;
  if (!web) return false;
  return layout?.showBannerMobile !== false;
}

/** True when this space has never saved screen layout fields. */
export function isBlankSpaceScreenLayout(
  layout?: SpaceScreenLayoutInput | null,
): boolean {
  if (layout == null) return true;
  return (
    layout.order == null &&
    layout.hidden == null &&
    layout.hiddenMobile == null &&
    layout.showBanner == null &&
    layout.showBannerMobile == null &&
    layout.overview == null &&
    layout.labels == null &&
    layout.noun == null
  );
}

/** Layout written for a newly created space. */
export function defaultNewSpaceScreenLayout(): SpaceScreenLayout {
  return normalizeSpaceScreenLayout({
    showBanner: true,
    showBannerMobile: false,
    hidden: [...NEW_SPACE_HIDDEN_SCREENS],
    hiddenMobile: [...NEW_SPACE_HIDDEN_MOBILE_SCREENS],
    overview: defaultNewSpaceOverviewLayout(),
  });
}

const KEY_SET = new Set<string>(SPACE_SCREEN_LAYOUT_KEYS);

/** Pipeline and Task Board use their own switches, so they are not stored as hidden screens. */
const LOCKED_VISIBLE = new Set<SpaceScreenLayoutKey>([
  'pipeline',
  'task-board',
]);

export const DEFAULT_SPACE_SCREEN_ORDER: readonly SpaceScreenLayoutKey[] =
  SPACE_SCREEN_LAYOUT_KEYS;

export function isSpaceScreenLayoutKey(
  value: string,
): value is SpaceScreenLayoutKey {
  return KEY_SET.has(value);
}

/**
 * Saved order first. Screens missing from a saved list slot back into the
 * default sequence relative to the screens already placed.
 */
export function resolveSpaceScreenOrder(
  order?: readonly string[] | null,
): SpaceScreenLayoutKey[] {
  const result: SpaceScreenLayoutKey[] = [];
  const seen = new Set<SpaceScreenLayoutKey>();
  for (const key of order ?? []) {
    if (!isSpaceScreenLayoutKey(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  if (result.length === 0) {
    return [...DEFAULT_SPACE_SCREEN_ORDER];
  }
  for (const key of DEFAULT_SPACE_SCREEN_ORDER) {
    if (seen.has(key)) continue;
    const defaultIndex = DEFAULT_SPACE_SCREEN_ORDER.indexOf(key);
    let insertAt = 0;
    for (let index = 0; index < result.length; index += 1) {
      const placed = result[index];
      if (!placed) continue;
      if (DEFAULT_SPACE_SCREEN_ORDER.indexOf(placed) < defaultIndex) {
        insertAt = index + 1;
      }
    }
    result.splice(insertAt, 0, key);
    seen.add(key);
  }
  return result;
}

export function sanitizeSpaceScreenHidden(
  hidden?: readonly string[] | null,
): SpaceScreenLayoutKey[] {
  const result: SpaceScreenLayoutKey[] = [];
  const seen = new Set<SpaceScreenLayoutKey>();
  for (const key of hidden ?? []) {
    if (
      !isSpaceScreenLayoutKey(key) ||
      LOCKED_VISIBLE.has(key) ||
      seen.has(key)
    ) {
      continue;
    }
    seen.add(key);
    result.push(key);
  }
  return result;
}

/**
 * Mobile-only hides. Drops unknowns, duplicates, and keys already in `hidden`
 * (web-off). Pipeline and Task Board may appear here even though they are never
 * web-`hidden`.
 * Missing / empty → mobile follows web.
 */
export function sanitizeSpaceScreenHiddenMobile(
  hiddenMobile?: readonly string[] | null,
  hidden?: readonly string[] | null,
): SpaceScreenLayoutKey[] {
  const webHidden = new Set(sanitizeSpaceScreenHidden(hidden));
  const result: SpaceScreenLayoutKey[] = [];
  const seen = new Set<SpaceScreenLayoutKey>();
  for (const key of hiddenMobile ?? []) {
    if (!isSpaceScreenLayoutKey(key) || seen.has(key) || webHidden.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(key);
  }
  return result;
}

/**
 * Keep newer screens off for spaces that never listed them in a saved order.
 * Saving config with those screens visible (in `order`, not in `hidden`) opts in.
 */
export function resolveHiddenForExistingSpace(
  hidden?: readonly string[] | null,
  order?: readonly string[] | null,
): SpaceScreenLayoutKey[] {
  const result = sanitizeSpaceScreenHidden(hidden);
  const savedOrderKeys = new Set<SpaceScreenLayoutKey>();
  for (const key of order ?? []) {
    if (isSpaceScreenLayoutKey(key)) savedOrderKeys.add(key);
  }
  const hasSavedOrder = savedOrderKeys.size > 0;
  for (const key of EXISTING_SPACE_OPT_IN_SCREENS) {
    if (result.includes(key)) continue;
    if (hasSavedOrder && savedOrderKeys.has(key)) continue;
    result.push(key);
  }
  return result;
}

/** Drop unknown screens, unknown locales, and blank names. */
export function sanitizeSpaceScreenLabels(
  labels?: SpaceScreenLabelMap | null,
): SpaceScreenLabelMap {
  const result: SpaceScreenLabelMap = {};
  if (!labels) return result;
  for (const key of SPACE_SCREEN_LAYOUT_KEYS) {
    const entry = labels[key];
    if (!entry) continue;
    const cleaned: Partial<Record<SpaceScreenLabelLocale, string>> = {};
    for (const locale of SPACE_SCREEN_LABEL_LOCALES) {
      const text = entry[locale]?.trim().slice(0, SCREEN_LABEL_MAX);
      if (text) cleaned[locale] = text;
    }
    if (Object.keys(cleaned).length > 0) result[key] = cleaned;
  }
  return result;
}

/**
 * The name people see. A saved translation for this language wins. Otherwise
 * any saved language, then the app's own translation of the default name.
 */
export function resolveSpaceScreenLabel(
  labels: SpaceScreenLabelMap | null | undefined,
  key: SpaceScreenLayoutKey,
  locale: string,
  fallback: string,
): string {
  const entry = labels?.[key];
  if (!entry) return fallback;
  if (isSpaceScreenLabelLocale(locale)) {
    const local = entry[locale]?.trim();
    if (local) return local;
  }
  for (const code of SPACE_SCREEN_LABEL_LOCALES) {
    const text = entry[code]?.trim();
    if (text) return text;
  }
  return fallback;
}

/**
 * Overview defaults for existing / unconfigured spaces.
 * Used when `screen_layout` is blank or overview was never set.
 */
export function defaultSpaceOverviewLayout(): SpaceScreenLayout['overview'] {
  return {
    order: resolveSpaceOverviewOrder([...DEFAULT_OVERVIEW_ORDER]),
    hidden: [...DEFAULT_OVERVIEW_HIDDEN_SECTIONS],
    rail: [...DEFAULT_OVERVIEW_RAIL_SECTIONS],
    hiddenMobile: [...DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS],
    labels: {},
  };
}

/**
 * Overview written for a newly created space. Core contributors is on,
 * after the stats cards, on web and mobile.
 */
export function defaultNewSpaceOverviewLayout(): SpaceScreenLayout['overview'] {
  return {
    order: resolveSpaceOverviewOrder([...DEFAULT_OVERVIEW_ORDER]),
    hidden: [...NEW_SPACE_OVERVIEW_HIDDEN_SECTIONS],
    rail: [...NEW_SPACE_OVERVIEW_RAIL_SECTIONS],
    hiddenMobile: [...NEW_SPACE_OVERVIEW_HIDDEN_MOBILE_SECTIONS],
    labels: {},
  };
}

/** True when overview was never configured (missing or empty `{}`). */
export function isUnsetSpaceOverview(
  overview?: SpaceOverviewLayoutInput | null,
): boolean {
  if (overview == null) return true;
  return (
    overview.order == null &&
    overview.hidden == null &&
    overview.rail == null &&
    overview.hiddenMobile == null &&
    (overview.labels == null || Object.keys(overview.labels).length === 0)
  );
}

export function normalizeSpaceScreenLayout(
  layout?: SpaceScreenLayoutInput | null,
): SpaceScreenLayout {
  if (isBlankSpaceScreenLayout(layout)) {
    return {
      order: [...DEFAULT_SPACE_SCREEN_ORDER],
      hidden: [...LEGACY_DEFAULT_HIDDEN_SCREENS],
      hiddenMobile: [...LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS],
      showBanner: true,
      showBannerMobile: false,
      overview: defaultSpaceOverviewLayout(),
      labels: {},
      noun: sanitizeSpaceNoun(null),
    };
  }
  const hidden = resolveHiddenForExistingSpace(layout?.hidden, layout?.order);
  return {
    order: resolveSpaceScreenOrder(layout?.order),
    hidden,
    hiddenMobile: sanitizeSpaceScreenHiddenMobile(layout?.hiddenMobile, hidden),
    showBanner: spaceScreenShowsBanner(layout),
    // Preference only — effective mobile visibility still requires showBanner.
    showBannerMobile: layout?.showBannerMobile !== false,
    // Missing / empty overview → shared default layout. An explicit
    // `rail: []` (or other saved overview fields) keeps that choice.
    overview: isUnsetSpaceOverview(layout?.overview)
      ? defaultSpaceOverviewLayout()
      : normalizeSpaceOverviewLayout(layout?.overview),
    labels: sanitizeSpaceScreenLabels(layout?.labels),
    noun: sanitizeSpaceNoun(layout?.noun),
  };
}

const OVERVIEW_KEY_SET = new Set<string>(SPACE_OVERVIEW_SECTION_KEYS);

export function isSpaceOverviewSectionKey(
  value: string,
): value is SpaceOverviewSectionKey {
  return OVERVIEW_KEY_SET.has(value);
}

/** Saved overview order first. A section missing from a saved list keeps its default slot. */
export function resolveSpaceOverviewOrder(
  order?: readonly string[] | null,
): SpaceOverviewSectionKey[] {
  const result: SpaceOverviewSectionKey[] = [];
  const seen = new Set<SpaceOverviewSectionKey>();
  for (const key of order ?? []) {
    if (!isSpaceOverviewSectionKey(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  if (result.length === 0) return [...SPACE_OVERVIEW_SECTION_KEYS];
  for (const key of SPACE_OVERVIEW_SECTION_KEYS) {
    if (seen.has(key)) continue;
    // Core contributors' catalog slot is last in SPACE_OVERVIEW_SECTION_KEYS,
    // which is only the append order. Missing keys use the default overview
    // sequence so the widget sits after the stats cards, same as opt-in.
    const sequence =
      key === 'core-contributors'
        ? DEFAULT_OVERVIEW_ORDER
        : SPACE_OVERVIEW_SECTION_KEYS;
    const defaultIndex = sequence.indexOf(key);
    let insertAt = 0;
    for (let index = 0; index < result.length; index += 1) {
      const placed = result[index];
      if (!placed) continue;
      const placedIndex = sequence.indexOf(placed);
      if (placedIndex !== -1 && placedIndex < defaultIndex) {
        insertAt = index + 1;
      }
    }
    result.splice(insertAt, 0, key);
    seen.add(key);
  }
  return result;
}

export function sanitizeSpaceOverviewHidden(
  hidden?: readonly string[] | null,
): SpaceOverviewSectionKey[] {
  const result: SpaceOverviewSectionKey[] = [];
  const seen = new Set<SpaceOverviewSectionKey>();
  for (const key of hidden ?? []) {
    if (!isSpaceOverviewSectionKey(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

/** Right-panel tile keys. Unknown / duplicate entries are dropped. */
/**
 * Mobile-only overview hides. Drops unknowns, duplicates, and keys already in
 * `hidden` (web-off). Missing / empty → mobile follows web.
 */
export function sanitizeSpaceOverviewHiddenMobile(
  hiddenMobile?: readonly string[] | null,
  hidden?: readonly string[] | null,
): SpaceOverviewSectionKey[] {
  const webHidden = new Set(sanitizeSpaceOverviewHidden(hidden));
  const result: SpaceOverviewSectionKey[] = [];
  const seen = new Set<SpaceOverviewSectionKey>();
  for (const key of hiddenMobile ?? []) {
    if (
      !isSpaceOverviewSectionKey(key) ||
      seen.has(key) ||
      webHidden.has(key)
    ) {
      continue;
    }
    seen.add(key);
    result.push(key);
  }
  return result;
}

export function sanitizeSpaceOverviewRail(
  rail?: readonly string[] | null,
): SpaceOverviewSectionKey[] {
  const result: SpaceOverviewSectionKey[] = [];
  const seen = new Set<SpaceOverviewSectionKey>();
  for (const key of rail ?? []) {
    if (!isSpaceOverviewSectionKey(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

/** Drop unknown sections, unknown locales, and blank titles. */
export function sanitizeSpaceOverviewLabels(
  labels?: SpaceOverviewLabelMap | null,
): SpaceOverviewLabelMap {
  const result: SpaceOverviewLabelMap = {};
  if (!labels) return result;
  for (const key of SPACE_OVERVIEW_SECTION_KEYS) {
    const entry = labels[key];
    if (!entry) continue;
    const cleaned: Partial<Record<SpaceScreenLabelLocale, string>> = {};
    for (const locale of SPACE_SCREEN_LABEL_LOCALES) {
      const text = entry[locale]?.trim().slice(0, SCREEN_LABEL_MAX);
      if (text) cleaned[locale] = text;
    }
    if (Object.keys(cleaned).length > 0) result[key] = cleaned;
  }
  return result;
}

/**
 * The title people see. A saved translation for this language wins. Otherwise
 * any saved language, then the dashboard's own title.
 */
export function resolveSpaceOverviewLabel(
  labels: SpaceOverviewLabelMap | null | undefined,
  key: SpaceOverviewSectionKey,
  locale: string,
  fallback: string,
): string {
  const entry = labels?.[key];
  if (!entry) return fallback;
  if (isSpaceScreenLabelLocale(locale)) {
    const local = entry[locale]?.trim();
    if (local) return local;
  }
  for (const code of SPACE_SCREEN_LABEL_LOCALES) {
    const text = entry[code]?.trim();
    if (text) return text;
  }
  return fallback;
}

/**
 * Keep newer overview widgets off for spaces that never listed them in a
 * saved overview `order`. Saving config with those widgets visible (in
 * `order`, not in `hidden`) opts in. Mirror of {@link resolveHiddenForExistingSpace}.
 */
export function resolveHiddenForExistingOverview(
  hidden?: readonly string[] | null,
  order?: readonly string[] | null,
): SpaceOverviewSectionKey[] {
  const result = sanitizeSpaceOverviewHidden(hidden);
  const savedOrderKeys = new Set<SpaceOverviewSectionKey>();
  for (const key of order ?? []) {
    if (isSpaceOverviewSectionKey(key)) savedOrderKeys.add(key);
  }
  const hasSavedOrder = savedOrderKeys.size > 0;
  for (const key of EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS) {
    if (result.includes(key)) continue;
    if (hasSavedOrder && savedOrderKeys.has(key)) continue;
    result.push(key);
  }
  return result;
}

/**
 * The combined Mission card used to include the stats tiles. Saved layouts
 * that listed `mission` and not `stats` keep both, with `stats` in the same
 * slot (immediately after `mission`) on order, rail, and mobile-hide lists.
 * If `mission` was hidden, `stats` is hidden too.
 */
export function insertStatsAfterMissionSection(
  keys?: readonly string[] | null,
): string[] | null | undefined {
  if (keys == null) return keys;
  if (keys.includes('stats')) return [...keys];
  const result: string[] = [];
  for (const key of keys) {
    result.push(key);
    if (key === 'mission') result.push('stats');
  }
  return result;
}

export function normalizeSpaceOverviewLayout(
  overview?: SpaceOverviewLayoutInput | null,
): SpaceScreenLayout['overview'] {
  if (isUnsetSpaceOverview(overview)) {
    return defaultSpaceOverviewLayout();
  }
  const order = insertStatsAfterMissionSection(overview?.order);
  const hiddenInput = insertStatsAfterMissionSection(overview?.hidden);
  const rail = insertStatsAfterMissionSection(overview?.rail);
  const hiddenMobileInput = insertStatsAfterMissionSection(
    overview?.hiddenMobile,
  );
  const hidden = resolveHiddenForExistingOverview(hiddenInput, order);
  return {
    order: resolveSpaceOverviewOrder(order),
    hidden,
    rail: sanitizeSpaceOverviewRail(rail),
    hiddenMobile: sanitizeSpaceOverviewHiddenMobile(hiddenMobileInput, hidden),
    labels: sanitizeSpaceOverviewLabels(overview?.labels),
  };
}

/**
 * Overview config for display. Unset overview → shared default layout
 * including the side panel. Explicit `rail: []` stays empty.
 * Matches `normalizeSpaceScreenLayout`.
 */
export function resolveSpaceOverviewLayout(
  layout?: SpaceScreenLayoutInput | null,
): SpaceScreenLayout['overview'] {
  if (isUnsetSpaceOverview(layout?.overview)) {
    return defaultSpaceOverviewLayout();
  }
  return normalizeSpaceOverviewLayout(layout!.overview);
}

export function visibleOverviewSections(
  layout?: SpaceScreenLayoutInput | null,
  options?: { mobile?: boolean },
): SpaceOverviewSectionKey[] {
  const overview = resolveSpaceOverviewLayout(layout);
  const hidden = new Set(overview.hidden);
  const hiddenMobile = options?.mobile ? new Set(overview.hiddenMobile) : null;
  return overview.order.filter((key) => {
    if (hidden.has(key)) return false;
    if (hiddenMobile?.has(key)) return false;
    return true;
  });
}

/**
 * People ("In this space") shows a title only when it is not the first
 * visible widget in the Space Overview layout.
 */
export function shouldShowOverviewPeopleTitle(
  visibleSections: readonly SpaceOverviewSectionKey[],
): boolean {
  return visibleSections[0] !== 'people';
}

/** Visible overview sections that stay in the main column (never also on rail). */
export function visibleOverviewMainSections(
  layout?: SpaceScreenLayoutInput | null,
  options?: { mobile?: boolean },
): SpaceOverviewSectionKey[] {
  const overview = resolveSpaceOverviewLayout(layout);
  const rail = new Set(overview.rail);
  return visibleOverviewSections(layout, options).filter(
    (key) => !rail.has(key),
  );
}

/**
 * Visible overview sections for the right tile panel, in overview `order`.
 * `rail` is membership only — moving a section up in the editor keeps it first
 * in the right panel when that section is toggled onto the rail.
 * Empty when nothing is assigned — callers should hide the panel.
 */
export function visibleOverviewRailSections(
  layout?: SpaceScreenLayoutInput | null,
  options?: { mobile?: boolean },
): SpaceOverviewSectionKey[] {
  const overview = resolveSpaceOverviewLayout(layout);
  const rail = new Set(overview.rail);
  return visibleOverviewSections(layout, options).filter((key) =>
    rail.has(key),
  );
}

/**
 * Which overview datasets the dashboard should start before paint.
 * Needs, the signal list, and the quarter read the catalog. Needs and
 * activity read agreements. Treasury and token holdings read balances.
 * The default widgets load their own data and leave these off.
 */
export function overviewOpeningLoads(
  sections: readonly SpaceOverviewSectionKey[],
): { catalog: boolean; documents: boolean; treasury: boolean } {
  const has = (key: SpaceOverviewSectionKey) => sections.includes(key);
  return {
    catalog: has('needs') || has('signals') || has('quarter'),
    documents: has('needs') || has('activity'),
    treasury: has('treasury') || has('token-holdings'),
  };
}

export function moveVisibleOverviewSection(
  order: readonly string[] | null | undefined,
  key: SpaceOverviewSectionKey,
  direction: -1 | 1,
): SpaceOverviewSectionKey[] {
  const resolved = resolveSpaceOverviewOrder(order);
  const index = resolved.indexOf(key);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= resolved.length) {
    return resolved;
  }
  const swapped = [...resolved];
  const moved = swapped[index];
  if (!moved) return resolved;
  swapped.splice(index, 1);
  swapped.splice(nextIndex, 0, moved);
  return swapped;
}

export function setSpaceOverviewHidden(
  hidden: readonly string[] | null | undefined,
  key: SpaceOverviewSectionKey,
  hiddenNext: boolean,
): SpaceOverviewSectionKey[] {
  const current = sanitizeSpaceOverviewHidden(hidden);
  if (!hiddenNext) return current.filter((item) => item !== key);
  if (current.includes(key)) return current;
  return [...current, key];
}

/** Toggle mobile-only hide. When clearing, the section follows web again. */
export function setSpaceOverviewHiddenMobile(
  hiddenMobile: readonly string[] | null | undefined,
  hidden: readonly string[] | null | undefined,
  key: SpaceOverviewSectionKey,
  hiddenOnMobile: boolean,
): SpaceOverviewSectionKey[] {
  const current = sanitizeSpaceOverviewHiddenMobile(hiddenMobile, hidden);
  if (!hiddenOnMobile) return current.filter((item) => item !== key);
  if (current.includes(key)) return current;
  return sanitizeSpaceOverviewHiddenMobile([...current, key], hidden);
}

/** Add or remove a section from the overview right panel. */
export function setSpaceOverviewRail(
  rail: readonly string[] | null | undefined,
  key: SpaceOverviewSectionKey,
  inRail: boolean,
): SpaceOverviewSectionKey[] {
  const current = sanitizeSpaceOverviewRail(rail);
  if (!inRail) return current.filter((item) => item !== key);
  if (current.includes(key)) return current;
  return [...current, key];
}

/**
 * Turn one overview widget on in a stored `screen_layout.overview` value.
 * Used to enable Core contributors for selected spaces without touching
 * others. Operates on the raw saved JSON so a widget that was never listed
 * is inserted after `after` instead of the auto-fill slot at the end of
 * {@link SPACE_OVERVIEW_SECTION_KEYS}.
 *
 * Already-listed widgets keep their saved slot. `hidden` / `hiddenMobile`
 * drop the key so web and mobile both show it. Rail and labels are left
 * alone. Idempotent: a layout that already shows the widget is unchanged
 * once those hidden flags are cleared.
 *
 * When saved `order` is missing, empty, or has no known keys, the default
 * order is written and {@link resolveHiddenForExistingOverview} is applied
 * first so other opt-in widgets stay off; only `key` is unhidden.
 */
export function enableOverviewSectionAfter(
  overview: SpaceOverviewLayoutInput | null | undefined,
  key: SpaceOverviewSectionKey,
  after: readonly SpaceOverviewSectionKey[],
): SpaceOverviewLayoutInput {
  if (isUnsetSpaceOverview(overview) || overview == null) {
    const defaults = defaultSpaceOverviewLayout();
    return {
      order: [...defaults.order],
      hidden: defaults.hidden.filter((item) => item !== key),
      rail: [...defaults.rail],
      hiddenMobile: defaults.hiddenMobile.filter((item) => item !== key),
      labels: { ...defaults.labels },
    };
  }

  const saved = overview;
  const rawOrder = Array.isArray(saved.order) ? [...saved.order] : null;
  const hasValidOrder =
    rawOrder != null &&
    rawOrder.some((item) => isSpaceOverviewSectionKey(item));
  let order: SpaceOverviewLayoutInput['order'] = saved.order;
  let hidden: SpaceOverviewSectionKey[];
  if (rawOrder == null || !hasValidOrder) {
    order = [...DEFAULT_OVERVIEW_ORDER];
    hidden = resolveHiddenForExistingOverview(saved.hidden, saved.order).filter(
      (item) => item !== key,
    );
  } else {
    if (!rawOrder.includes(key)) {
      const next = [...rawOrder];
      let insertAt = 0;
      for (const anchor of after) {
        const at = next.indexOf(anchor);
        if (at !== -1) {
          insertAt = at + 1;
          break;
        }
      }
      next.splice(insertAt, 0, key);
      order = next;
    }
    hidden = sanitizeSpaceOverviewHidden(saved.hidden).filter(
      (item) => item !== key,
    );
  }

  return {
    order,
    hidden,
    rail: saved.rail,
    hiddenMobile: sanitizeSpaceOverviewHiddenMobile(
      saved.hiddenMobile,
      hidden,
    ).filter((item) => item !== key),
    labels: saved.labels,
  };
}

/**
 * Enable one overview widget on a stored `screen_layout`. Blank layouts also
 * keep the effective mobile navigation defaults ({@link LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS}
 * and `showBannerMobile: false`) so writing `overview` does not turn Compass
 * and Memory on below `xl`. Non-blank layouts only change `overview`.
 */
export function enableOverviewSectionOnSpaceScreenLayout(
  layout: SpaceScreenLayoutInput | null | undefined,
  key: SpaceOverviewSectionKey,
  after: readonly SpaceOverviewSectionKey[],
): SpaceScreenLayoutInput {
  const overview = enableOverviewSectionAfter(layout?.overview, key, after);
  if (isBlankSpaceScreenLayout(layout)) {
    return {
      overview,
      hiddenMobile: [...LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS],
      showBannerMobile: false,
    };
  }
  return { ...layout, overview };
}

/**
 * True when saved `order` lists `key` last, immediately after its catalog
 * predecessor ({@link SPACE_OVERVIEW_SECTION_KEYS}). That is how Core
 * contributors was auto-appended (position 18/18 after liquid-treasury), not
 * an explicit drag/reorder. Uses the stored keys only: filling missing
 * sections would put the catalog predecessor in front of a last-slot key
 * and treat a real reorder as an auto-append.
 */
export function isOverviewSectionAtCatalogTail(
  order: readonly string[] | null | undefined,
  key: SpaceOverviewSectionKey,
): boolean {
  const listed: SpaceOverviewSectionKey[] = [];
  const seen = new Set<SpaceOverviewSectionKey>();
  for (const item of order ?? []) {
    if (!isSpaceOverviewSectionKey(item) || seen.has(item)) continue;
    seen.add(item);
    listed.push(item);
  }
  const index = listed.indexOf(key);
  if (index === -1 || index !== listed.length - 1) return false;
  const catalogIndex = SPACE_OVERVIEW_SECTION_KEYS.indexOf(key);
  if (catalogIndex <= 0) return false;
  const predecessor = SPACE_OVERVIEW_SECTION_KEYS[catalogIndex - 1];
  return predecessor != null && listed[index - 1] === predecessor;
}

/**
 * Turn a widget on for Space Settings. If the space never placed it (missing
 * from saved `order`, or auto-appended at the catalog tail), insert after
 * `after`. An explicit reorder keeps that slot.
 */
export function showOverviewSectionAfter(
  overview: SpaceOverviewLayoutInput | null | undefined,
  key: SpaceOverviewSectionKey,
  after: readonly SpaceOverviewSectionKey[],
): SpaceOverviewLayoutInput {
  const listed = Array.isArray(overview?.order) && overview.order.includes(key);
  const unplaced =
    !listed || isOverviewSectionAtCatalogTail(overview?.order, key);
  if (!unplaced) {
    return enableOverviewSectionAfter(overview, key, after);
  }
  const strippedOrder = Array.isArray(overview?.order)
    ? overview.order.filter((item) => item !== key)
    : overview?.order;
  return enableOverviewSectionAfter(
    overview == null ? overview : { ...overview, order: strippedOrder },
    key,
    after,
  );
}

/** Screens the configuration list can show. Energy and memory follow their gates. */
export function spaceScreenEditorKeys(options: {
  order?: readonly string[] | null;
  energyEnabled: boolean;
  memoryEnabled: boolean;
}): SpaceScreenLayoutKey[] {
  return resolveSpaceScreenOrder(options.order).filter((key) => {
    if (key === 'energy') return options.energyEnabled;
    if (key === 'memory') return options.memoryEnabled;
    return true;
  });
}

export function moveVisibleSpaceScreen(
  order: readonly string[] | null | undefined,
  visible: readonly SpaceScreenLayoutKey[],
  key: SpaceScreenLayoutKey,
  direction: -1 | 1,
): SpaceScreenLayoutKey[] {
  const resolved = resolveSpaceScreenOrder(order);
  const visibleSet = new Set(visible);
  const currentVisible = resolved.filter((item) => visibleSet.has(item));
  const index = currentVisible.indexOf(key);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= currentVisible.length) {
    return resolved;
  }
  const swapped = [...currentVisible];
  const moved = swapped[index];
  if (!moved) return resolved;
  swapped.splice(index, 1);
  swapped.splice(nextIndex, 0, moved);
  let cursor = 0;
  return resolved.map((item) =>
    visibleSet.has(item) ? swapped[cursor++] ?? item : item,
  );
}

export function setSpaceScreenHidden(
  hidden: readonly string[] | null | undefined,
  key: SpaceScreenLayoutKey,
  hiddenNext: boolean,
): SpaceScreenLayoutKey[] {
  const current = sanitizeSpaceScreenHidden(hidden);
  if (LOCKED_VISIBLE.has(key)) return current;
  if (!hiddenNext) return current.filter((item) => item !== key);
  if (current.includes(key)) return current;
  return [...current, key];
}

/** Toggle mobile-only hide. When clearing, the screen follows web again. */
export function setSpaceScreenHiddenMobile(
  hiddenMobile: readonly string[] | null | undefined,
  hidden: readonly string[] | null | undefined,
  key: SpaceScreenLayoutKey,
  hiddenOnMobile: boolean,
): SpaceScreenLayoutKey[] {
  const current = sanitizeSpaceScreenHiddenMobile(hiddenMobile, hidden);
  if (!hiddenOnMobile) return current.filter((item) => item !== key);
  if (current.includes(key)) return current;
  return sanitizeSpaceScreenHiddenMobile([...current, key], hidden);
}
