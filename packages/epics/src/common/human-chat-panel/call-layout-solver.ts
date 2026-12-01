/**
 * Call stage layout solver (#2597). Pure: the same input always gives the same rectangles.
 *
 * Every tile of the stage is mounted once and positioned absolutely from the rectangle this
 * returns, so a layout, page or speaker change only moves boxes; it never remounts media.
 *
 * Invariants (see `__tests__/call-layout-solver.test.ts`):
 * - whole pixels; every rectangle inside the box (the size minus the insets);
 * - visible rectangles never overlap;
 * - grid rows are full except the last, which is centred: no empty cells;
 * - grid tiles keep an aspect between 4:3 and 16:9 (down to 3:4 in a portrait box);
 * - a speaker change never moves a grid tile; paging reaches every item.
 */
import { solveMyceliumLayout } from './call-layout-mycelium';

export type CallCameraLayoutId =
  | 'auto'
  | 'grid'
  | 'speaker'
  | 'sidebar'
  | 'focus'
  | 'mycelium';

export type CallShareLayoutId =
  | 'auto'
  | 'shareSide'
  | 'shareStrip'
  | 'shareSpeaker'
  | 'focus';

export type CallLayoutId = CallCameraLayoutId | CallShareLayoutId;

export const CALL_CAMERA_LAYOUT_IDS: readonly CallCameraLayoutId[] = [
  'auto',
  'mycelium',
  'grid',
  'speaker',
  'sidebar',
  'focus',
];

export const CALL_SHARE_LAYOUT_IDS: readonly CallShareLayoutId[] = [
  'auto',
  'shareSide',
  'shareStrip',
  'shareSpeaker',
  'focus',
];

export type CallLayoutItem = {
  id: string;
  kind: 'camera' | 'share';
  isLocal: boolean;
};

export type CallLayoutRole = 'main' | 'strip' | 'grid' | 'hidden';

export type CallLayoutRect = {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  role: CallLayoutRole;
};

export type CallLayoutInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

/** Which stored pane ratio a split uses (the storage keys predate #2597). */
export type CallLayoutSplitKind = 'sideBySide' | 'filmstrip' | 'speakerOnTop';

export type CallLayoutInput = {
  width: number;
  height: number;
  gap: number;
  insets: CallLayoutInsets;
  /** Stage order. It is never changed by the solver for the grid. */
  items: readonly CallLayoutItem[];
  layout: CallLayoutId;
  /** Active speaker item id. */
  activeId: string | null;
  /** Item the member chose to focus (focus layout); falls back to the share, then the speaker. */
  focusId?: string | null;
  page: number;
  /** Dock, PiP, sidebar and phone: smaller minimum tiles, the two-person "self small" layout. */
  compact: boolean;
  /** Share layouts: fraction of the box given to the first pane (share, or the speaker band). */
  splitRatio?: number;
};

export type CallLayoutSplit = {
  kind: CallLayoutSplitKind;
  /** `vertical`: a vertical divider (panes side by side). `horizontal`: panes stacked. */
  orientation: 'vertical' | 'horizontal';
};

export type CallLayoutResult = {
  rects: Record<string, CallLayoutRect>;
  /** Clamped page. */
  page: number;
  pageCount: number;
  /** Items not visible in this result (other pages, or hidden by a focus layout). */
  overflowCount: number;
  /** The layout that was really applied (`auto` and invalid ids resolved). */
  resolved: Exclude<CallLayoutId, 'auto'> | 'full' | 'duo' | 'duoCompact';
  split: CallLayoutSplit | null;
};

type Box = { x: number; y: number; w: number; h: number };

const ASPECT_MAX = 16 / 9;
const ASPECT_MIN_LANDSCAPE = 4 / 3;
const ASPECT_MIN_PORTRAIT = 3 / 4;
const STRIP_ASPECT = 16 / 9;

export const DEFAULT_CALL_LAYOUT_SPLIT: Record<CallLayoutSplitKind, number> = {
  sideBySide: 0.68,
  filmstrip: 0.72,
  speakerOnTop: 0.28,
};
const SPLIT_MIN = 0.12;
const SPLIT_MAX = 0.9;

/** Portrait auto layout pages the grid by this many tiles. */
export const CALL_PORTRAIT_GRID_PAGE_SIZE = 9;
const GRID_PAGE_CAP_COMPACT = 9;
const GRID_PAGE_CAP_LARGE = 25;

function int(n: number): number {
  return Number.isFinite(n) ? Math.floor(n) : 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function isPortrait(box: Box): boolean {
  return box.h > box.w;
}

function minTile(compact: boolean): { w: number; h: number } {
  return compact ? { w: 80, h: 45 } : { w: 144, h: 81 };
}

type GridChoice = { cols: number; rows: number; tw: number; th: number };

/** Best uniform tile for `k` tiles in `box`; `cols` fixes the column count. */
function bestGrid(
  k: number,
  box: Box,
  gap: number,
  cols?: number,
): GridChoice | null {
  if (k <= 0 || box.w < 1 || box.h < 1) return null;
  const minA = isPortrait(box) ? ASPECT_MIN_PORTRAIT : ASPECT_MIN_LANDSCAPE;
  let best: (GridChoice & { area: number; empty: number }) | null = null;
  const candidates = cols ? [Math.min(cols, k)] : range(1, k);
  for (const c of candidates) {
    const r = Math.ceil(k / c);
    const cellW = (box.w - (c - 1) * gap) / c;
    const cellH = (box.h - (r - 1) * gap) / r;
    if (cellW < 1 || cellH < 1) continue;
    const a = clamp(cellW / cellH, minA, ASPECT_MAX);
    const tw = Math.min(cellW, cellH * a);
    const th = tw / a;
    const area = tw * th;
    const empty = r * c - k;
    if (
      !best ||
      area > best.area * 1.0001 ||
      (area >= best.area * 0.9999 && empty < best.empty)
    ) {
      best = { cols: c, rows: r, tw, th, area, empty };
    }
  }
  if (!best) return null;
  const tw = int(best.tw);
  const th = int(best.th);
  if (tw < 1 || th < 1) return null;
  return { cols: best.cols, rows: best.rows, tw, th };
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i <= to; i += 1) out.push(i);
  return out;
}

/** Packs `ids` as a centred grid, full rows first, the last row centred. */
function packGrid(
  ids: readonly string[],
  box: Box,
  gap: number,
  out: Record<string, CallLayoutRect>,
  cols?: number,
): boolean {
  const choice = bestGrid(ids.length, box, gap, cols);
  if (!choice) return false;
  const { cols: c, rows: r, tw, th } = choice;
  const blockH = r * th + (r - 1) * gap;
  const y0 = box.y + int((box.h - blockH) / 2);
  ids.forEach((id, i) => {
    const row = Math.floor(i / c);
    const col = i % c;
    const count = row < r - 1 ? c : ids.length - (r - 1) * c;
    const rowW = count * tw + (count - 1) * gap;
    const x0 = box.x + int((box.w - rowW) / 2);
    out[id] = {
      x: x0 + col * (tw + gap),
      y: y0 + row * (th + gap),
      w: tw,
      h: th,
      visible: true,
      role: 'grid',
    };
  });
  return true;
}

/** How many tiles fit a page of `box` while each stays at least the minimum tile. */
function gridCapacity(
  box: Box,
  gap: number,
  compact: boolean,
  cap: number,
): number {
  const min = minTile(compact);
  for (let k = cap; k > 1; k -= 1) {
    const choice = bestGrid(k, box, gap);
    if (choice && choice.tw >= min.w && choice.th >= min.h) return k;
  }
  return 1;
}

type Paged = { visibleIds: string[]; page: number; pageCount: number };

function pageOf(ids: readonly string[], pageSize: number, page: number): Paged {
  const size = Math.max(1, pageSize);
  const pageCount = Math.max(1, Math.ceil(ids.length / size));
  const p = clamp(int(page), 0, pageCount - 1);
  return {
    visibleIds: ids.slice(p * size, p * size + size),
    page: p,
    pageCount,
  };
}

/** One row (`row`) or column (`col`) of 16:9 tiles, centred, paged by what fits. */
function packStrip(
  ids: readonly string[],
  box: Box,
  gap: number,
  direction: 'row' | 'col',
  page: number,
  out: Record<string, CallLayoutRect>,
  role: CallLayoutRole = 'strip',
  aspect: number = STRIP_ASPECT,
): Paged {
  if (ids.length === 0 || box.w < 1 || box.h < 1) {
    return { visibleIds: [], page: 0, pageCount: 1 };
  }
  let tw: number;
  let th: number;
  if (direction === 'row') {
    th = box.h;
    tw = Math.min(box.w, int(th * aspect));
    if (tw < th * aspect) th = Math.max(1, int(tw / aspect));
  } else {
    tw = box.w;
    th = Math.min(box.h, int(tw / aspect));
    if (th < tw / aspect) tw = Math.max(1, int(th * aspect));
  }
  tw = Math.max(1, tw);
  th = Math.max(1, th);
  const span = direction === 'row' ? box.w : box.h;
  const step = (direction === 'row' ? tw : th) + gap;
  const capacity = Math.max(1, Math.floor((span + gap) / step));
  const paged = pageOf(ids, capacity, page);
  const count = paged.visibleIds.length;
  const used = count * (step - gap) + (count - 1) * gap;
  paged.visibleIds.forEach((id, i) => {
    if (direction === 'row') {
      out[id] = {
        x: box.x + int((box.w - used) / 2) + i * step,
        y: box.y + int((box.h - th) / 2),
        w: tw,
        h: th,
        visible: true,
        role,
      };
    } else {
      out[id] = {
        x: box.x + int((box.w - tw) / 2),
        y: box.y + int((box.h - used) / 2) + i * step,
        w: tw,
        h: th,
        visible: true,
        role,
      };
    }
  });
  return paged;
}

function mainRect(box: Box): CallLayoutRect {
  return { ...box, visible: true, role: 'main' };
}

/** Splits `box` at `size` along an axis; returns [first, second] (second may be empty). */
function cut(
  box: Box,
  axis: 'x' | 'y',
  firstSize: number,
  gap: number,
): [Box, Box] {
  if (axis === 'x') {
    const a = clamp(int(firstSize), 0, box.w);
    const bW = Math.max(0, box.w - a - gap);
    return [
      { x: box.x, y: box.y, w: a, h: box.h },
      { x: box.x + a + gap, y: box.y, w: bW, h: box.h },
    ];
  }
  const a = clamp(int(firstSize), 0, box.h);
  const bH = Math.max(0, box.h - a - gap);
  return [
    { x: box.x, y: box.y, w: box.w, h: a },
    { x: box.x, y: box.y + a + gap, w: box.w, h: bH },
  ];
}

function stripThickness(box: Box, compact: boolean, axis: 'x' | 'y'): number {
  const span = axis === 'y' ? box.h : box.w;
  const min = axis === 'y' ? (compact ? 48 : 90) : compact ? 96 : 160;
  const max = axis === 'y' ? (compact ? 120 : 200) : compact ? 200 : 320;
  return Math.min(int(span * 0.4), clamp(int(span * 0.2), min, max));
}

type Ctx = {
  input: CallLayoutInput;
  box: Box;
  gap: number;
  rects: Record<string, CallLayoutRect>;
};

function resolveActive(
  items: readonly CallLayoutItem[],
  activeId: string | null,
): CallLayoutItem | undefined {
  return (
    items.find((item) => item.id === activeId) ??
    items.find((item) => !item.isLocal) ??
    items[0]
  );
}

/** Strip tiles per page aimed for in a compact portrait box (a phone, a tall PiP). */
const COMPACT_PORTRAIT_STRIP_TILES = 3;
const COMPACT_PORTRAIT_STRIP_ASPECT = 4 / 3;

/**
 * A bottom strip in a compact portrait box: 16:9 tiles as tall as the usual strip fit one per
 * row (a 390 px phone showed one person per page). There the strip is cut for three 4:3 tiles
 * across, never thicker than the usual strip.
 */
function compactPortraitStrip(
  box: Box,
  gap: number,
  count: number,
  usual: number,
): { thickness: number; aspect: number } {
  const k = Math.max(1, Math.min(count, COMPACT_PORTRAIT_STRIP_TILES));
  const tw = (box.w - (k - 1) * gap) / k;
  const th = int(tw / COMPACT_PORTRAIT_STRIP_ASPECT);
  return {
    thickness: Math.max(1, Math.min(usual, th)),
    aspect: COMPACT_PORTRAIT_STRIP_ASPECT,
  };
}

/** Main + paged strip (bottom, or right for the sidebar in a landscape box). */
function speakerWith(
  ctx: Ctx,
  main: CallLayoutItem,
  others: readonly CallLayoutItem[],
  side: 'bottom' | 'right',
  thicknessOverride?: number,
): Paged {
  const { box, gap, rects, input } = ctx;
  if (others.length === 0) {
    rects[main.id] = mainRect(box);
    return { visibleIds: [], page: 0, pageCount: 1 };
  }
  const axis = side === 'bottom' ? 'y' : 'x';
  let thickness = thicknessOverride ?? stripThickness(box, input.compact, axis);
  let aspect = STRIP_ASPECT;
  if (
    thicknessOverride === undefined &&
    input.compact &&
    side === 'bottom' &&
    isPortrait(box)
  ) {
    ({ thickness, aspect } = compactPortraitStrip(
      box,
      gap,
      others.length,
      thickness,
    ));
  }
  const span = axis === 'y' ? box.h : box.w;
  const [mainBox, stripBox] = cut(box, axis, span - thickness - gap, gap);
  rects[main.id] = mainRect(mainBox);
  return packStrip(
    others.map((item) => item.id),
    stripBox,
    gap,
    side === 'bottom' ? 'row' : 'col',
    input.page,
    rects,
    'strip',
    aspect,
  );
}

function gridPaged(ctx: Ctx, ids: readonly string[], pageSize?: number): Paged {
  const { box, gap, rects, input } = ctx;
  const size =
    pageSize ??
    gridCapacity(
      box,
      gap,
      input.compact,
      input.compact ? GRID_PAGE_CAP_COMPACT : GRID_PAGE_CAP_LARGE,
    );
  const paged = pageOf(ids, size, input.page);
  packGrid(paged.visibleIds, box, gap, rects);
  return paged;
}

const SINGLE_PAGE: Paged = { visibleIds: [], page: 0, pageCount: 1 };

type Solved = { paged: Paged; resolved: CallLayoutResult['resolved'] };

function solveCameras(ctx: Ctx, layout: CallCameraLayoutId): Solved {
  const { input, box, gap, rects } = ctx;
  const items = input.items;
  const ids = items.map((item) => item.id);
  const n = items.length;
  if (n === 0) return { paged: SINGLE_PAGE, resolved: 'grid' };

  switch (layout) {
    case 'grid':
      return { paged: gridPaged(ctx, ids), resolved: 'grid' };
    case 'mycelium':
      return { paged: gridPaged(ctx, ids), resolved: 'mycelium' };
    case 'focus': {
      const target =
        items.find((item) => item.id === input.focusId) ??
        resolveActive(items, input.activeId)!;
      rects[target.id] = mainRect(box);
      return { paged: SINGLE_PAGE, resolved: 'focus' };
    }
    case 'speaker':
    case 'sidebar': {
      const main = resolveActive(items, input.activeId)!;
      const others = items.filter((item) => item !== main);
      const side =
        layout === 'sidebar' && !isPortrait(box) ? 'right' : 'bottom';
      return { paged: speakerWith(ctx, main, others, side), resolved: layout };
    }
    case 'auto':
    default: {
      if (n === 1) {
        rects[items[0]!.id] = mainRect(box);
        return { paged: SINGLE_PAGE, resolved: 'full' };
      }
      if (n === 2) {
        if (input.compact) {
          const other = items.find((item) => !item.isLocal) ?? items[0]!;
          const self = items.find((item) => item !== other)!;
          const portrait = isPortrait(box);
          const thickness = portrait
            ? Math.min(int(box.h * 0.4), clamp(int(box.h * 0.22), 48, 200))
            : Math.min(int(box.w * 0.4), clamp(int(box.w * 0.28), 80, 240));
          return {
            paged: speakerWith(
              ctx,
              other,
              [self],
              portrait ? 'bottom' : 'right',
              thickness,
            ),
            resolved: 'duoCompact',
          };
        }
        packGrid(ids, box, gap, rects, isPortrait(box) ? 1 : 2);
        return { paged: SINGLE_PAGE, resolved: 'duo' };
      }
      if (n <= 9) {
        packGrid(ids, box, gap, rects);
        return { paged: SINGLE_PAGE, resolved: 'grid' };
      }
      if (isPortrait(box)) {
        return {
          paged: gridPaged(ctx, ids, CALL_PORTRAIT_GRID_PAGE_SIZE),
          resolved: 'grid',
        };
      }
      const main = resolveActive(items, input.activeId)!;
      return {
        paged: speakerWith(
          ctx,
          main,
          items.filter((item) => item !== main),
          'bottom',
        ),
        resolved: 'speaker',
      };
    }
  }
}

function splitRatio(input: CallLayoutInput, kind: CallLayoutSplitKind): number {
  const raw = input.splitRatio;
  if (raw == null || !Number.isFinite(raw)) {
    return DEFAULT_CALL_LAYOUT_SPLIT[kind];
  }
  return clamp(raw, SPLIT_MIN, SPLIT_MAX);
}

function solveShare(
  ctx: Ctx,
  layout: CallShareLayoutId,
): Solved & { split: CallLayoutSplit | null } {
  const { input, box, gap, rects } = ctx;
  const items = input.items;
  const share =
    items.find((item) => item.kind === 'share' && item.id === input.focusId) ??
    items.find((item) => item.kind === 'share')!;
  const others = items.filter((item) => item !== share);

  if (layout === 'focus') {
    const target = items.find((item) => item.id === input.focusId) ?? share;
    rects[target.id] = mainRect(box);
    return { paged: SINGLE_PAGE, resolved: 'focus', split: null };
  }
  if (others.length === 0) {
    rects[share.id] = mainRect(box);
    return { paged: SINGLE_PAGE, resolved: 'full', split: null };
  }

  const resolvedLayout = layout === 'auto' ? 'shareSide' : layout;
  const portrait = isPortrait(box);
  /**
   * A pane that cannot draw a tile (0 px, or no tile fits) must not leave a visible split and a
   * splitter: the share takes the whole box and the people are hidden (as `shareSide` does).
   */
  const unsplit = (
    resolved: CallLayoutResult['resolved'],
  ): Solved & { split: null } => {
    for (const item of others) delete rects[item.id];
    rects[share.id] = mainRect(box);
    return { paged: SINGLE_PAGE, resolved, split: null };
  };
  const drawable = (pane: Box) => pane.w >= 1 && pane.h >= 1;

  if (resolvedLayout === 'shareSpeaker') {
    const ratio = splitRatio(input, 'speakerOnTop');
    const [band, rest] = cut(box, 'y', (box.h - gap) * ratio, gap);
    if (!drawable(band) || !drawable(rest)) return unsplit('shareSpeaker');
    rects[share.id] = mainRect(rest);
    const speaker = resolveActive(
      others.filter((item) => item.kind === 'camera').length > 0
        ? others.filter((item) => item.kind === 'camera')
        : others,
      input.activeId,
    )!;
    const placed = packStrip([speaker.id], band, gap, 'row', 0, rects);
    if (placed.visibleIds.length === 0) return unsplit('shareSpeaker');
    return {
      paged: SINGLE_PAGE,
      resolved: 'shareSpeaker',
      split: { kind: 'speakerOnTop', orientation: 'horizontal' },
    };
  }

  if (resolvedLayout === 'shareStrip' && input.compact && portrait) {
    /**
     * Compact portrait (a phone, a tall PiP): the share on top at about its own 16:9 height, the
     * people under it in a paged grid. A strip of 16:9 tiles there held one person per page.
     */
    const shareH = Math.min(
      int(box.h * 0.6),
      Math.max(int(box.w * (9 / 16)), int(box.h * 0.4)),
    );
    const [shareBox, pane] = cut(box, 'y', shareH, gap);
    if (!drawable(shareBox) || !drawable(pane)) return unsplit('shareStrip');
    rects[share.id] = mainRect(shareBox);
    const ids = others.map((item) => item.id);
    const capacity = gridCapacity(pane, gap, true, GRID_PAGE_CAP_COMPACT);
    const paged = pageOf(ids, capacity, input.page);
    if (!packGrid(paged.visibleIds, pane, gap, rects)) {
      return unsplit('shareStrip');
    }
    /** A split (the panes are drawn); the compact windows show no splitter. */
    return {
      paged,
      resolved: 'shareStrip',
      split: { kind: 'filmstrip', orientation: 'horizontal' },
    };
  }

  if (resolvedLayout === 'shareStrip') {
    const ratio = splitRatio(input, 'filmstrip');
    const [top, strip] = cut(box, 'y', (box.h - gap) * ratio, gap);
    if (!drawable(top) || !drawable(strip)) return unsplit('shareStrip');
    rects[share.id] = mainRect(top);
    const paged = packStrip(
      others.map((item) => item.id),
      strip,
      gap,
      'row',
      input.page,
      rects,
    );
    if (paged.visibleIds.length === 0) return unsplit('shareStrip');
    return {
      paged,
      resolved: 'shareStrip',
      split: { kind: 'filmstrip', orientation: 'horizontal' },
    };
  }

  /** shareSide: side by side in a landscape box, stacked in a portrait one. */
  const ratio = splitRatio(input, 'sideBySide');
  const axis = portrait ? 'y' : 'x';
  const span = axis === 'x' ? box.w : box.h;
  const [shareBox, pane] = cut(box, axis, (span - gap) * ratio, gap);
  if (!drawable(shareBox) || !drawable(pane)) return unsplit('shareSide');
  rects[share.id] = mainRect(shareBox);
  const ids = others.map((item) => item.id);
  const capacity = gridCapacity(
    pane,
    gap,
    true,
    input.compact ? GRID_PAGE_CAP_COMPACT : GRID_PAGE_CAP_LARGE,
  );
  const paged = pageOf(ids, capacity, input.page);
  if (!packGrid(paged.visibleIds, pane, gap, rects)) {
    /** A pane too small for any tile: the share takes the box. */
    return unsplit('shareSide');
  }
  return {
    paged,
    resolved: 'shareSide',
    split: {
      kind: 'sideBySide',
      orientation: axis === 'x' ? 'vertical' : 'horizontal',
    },
  };
}

function isCameraLayout(id: CallLayoutId): id is CallCameraLayoutId {
  return (CALL_CAMERA_LAYOUT_IDS as readonly string[]).includes(id);
}

function isShareLayout(id: CallLayoutId): id is CallShareLayoutId {
  return (CALL_SHARE_LAYOUT_IDS as readonly string[]).includes(id);
}

/**
 * Automatic, in the large views (maximized, full screen), with cameras only: two or more people
 * are shown as the mycelium network. One person alone keeps the full tile; the compact windows
 * (dock, PiP, phone) and a call with a share keep their own automatic layouts.
 */
export function autoIsMycelium(
  input: Pick<CallLayoutInput, 'compact' | 'items'>,
): boolean {
  return (
    !input.compact &&
    input.items.length >= 2 &&
    input.items.every((item) => item.kind === 'camera')
  );
}

/** Grid only (the mycelium stub and other callers reuse it). */
export function solveCallGridLayout(input: CallLayoutInput): CallLayoutResult {
  return solveCallLayout({ ...input, layout: 'grid' });
}

export function solveCallLayout(input: CallLayoutInput): CallLayoutResult {
  const left = Math.max(0, int(input.insets.left));
  const top = Math.max(0, int(input.insets.top));
  const box: Box = {
    x: left,
    y: top,
    w: Math.max(
      0,
      int(input.width) - left - Math.max(0, int(input.insets.right)),
    ),
    h: Math.max(
      0,
      int(input.height) - top - Math.max(0, int(input.insets.bottom)),
    ),
  };
  const gap = Math.max(0, int(input.gap));
  const rects: Record<string, CallLayoutRect> = {};
  const ctx: Ctx = { input, box, gap, rects };

  const hasShare = input.items.some((item) => item.kind === 'share');
  let solved: Solved & { split?: CallLayoutSplit | null } = {
    paged: SINGLE_PAGE,
    resolved: 'grid',
  };
  if (box.w >= 1 && box.h >= 1 && input.items.length > 0) {
    if (hasShare) {
      const layout = isShareLayout(input.layout) ? input.layout : 'auto';
      solved = solveShare(ctx, layout);
    } else if (input.layout === 'mycelium') {
      return finish(
        input,
        box,
        solveMyceliumLayout(input, solveCallGridLayout),
      );
    } else {
      const layout = isCameraLayout(input.layout) ? input.layout : 'auto';
      if (layout === 'auto' && autoIsMycelium(input)) {
        /**
         * Only when the network really fits: a box too small for it keeps the automatic layout
         * by count (below), never a grid that calls itself a network.
         */
        let fits = true;
        const network = solveMyceliumLayout(input, (fallback) => {
          fits = false;
          return solveCallGridLayout(fallback);
        });
        if (fits) return finish(input, box, network);
      }
      solved = solveCameras(ctx, layout);
    }
  }

  return finish(input, box, {
    rects,
    page: solved.paged.page,
    pageCount: solved.paged.pageCount,
    overflowCount: 0,
    resolved: solved.resolved,
    split: solved.split ?? null,
  });
}

/** Every item gets a rectangle: the ones not placed are hidden, small, at the box origin. */
function finish(
  input: CallLayoutInput,
  box: Box,
  result: CallLayoutResult,
): CallLayoutResult {
  const rects: Record<string, CallLayoutRect> = {};
  let overflowCount = 0;
  const hiddenW = Math.min(box.w, 160);
  const hiddenH = Math.min(box.h, 90);
  for (const item of input.items) {
    const placed = result.rects[item.id];
    if (placed && placed.visible) {
      rects[item.id] = placed;
      continue;
    }
    overflowCount += 1;
    rects[item.id] = {
      x: box.x,
      y: box.y,
      w: hiddenW,
      h: hiddenH,
      visible: false,
      role: 'hidden',
    };
  }
  return { ...result, rects, overflowCount };
}
