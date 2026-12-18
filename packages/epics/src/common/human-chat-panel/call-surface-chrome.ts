/**
 * Floating call chrome (#2597 Step C): where the controls bar sits, how big its buttons are,
 * what overflows into More, when it hides, and how far tile labels move out of its way.
 * Pure functions only; `call-surface.tsx` measures and renders.
 */

/** The window the call is shown in. `sharePanel` is the narrow panel of an own screen share. */
export type CallSurfaceMode =
  | 'dock'
  | 'max'
  | 'fullscreen'
  | 'pip'
  | 'phone'
  | 'sharePanel';

export type CallControlsPlacement = 'bottom' | 'top' | 'left' | 'right';

/**
 * `right` stays a type (a menu side: menus of a left bar open to the right), but the bar itself
 * is never placed there: that edge belongs to the settings drawer. A stored `right` reads as
 * the bottom edge.
 */
export const CALL_CONTROLS_PLACEMENTS: readonly CallControlsPlacement[] = [
  'bottom',
  'top',
  'left',
];

export const CALL_CONTROLS_PLACEMENT_KEY = 'hypha.call.controlsPlacement';

/** No pointer or key for this long (fine pointer, not a phone): the chrome fades out. */
export const CALL_CHROME_AUTO_HIDE_MS = 3_000;

function isPlacement(value: unknown): value is CallControlsPlacement {
  return (
    typeof value === 'string' &&
    (CALL_CONTROLS_PLACEMENTS as readonly string[]).includes(value)
  );
}

/** Call it inside a `try`: with site data blocked, reading the property itself throws. */
function browserStorage(): Storage | null {
  return typeof window === 'undefined' ? null : window.localStorage;
}

export function readCallControlsPlacement(
  storage?: Pick<Storage, 'getItem'> | null,
): CallControlsPlacement {
  try {
    const source = storage === undefined ? browserStorage() : storage;
    const raw = source?.getItem(CALL_CONTROLS_PLACEMENT_KEY);
    return isPlacement(raw) ? raw : 'bottom';
  } catch {
    return 'bottom';
  }
}

export function persistCallControlsPlacement(
  placement: CallControlsPlacement,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const target = storage === undefined ? browserStorage() : storage;
    target?.setItem(CALL_CONTROLS_PLACEMENT_KEY, placement);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}

/** Edges the bar may use in a mode: bottom, top or left in the large views, top or bottom in the dock and the PiP, bottom on a phone. */
export function allowedCallControlsPlacements(
  mode: CallSurfaceMode,
): readonly CallControlsPlacement[] {
  if (mode === 'max' || mode === 'fullscreen') return CALL_CONTROLS_PLACEMENTS;
  if (mode === 'dock' || mode === 'pip') return ['bottom', 'top'];
  return ['bottom'];
}

/** The stored choice where the mode allows it; otherwise the bottom edge (the choice is kept). */
export function effectiveCallControlsPlacement(
  stored: CallControlsPlacement,
  mode: CallSurfaceMode,
): CallControlsPlacement {
  return allowedCallControlsPlacements(mode).includes(stored)
    ? stored
    : 'bottom';
}

/**
 * Button size in px, explicit because the spacing tokens are remapped here (`--spacing-8` is
 * 48 px): 44 for touch, 40 in the large views, 36 docked, 32 in the PiP.
 */
export function callControlsButtonPx(input: {
  mode: CallSurfaceMode;
  coarsePointer: boolean;
  inPip?: boolean;
}): number {
  if (input.mode === 'pip' || input.inPip) return 32;
  if (input.coarsePointer || input.mode === 'phone') return 44;
  if (input.mode === 'max' || input.mode === 'fullscreen') return 40;
  return 36;
}

/** Side the menus of the bar open towards: always into the call, away from the edge. */
export function callControlsPopoverSide(
  placement: CallControlsPlacement,
): CallControlsPlacement {
  switch (placement) {
    case 'top':
      return 'bottom';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    default:
      return 'top';
  }
}

/** The edge nearest to a point dropped in the surface, among the allowed ones. */
export function snapCallControlsPlacement(
  point: { x: number; y: number },
  box: { width: number; height: number },
  allowed: readonly CallControlsPlacement[],
): CallControlsPlacement {
  const distance: Record<CallControlsPlacement, number> = {
    top: point.y,
    bottom: box.height - point.y,
    left: point.x,
    right: box.width - point.x,
  };
  let best: CallControlsPlacement = allowed[0] ?? 'bottom';
  for (const edge of allowed) {
    if (distance[edge] < distance[best]) best = edge;
  }
  return best;
}

/** Bar buttons that may move into More when the bar does not fit. */
export type CallControlsOverflowId =
  | 'background'
  | 'record'
  | 'settings'
  | 'react';

/** Gap between buttons of a group, hairline and group gap, bar padding: px. */
export const CALL_CONTROLS_BAR_METRICS = {
  buttonGap: 4,
  groupGap: 6,
  hairline: 1,
  padding: 4,
  grip: 14,
} as const;

/**
 * Length of the bar along its axis, for groups of button counts. `tight`: no hairlines between
 * the groups, only the button gap (very narrow panels).
 */
export function callControlsBarLength(input: {
  groups: readonly number[];
  buttonPx: number;
  grip: boolean;
  tight?: boolean;
}): number {
  const m = CALL_CONTROLS_BAR_METRICS;
  const groups = input.groups.filter((count) => count > 0);
  const buttons = groups.reduce((sum, count) => sum + count, 0);
  const innerGaps = groups.reduce(
    (sum, count) => sum + Math.max(0, count - 1) * m.buttonGap,
    0,
  );
  const separators =
    Math.max(0, groups.length - 1) *
    (input.tight ? m.buttonGap : m.hairline + 2 * m.groupGap);
  const grip = input.grip ? m.grip + m.groupGap : 0;
  return (
    buttons * input.buttonPx + innerGaps + separators + grip + 2 * m.padding
  );
}

export type CallControlsOverflow = {
  overflow: Set<CallControlsOverflowId>;
  /** Groups without hairlines, to keep Leave and the essentials on a very narrow bar. */
  tight: boolean;
  /**
   * Even the tightest row (everything movable in More, no hairlines) is longer than the room
   * (a tiny PiP): the bar wraps onto a second row so Leave stays in view.
   */
  wrap: boolean;
};

/**
 * What goes into More so the bar fits `availablePx`: background, then record, then settings;
 * then the hairlines go; then reactions, last (More then offers the reaction picker and raise
 * hand). Leave and the call essentials never move: Leave is never cut off. A More button joins
 * the third group as soon as anything overflows. When even that row does not fit, `wrap`.
 */
export function resolveCallControlsOverflow(input: {
  availablePx: number;
  buttonPx: number;
  grip: boolean;
  /** Buttons per group: [mic camera background] [share quality react layout] [record settings more] [leave]. */
  groups: {
    media: number;
    share: number;
    tools: number;
    leave: number;
  };
  /** Which overflowable buttons exist (and are counted in their group above). */
  present: ReadonlySet<CallControlsOverflowId>;
  /** Moved to More whatever the room (the own-share toolbar keeps only the essentials). */
  forced?: ReadonlySet<CallControlsOverflowId>;
  /** A More button is shown even when nothing overflows (e.g. devices on a phone). */
  moreAlways?: boolean;
}): CallControlsOverflow {
  const overflow = new Set<CallControlsOverflowId>(
    [...(input.forced ?? [])].filter((id) => input.present.has(id)),
  );
  let tight = false;
  const length = () => {
    const movedMedia = overflow.has('background') ? 1 : 0;
    const movedShare = overflow.has('react') ? 1 : 0;
    const movedTools =
      (overflow.has('record') ? 1 : 0) + (overflow.has('settings') ? 1 : 0);
    const more = input.moreAlways || overflow.size > 0 ? 1 : 0;
    return callControlsBarLength({
      groups: [
        input.groups.media - movedMedia,
        input.groups.share - movedShare,
        input.groups.tools - movedTools + more,
        input.groups.leave,
      ],
      buttonPx: input.buttonPx,
      grip: input.grip,
      tight,
    });
  };
  const steps: ReadonlyArray<CallControlsOverflowId | 'tight'> = [
    'background',
    'record',
    'settings',
    'tight',
    'react',
  ];
  for (const step of steps) {
    if (length() <= input.availablePx) break;
    if (step === 'tight') tight = true;
    else if (input.present.has(step)) overflow.add(step);
  }
  return { overflow, tight, wrap: length() > input.availablePx };
}

/**
 * Hide rule of the floating chrome: on a fine pointer in the large views, the dock and the PiP
 * (the chrome floats over the faces there too); never on a phone or the own-share panel.
 */
export function canAutoHideCallChrome(input: {
  mode: CallSurfaceMode;
  coarsePointer: boolean;
  /** A menu of the bar or the header is open. */
  menuOpen: boolean;
  /** Keyboard focus is inside the chrome. */
  focusInside: boolean;
  /** The pointer rests on the chrome. */
  pointerInside: boolean;
  /** Something needs an answer (capture consent, a banner). */
  holdVisible: boolean;
}): boolean {
  if (input.mode === 'phone' || input.mode === 'sharePanel') return false;
  if (input.coarsePointer) return false;
  return (
    !input.menuOpen &&
    !input.focusInside &&
    !input.pointerInside &&
    !input.holdVisible
  );
}

export type CallRect = { x: number; y: number; w: number; h: number };

/** How far a tile's chrome moves away from the floating bar and header. */
export type CallTileChromeOffsets = {
  /** Label chip (bottom start) moves up. */
  bottom: number;
  /** Label chip moves towards the end instead, when that is the shorter way. */
  start: number;
  /** Badge row (top) moves down, under a header or a top bar. */
  top: number;
  /** Badge row moves in from the start / end edge, beside a side bar. */
  badgeStart: number;
  badgeEnd: number;
};

export const NO_CALL_TILE_CHROME_OFFSETS: CallTileChromeOffsets = {
  bottom: 0,
  start: 0,
  top: 0,
  badgeStart: 0,
  badgeEnd: 0,
};

/** Room the label chip and the badge row take inside a tile (px from the tile edge). */
const LABEL_BAND = { width: 220, height: 36 };
/**
 * Space a tile's badge stack keeps from the tile's top and end edge, on top of the chips' edge, so
 * it stands well inside the tile, clear of the ring and the corner.
 */
export const CALL_TILE_BADGE_EXTRA_INSET_PX = 10;
const BADGE_BAND_HEIGHT = 36 + CALL_TILE_BADGE_EXTRA_INSET_PX;
/** Width of the person's badge column at the end edge: Attention with a two-digit place. */
const BADGE_COLUMN_WIDTH = 56 + CALL_TILE_BADGE_EXTRA_INSET_PX;

function overlaps(a: CallRect, b: CallRect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/**
 * Offsets for one tile so its label and badges are not under the floating chrome. Labels move up
 * by the overlap (or sideways when a side bar covers them and that is shorter); badges move down.
 * Never more than half the tile, so they stay inside it. Whole pixels.
 *
 * `badgeColumnHeight`: how far down the end edge the person's badges reach. Chrome at that edge
 * below the badge row (the settings drawer) then moves them in too.
 *
 * The lifted label is checked again against every obstacle (a banner above the bar), lifting
 * further until it is clear. When no clear place exists within half the tile, the label stays
 * where it was (bottom 0): a label pushed halfway up under other chrome reads worse than one in
 * its usual corner.
 */
export function resolveCallTileChromeOffsets(
  tile: CallRect,
  obstacles: readonly CallRect[],
  badgeColumnHeight = 0,
): CallTileChromeOffsets {
  if (obstacles.length === 0 || tile.w <= 0 || tile.h <= 0) {
    return NO_CALL_TILE_CHROME_OFFSETS;
  }
  const label: CallRect = {
    x: tile.x,
    y: tile.y + tile.h - LABEL_BAND.height,
    w: Math.min(tile.w, LABEL_BAND.width),
    h: LABEL_BAND.height,
  };
  const badges: CallRect = {
    x: tile.x,
    y: tile.y,
    w: tile.w,
    h: BADGE_BAND_HEIGHT,
  };
  let lift = 0;
  let shift = 0;
  let drop = 0;
  let badgeStart = 0;
  let badgeEnd = 0;
  const solid = obstacles.filter((o) => o.w > 0 && o.h > 0);
  for (const o of solid) {
    if (overlaps(label, o)) {
      lift = Math.max(lift, tile.y + tile.h - o.y);
      shift = Math.max(shift, o.x + o.w - tile.x);
    }
  }
  /** The first overlap decides up or sideways (a side bar covers the whole label column). */
  const firstLift = lift;
  /** Re-check the lifted label against all obstacles until it rests clear (or cannot). */
  if (lift > 0) {
    for (let pass = 0; pass <= solid.length; pass += 1) {
      const placed = { ...label, y: label.y - lift };
      let next = lift;
      for (const o of solid) {
        if (overlaps(placed, o)) next = Math.max(next, tile.y + tile.h - o.y);
      }
      if (next === lift) break;
      lift = next;
    }
    const placed = { ...label, y: label.y - lift };
    const clear =
      lift <= Math.floor(tile.h / 2) && !solid.some((o) => overlaps(placed, o));
    if (!clear) lift = 0;
  }
  for (const o of solid) {
    if (overlaps(badges, o)) {
      if (o.y + o.h <= tile.y + tile.h / 2) {
        /** A header or a top bar: the badges go below it. */
        drop = Math.max(drop, o.y + o.h - tile.y);
      } else if (o.x <= tile.x + 8) {
        /** A side bar at the start edge: the badges move in beside it. */
        badgeStart = Math.max(badgeStart, o.x + o.w - tile.x);
      } else if (o.x + o.w >= tile.x + tile.w - 8) {
        badgeEnd = Math.max(badgeEnd, tile.x + tile.w - o.x);
      }
    }
  }
  const cap = (value: number, size: number) =>
    Math.max(0, Math.min(Math.round(value), Math.floor(size / 2)));
  if (badgeColumnHeight > BADGE_BAND_HEIGHT) {
    const top = tile.y + cap(drop, tile.h);
    const width = Math.min(tile.w, BADGE_COLUMN_WIDTH);
    const column: CallRect = {
      x: tile.x + tile.w - width,
      y: top,
      w: width,
      h: Math.min(badgeColumnHeight, tile.y + tile.h - top),
    };
    for (const o of solid) {
      const moveIn = tile.x + tile.w - o.x;
      /** Only chrome at the end edge, and only when there is room beside it. */
      if (
        !overlaps(badges, o) &&
        overlaps(column, o) &&
        o.x + o.w >= tile.x + tile.w - 8 &&
        moveIn <= tile.w / 2
      ) {
        badgeEnd = Math.max(badgeEnd, moveIn);
      }
    }
  }
  /**
   * Sideways only when it is the shorter way, the chip still fits, and the moved label is clear of
   * every obstacle (the settings drawer on the other side, for one), like the lifted label.
   */
  const shifted = { ...label, x: label.x + cap(shift, tile.w) };
  const sideways =
    shift > 0 &&
    shift < firstLift &&
    shift + LABEL_BAND.width / 2 <= tile.w &&
    !solid.some((o) => overlaps(shifted, o));
  return {
    bottom: sideways ? 0 : cap(lift, tile.h),
    start: sideways ? cap(shift, tile.w) : 0,
    top: cap(drop, tile.h),
    badgeStart: cap(badgeStart, tile.w),
    badgeEnd: cap(badgeEnd, tile.w),
  };
}

/**
 * Top of the page pill (`pillW` x `pillH`, centred over `box`) in canvas px: just under the top of
 * what it pages, pushed below every obstacle it meets until it rests clear. If the canvas clamp
 * puts it back under an obstacle, the bottom of the box is tried (moving up past obstacles); if
 * neither side is clear, the clamped top position is kept.
 */
export function resolveCallPagerTop(input: {
  box: { left: number; right: number; top: number; bottom: number };
  obstacles: readonly CallRect[];
  canvasHeight: number;
  pillW?: number;
  pillH?: number;
  /** Distance from the box edge. */
  inset?: number;
}): number {
  const { box, canvasHeight } = input;
  const pillW = input.pillW ?? 160;
  const pillH = input.pillH ?? 32;
  const inset = input.inset ?? 4;
  const solid = input.obstacles.filter((o) => o.w > 0 && o.h > 0);
  const x = (box.left + box.right) / 2 - pillW / 2;
  const at = (y: number): CallRect => ({ x, y, w: pillW, h: pillH });
  const blocked = (y: number) => solid.some((o) => overlaps(at(y), o));
  const maxTop = Math.max(0, canvasHeight - pillH);
  const clamp = (y: number) => Math.max(0, Math.min(Math.round(y), maxTop));

  /** From the top of the box, down past whatever covers it. */
  let y = box.top + inset;
  for (let pass = 0; pass <= solid.length; pass += 1) {
    let next = y;
    for (const o of solid) {
      if (overlaps(at(next), o)) next = Math.max(next, o.y + o.h + inset);
    }
    if (next === y) break;
    y = next;
  }
  const fromTop = clamp(y);
  if (!blocked(fromTop)) return fromTop;

  /** The other free side: the bottom of the box, up past whatever covers it. */
  let b = box.bottom - pillH - inset;
  for (let pass = 0; pass <= solid.length; pass += 1) {
    let next = b;
    for (const o of solid) {
      if (overlaps(at(next), o)) next = Math.min(next, o.y - pillH - inset);
    }
    if (next === b) break;
    b = next;
  }
  const fromBottom = clamp(b);
  if (!blocked(fromBottom)) return fromBottom;

  /**
   * Both searches ran past the chrome: any gap between obstacles that fits the pill, the one
   * nearest the top of the box. Free places always start just past an obstacle (or at an edge).
   */
  const wanted = box.top + inset;
  const nearestFree = (gap: number): number | null => {
    const candidates = [
      0,
      maxTop,
      ...solid.flatMap((o) => [o.y + o.h + gap, o.y - pillH - gap]),
    ].map(clamp);
    let best: number | null = null;
    for (const c of candidates) {
      if (blocked(c)) continue;
      if (best === null || Math.abs(c - wanted) < Math.abs(best - wanted)) {
        best = c;
      }
    }
    return best;
  };
  /** With the inset first; a gap that only fits the pill without it still beats an overlap. */
  return nearestFree(inset) ?? nearestFree(0) ?? fromTop;
}
