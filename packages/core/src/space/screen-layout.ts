/**
 * Order and visibility of the screens in a space.
 * Pipeline activation is `spaces.pipeline_enabled`, not a hidden flag.
 * Energy and memory are omitted by their own gates. Overview can be hidden.
 */

export const SPACE_SCREEN_LAYOUT_KEYS = [
  'overview',
  'energy',
  'context',
  'coherence',
  'quests',
  'pipeline',
  'agreements',
  'treasury',
  'wallet',
  'members',
  'calendar',
  'messages',
  'memory',
] as const;

export type SpaceScreenLayoutKey = (typeof SPACE_SCREEN_LAYOUT_KEYS)[number];

/**
 * Public path for the North Star screen. The stored screen key stays `context`.
 */
export const SPACE_CONTEXT_PATH_SEGMENT = 'north-star';

/** Same locales as the app. A custom screen name is stored per locale inside `screen_layout`. */
export const SPACE_SCREEN_LABEL_LOCALES = [
  'en',
  'pt',
  'es',
  'fr',
  'de',
  'mk',
  'nl',
  'no',
] as const;

export type SpaceScreenLabelLocale =
  (typeof SPACE_SCREEN_LABEL_LOCALES)[number];

export type SpaceScreenLabelMap = Partial<
  Record<SpaceScreenLayoutKey, Partial<Record<SpaceScreenLabelLocale, string>>>
>;

const SCREEN_LABEL_MAX = 48;

/**
 * Parts of the overview. Saved inside `screen_layout`, not a new column.
 * Missing order or hidden means every section, in this sequence.
 */
export const SPACE_OVERVIEW_SECTION_KEYS = [
  'people',
  'around',
  'ask',
  'needs',
  'signals',
  'quarter',
  'activity',
  'calendar',
  'governance',
  'ecosystem',
  'treasury',
] as const;

export type SpaceOverviewSectionKey =
  (typeof SPACE_OVERVIEW_SECTION_KEYS)[number];

export type SpaceOverviewLabelMap = Partial<
  Record<
    SpaceOverviewSectionKey,
    Partial<Record<SpaceScreenLabelLocale, string>>
  >
>;

export type SpaceOverviewLayoutInput = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  /** Custom section titles. Missing locale uses the dashboard title, then any saved language. */
  labels?: SpaceOverviewLabelMap | null;
};

export type SpaceScreenLayoutInput = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  /** False hides the space photo and name. Missing keeps the saved default for that space. */
  showBanner?: boolean | null;
  overview?: SpaceOverviewLayoutInput | null;
  /** Custom names. Missing locale uses the app's translation, then any saved language. */
  labels?: SpaceScreenLabelMap | null;
};

export type SpaceScreenLayout = {
  order: SpaceScreenLayoutKey[];
  hidden: SpaceScreenLayoutKey[];
  showBanner: boolean;
  overview: {
    order: SpaceOverviewSectionKey[];
    hidden: SpaceOverviewSectionKey[];
    labels: SpaceOverviewLabelMap;
  };
  labels: SpaceScreenLabelMap;
};

/**
 * Overview parts that stay on for a new space. Everything else starts hidden.
 * People and Ask match the default configuration screen.
 */
export const DEFAULT_OVERVIEW_VISIBLE_SECTIONS = [
  'people',
  'ask',
] as const satisfies readonly SpaceOverviewSectionKey[];

export const DEFAULT_OVERVIEW_HIDDEN_SECTIONS: readonly SpaceOverviewSectionKey[] =
  SPACE_OVERVIEW_SECTION_KEYS.filter(
    (key) =>
      !(DEFAULT_OVERVIEW_VISIBLE_SECTIONS as readonly string[]).includes(key),
  );

/**
 * Spaces that never saved a banner flag still show it. New spaces write
 * `showBanner: false` via `defaultNewSpaceScreenLayout`.
 */
export function spaceScreenShowsBanner(
  layout?: SpaceScreenLayoutInput | null,
): boolean {
  return layout?.showBanner !== false;
}

/** Layout written for a newly created space. */
export function defaultNewSpaceScreenLayout(): SpaceScreenLayout {
  return normalizeSpaceScreenLayout({
    showBanner: false,
    overview: { hidden: [...DEFAULT_OVERVIEW_HIDDEN_SECTIONS] },
  });
}

const KEY_SET = new Set<string>(SPACE_SCREEN_LAYOUT_KEYS);

/** Pipeline uses its own switch, so it is not stored as a hidden screen. */
const LOCKED_VISIBLE = new Set<SpaceScreenLayoutKey>(['pipeline']);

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

export function isSpaceScreenLabelLocale(
  value: string,
): value is SpaceScreenLabelLocale {
  return (SPACE_SCREEN_LABEL_LOCALES as readonly string[]).includes(value);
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

export function normalizeSpaceScreenLayout(
  layout?: SpaceScreenLayoutInput | null,
): SpaceScreenLayout {
  return {
    order: resolveSpaceScreenOrder(layout?.order),
    hidden: sanitizeSpaceScreenHidden(layout?.hidden),
    showBanner: spaceScreenShowsBanner(layout),
    overview: normalizeSpaceOverviewLayout(layout?.overview),
    labels: sanitizeSpaceScreenLabels(layout?.labels),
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
    const defaultIndex = SPACE_OVERVIEW_SECTION_KEYS.indexOf(key);
    let insertAt = 0;
    for (let index = 0; index < result.length; index += 1) {
      const placed = result[index];
      if (!placed) continue;
      if (SPACE_OVERVIEW_SECTION_KEYS.indexOf(placed) < defaultIndex) {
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

export function normalizeSpaceOverviewLayout(
  overview?: SpaceOverviewLayoutInput | null,
): SpaceScreenLayout['overview'] {
  return {
    order: resolveSpaceOverviewOrder(overview?.order),
    hidden: sanitizeSpaceOverviewHidden(overview?.hidden),
    labels: sanitizeSpaceOverviewLabels(overview?.labels),
  };
}

export function visibleOverviewSections(
  layout?: SpaceScreenLayoutInput | null,
): SpaceOverviewSectionKey[] {
  const overview = normalizeSpaceOverviewLayout(layout?.overview);
  const hidden = new Set(overview.hidden);
  return overview.order.filter((key) => !hidden.has(key));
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
