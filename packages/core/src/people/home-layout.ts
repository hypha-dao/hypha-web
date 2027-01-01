/**
 * Order, visibility and column of the widgets on a member's Home. Saved per
 * person in `people.home_layout`. Modeled on the Space Overview layout in
 * `../space/screen-layout.ts`: `order` is one ordered list, `rail` is the set
 * of widgets that sit in the right column, `hidden` turns a widget off and
 * `hiddenMobile` turns it off below the desktop breakpoint only.
 */
import { z } from 'zod';

export const HOME_WIDGET_KEYS = [
  'waiting-on-you',
  'my-adventures',
  'my-drafts',
  'relevant-signals',
  'spaces-for-you',
  'my-wallet',
  'calls',
  'across-the-platform',
] as const;

export type HomeWidgetKey = (typeof HOME_WIDGET_KEYS)[number];

/** Which column a widget renders in. Its rows are laid out for that width. */
export type HomeWidgetSlot = 'main' | 'rail';

export type HomeLayoutInput = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  rail?: readonly string[] | null;
  hiddenMobile?: readonly string[] | null;
};

export type HomeLayout = {
  order: HomeWidgetKey[];
  hidden: HomeWidgetKey[];
  rail: HomeWidgetKey[];
  hiddenMobile: HomeWidgetKey[];
};

export const DEFAULT_HOME_ORDER: readonly HomeWidgetKey[] = [
  // Featured spaces: first in the main column, above Waiting on you.
  'spaces-for-you',
  'waiting-on-you',
  'my-adventures',
  'my-drafts',
  'relevant-signals',
  'my-wallet',
  'calls',
  'across-the-platform',
];
/**
 * Off until the person turns it on in Customize Home. Across the platform is
 * there to add, and is not on Home by default.
 */
export const DEFAULT_HOME_HIDDEN: readonly HomeWidgetKey[] = [
  'across-the-platform',
];
export const DEFAULT_HOME_RAIL: readonly HomeWidgetKey[] = [
  'my-wallet',
  'calls',
  'across-the-platform',
];
export const DEFAULT_HOME_HIDDEN_MOBILE: readonly HomeWidgetKey[] = [];

/**
 * A widget added to Home after people saved a layout can name the widget it
 * goes directly above. My wallet sits on top of Calls, so in a saved layout it
 * goes right before Calls, in the column the person gave Calls, wherever
 * that is.
 */
const HOME_WIDGET_PLACED_ABOVE: Partial<Record<HomeWidgetKey, HomeWidgetKey>> =
  { 'my-wallet': 'calls' };

/**
 * The same for a widget that goes directly below another. My drafts follows
 * My adventures, so in a saved layout it goes right after My adventures, in
 * the column the person gave My adventures.
 */
const HOME_WIDGET_PLACED_BELOW: Partial<Record<HomeWidgetKey, HomeWidgetKey>> =
  { 'my-drafts': 'my-adventures' };

const homeWidgetKeysField = z
  .array(z.enum(HOME_WIDGET_KEYS))
  .max(HOME_WIDGET_KEYS.length)
  .nullish();

/**
 * What `PATCH /api/v1/people/me/home/layout` accepts. Only known widget keys,
 * each list no longer than the catalog. The server saves the normalized form.
 */
export const homeLayoutSchema = z.object({
  order: homeWidgetKeysField,
  hidden: homeWidgetKeysField,
  rail: homeWidgetKeysField,
  hiddenMobile: homeWidgetKeysField,
});

const HOME_WIDGET_KEY_SET: ReadonlySet<string> = new Set(HOME_WIDGET_KEYS);

export function isHomeWidgetKey(value: unknown): value is HomeWidgetKey {
  return typeof value === 'string' && HOME_WIDGET_KEY_SET.has(value);
}

function knownKeys(values: unknown): HomeWidgetKey[] {
  const result: HomeWidgetKey[] = [];
  if (!Array.isArray(values)) return result;
  const seen = new Set<HomeWidgetKey>();
  for (const key of values) {
    if (!isHomeWidgetKey(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

/**
 * Saved order first. A widget missing from a saved list (one added after the
 * person saved) goes directly above the widget it names in
 * `HOME_WIDGET_PLACED_ABOVE`, or directly below the one it names in
 * `HOME_WIDGET_PLACED_BELOW`, when that one is in the list; otherwise to its
 * default slot, after the widgets that precede it by default. The saved
 * widgets keep their order. Unknown and retired keys are dropped.
 */
export function resolveHomeWidgetOrder(
  order?: readonly string[] | null,
): HomeWidgetKey[] {
  const result = knownKeys(order);
  if (result.length === 0) return [...DEFAULT_HOME_ORDER];
  const seen = new Set(result);
  for (const key of DEFAULT_HOME_ORDER) {
    if (seen.has(key)) continue;
    const below = HOME_WIDGET_PLACED_ABOVE[key];
    const belowAt = below ? result.indexOf(below) : -1;
    const above = HOME_WIDGET_PLACED_BELOW[key];
    const aboveAt = above ? result.indexOf(above) : -1;
    const defaultIndex = DEFAULT_HOME_ORDER.indexOf(key);
    let insertAt = 0;
    if (belowAt >= 0) {
      insertAt = belowAt;
    } else if (aboveAt >= 0) {
      insertAt = aboveAt + 1;
    } else {
      result.forEach((placed, index) => {
        if (DEFAULT_HOME_ORDER.indexOf(placed) < defaultIndex) {
          insertAt = index + 1;
        }
      });
    }
    result.splice(insertAt, 0, key);
    seen.add(key);
  }
  return result;
}

/**
 * The widgets that are off. Never saved (`null`) means the default: the
 * widgets that are off by default. A saved list is the person's choice, as it
 * is: a widget they left on stays on, whatever the default becomes. A widget
 * added after the person saved (it is not in their saved order) is off when
 * it is off by default.
 */
export function sanitizeHomeWidgetHidden(
  hidden?: readonly string[] | null,
  savedOrder?: readonly string[] | null,
): HomeWidgetKey[] {
  if (!Array.isArray(hidden)) return [...DEFAULT_HOME_HIDDEN];
  const result = knownKeys(hidden);
  const saved = knownKeys(savedOrder);
  if (saved.length === 0) return result;
  for (const key of DEFAULT_HOME_HIDDEN) {
    if (!saved.includes(key) && !result.includes(key)) result.push(key);
  }
  return result;
}

/**
 * Right-column membership. Never saved (`null`) means the default rail. A
 * widget added after the person saved goes in the column of the widget it
 * sits above or below (`HOME_WIDGET_PLACED_ABOVE`, `HOME_WIDGET_PLACED_BELOW`)
 * when the person placed that one, otherwise in its default column. A saved
 * empty list is a choice: no rail.
 */
export function sanitizeHomeWidgetRail(
  rail?: readonly string[] | null,
  savedOrder?: readonly string[] | null,
): HomeWidgetKey[] {
  if (!Array.isArray(rail)) return [...DEFAULT_HOME_RAIL];
  const result = knownKeys(rail);
  const saved = knownKeys(savedOrder);
  if (saved.length === 0) return result;
  const known = new Set(saved);
  for (const key of DEFAULT_HOME_ORDER) {
    if (known.has(key) || result.includes(key)) continue;
    const beside =
      HOME_WIDGET_PLACED_ABOVE[key] ?? HOME_WIDGET_PLACED_BELOW[key];
    // Next to a widget the person placed: the column they gave that one.
    const inRail =
      beside && known.has(beside)
        ? result.includes(beside)
        : DEFAULT_HOME_RAIL.includes(key);
    if (inRail) result.push(key);
  }
  return result;
}

/** Mobile-only hides. A widget that is off everywhere is not listed again. */
export function sanitizeHomeWidgetHiddenMobile(
  hiddenMobile?: readonly string[] | null,
  hidden?: readonly string[] | null,
): HomeWidgetKey[] {
  const off = new Set(sanitizeHomeWidgetHidden(hidden));
  return knownKeys(hiddenMobile).filter((key) => !off.has(key));
}

export function defaultHomeLayout(): HomeLayout {
  return {
    order: [...DEFAULT_HOME_ORDER],
    hidden: [...DEFAULT_HOME_HIDDEN],
    rail: [...DEFAULT_HOME_RAIL],
    hiddenMobile: [...DEFAULT_HOME_HIDDEN_MOBILE],
  };
}

/** True when nothing was ever saved: `null`, not an object, or `{}`. */
export function isUnsetHomeLayout(layout: unknown): boolean {
  if (layout == null || typeof layout !== 'object' || Array.isArray(layout)) {
    return true;
  }
  const input = layout as HomeLayoutInput;
  return (
    input.order == null &&
    input.hidden == null &&
    input.rail == null &&
    input.hiddenMobile == null
  );
}

/**
 * A layout Home can render, from whatever is stored. Never throws: anything
 * unreadable falls back to the default layout.
 */
export function normalizeHomeLayout(layout?: unknown): HomeLayout {
  if (isUnsetHomeLayout(layout)) return defaultHomeLayout();
  const input = layout as HomeLayoutInput;
  const hidden = sanitizeHomeWidgetHidden(input.hidden, input.order);
  return {
    order: resolveHomeWidgetOrder(input.order),
    hidden,
    rail: sanitizeHomeWidgetRail(input.rail, input.order),
    hiddenMobile: sanitizeHomeWidgetHiddenMobile(input.hiddenMobile, hidden),
  };
}

export function homeLayoutsEqual(left: HomeLayout, right: HomeLayout): boolean {
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((key, index) => key === b[index]);
  const sameSet = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((key) => b.includes(key));
  return (
    same(left.order, right.order) &&
    sameSet(left.hidden, right.hidden) &&
    sameSet(left.rail, right.rail) &&
    sameSet(left.hiddenMobile, right.hiddenMobile)
  );
}

/** Widgets that are on, in order. `mobile` also drops the mobile-only hides. */
export function visibleHomeWidgets(
  layout: HomeLayout,
  options?: { mobile?: boolean },
): HomeWidgetKey[] {
  const hidden = new Set(layout.hidden);
  const hiddenMobile = options?.mobile ? new Set(layout.hiddenMobile) : null;
  return layout.order.filter(
    (key) => !hidden.has(key) && !hiddenMobile?.has(key),
  );
}

/**
 * The two columns. Each keeps the relative `order` of its widgets. An empty
 * `rail` means Home drops the right column and the main one takes the width.
 */
export function homeLayoutColumns(layout: HomeLayout): {
  main: HomeWidgetKey[];
  rail: HomeWidgetKey[];
} {
  const rail = new Set(layout.rail);
  const visible = visibleHomeWidgets(layout);
  return {
    main: visible.filter((key) => !rail.has(key)),
    rail: visible.filter((key) => rail.has(key)),
  };
}

/**
 * What Home renders for the space it has. On a phone every widget that is on
 * (and not hidden on mobile) stacks in `order`. On a desktop too narrow for
 * two columns the same happens without the mobile hides. Otherwise the two
 * columns, and no rail when nothing is in it.
 */
export function resolveHomeColumns(
  layout: HomeLayout,
  { mobile, wide }: { mobile: boolean; wide: boolean },
): { main: HomeWidgetKey[]; rail: HomeWidgetKey[] } {
  if (mobile) return { main: visibleHomeWidgets(layout, { mobile }), rail: [] };
  if (!wide) return { main: visibleHomeWidgets(layout), rail: [] };
  return homeLayoutColumns(layout);
}

export function homeWidgetSlot(
  layout: HomeLayout,
  key: HomeWidgetKey,
): HomeWidgetSlot {
  return layout.rail.includes(key) ? 'rail' : 'main';
}

/**
 * Move a visible widget one step among the visible ones. Hidden widgets keep
 * their place in the saved list, so turning one back on returns it there.
 */
export function moveVisibleHomeWidget(
  layout: HomeLayout,
  key: HomeWidgetKey,
  direction: -1 | 1,
): HomeLayout {
  const visible = visibleHomeWidgets(layout);
  const index = visible.indexOf(key);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= visible.length) return layout;
  const swapped = [...visible];
  swapped.splice(index, 1);
  swapped.splice(nextIndex, 0, key);
  const visibleSet = new Set(visible);
  let cursor = 0;
  return {
    ...layout,
    order: layout.order.map((item) =>
      visibleSet.has(item) ? swapped[cursor++] ?? item : item,
    ),
  };
}

export function setHomeWidgetHidden(
  layout: HomeLayout,
  key: HomeWidgetKey,
  hidden: boolean,
): HomeLayout {
  const current = layout.hidden.filter((item) => item !== key);
  const next = hidden ? [...current, key] : current;
  return {
    ...layout,
    hidden: next,
    hiddenMobile: sanitizeHomeWidgetHiddenMobile(layout.hiddenMobile, next),
  };
}

export function setHomeWidgetRail(
  layout: HomeLayout,
  key: HomeWidgetKey,
  inRail: boolean,
): HomeLayout {
  const current = layout.rail.filter((item) => item !== key);
  return { ...layout, rail: inRail ? [...current, key] : current };
}

export function setHomeWidgetHiddenMobile(
  layout: HomeLayout,
  key: HomeWidgetKey,
  hiddenOnMobile: boolean,
): HomeLayout {
  const current = layout.hiddenMobile.filter((item) => item !== key);
  return {
    ...layout,
    hiddenMobile: sanitizeHomeWidgetHiddenMobile(
      hiddenOnMobile ? [...current, key] : current,
      layout.hidden,
    ),
  };
}
