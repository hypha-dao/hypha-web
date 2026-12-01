/**
 * Mycelium layout (#2597 Step E): the people of the call as the nodes of a living network.
 *
 * Two pure parts, both deterministic (no randomness, no clock):
 *
 * - `solveMyceliumLayout`: tiles sit on a staggered lattice (rows of `a`, `a - 1`, `a`, ... or
 *   brick rows shifted by half a cell), one tile per cell, with a channel left around every tile
 *   and a small fixed drift inside its cell, so the stage reads as a grown network, not a table.
 *   A tile never leaves its own cell, which is what keeps tiles apart and inside the box.
 *   The active speaker is NOT an input of the placement: a speaker change never moves a tile.
 * - `buildMyceliumNetwork`: the threads drawn behind the tiles by `CallMyceliumLayer`: links
 *   between neighbouring tiles (kinked at a junction in the channel), roots running off the
 *   canvas and short sprouts, in the language of `MemberHomeMark` (straight segments, square nodes).
 *
 * Compact windows (dock, PiP, phone) and boxes too small for channels use the grid, passed in by
 * the solver (only types are imported from it: no runtime import cycle).
 */
import type {
  CallLayoutInput,
  CallLayoutRect,
  CallLayoutResult,
} from './call-layout-solver';

/** 3-4-5-4-3: the largest network shown on one page. */
export const CALL_MYCELIUM_PAGE_CAP = 19;
const MIN_TILE_W = 160;
const MIN_TILE_H = 90;
/** Below this the channels would cost more face than they give network: the grid is used. */
const MIN_BOX_W = 480;
const MIN_BOX_H = 300;
const ASPECT_MAX = 16 / 9;
const ASPECT_MIN_LANDSCAPE = 4 / 3;
const ASPECT_MIN_PORTRAIT = 3 / 4;
const CHANNEL_RATIO = 0.18;
const CHANNEL_MIN = 16;
const CHANNEL_MAX = 96;
/** Share of the free room of a cell a tile may drift through. */
const DRIFT = 0.75;

type Box = { x: number; y: number; w: number; h: number };

function int(n: number): number {
  return Number.isFinite(n) ? Math.floor(n) : 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Integer hash to [0, 1): the same numbers always give the same value. */
function unit(a: number, b: number): number {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function textHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

type LatticeMode = 'wide' | 'narrow' | 'brick';

type Lattice = {
  mode: LatticeMode;
  /** Tiles per row, top to bottom. */
  rows: number[];
  cols: number;
  cellW: number;
  cellH: number;
  tileW: number;
  tileH: number;
  score: number;
};

/** Row counts of `k` tiles for a pattern; the last row takes what is left. */
function latticeRows(k: number, cols: number, mode: LatticeMode): number[] {
  const rows: number[] = [];
  let left = k;
  for (let i = 0; left > 0; i += 1) {
    const even = i % 2 === 0;
    const want =
      mode === 'brick' ? cols : (mode === 'wide') === even ? cols : cols - 1;
    const count = Math.min(left, want);
    rows.push(count);
    left -= count;
  }
  return rows;
}

function channelFor(cellW: number, cellH: number, gap: number): number {
  return Math.max(
    gap + 2,
    clamp(
      Math.round(Math.min(cellW, cellH) * CHANNEL_RATIO),
      CHANNEL_MIN,
      CHANNEL_MAX,
    ),
  );
}

function bestLattice(k: number, box: Box, gap: number): Lattice | null {
  if (k <= 0) return null;
  const minAspect = box.h > box.w ? ASPECT_MIN_PORTRAIT : ASPECT_MIN_LANDSCAPE;
  let best: Lattice | null = null;
  for (let cols = 1; cols <= k; cols += 1) {
    for (const mode of ['wide', 'narrow', 'brick'] as const) {
      if (mode !== 'brick' && cols < 2) continue;
      const rows = latticeRows(k, cols, mode);
      /** One row has nothing to stagger against: only the plain row is kept. */
      if (rows.length === 1 && mode !== 'brick') continue;
      const shifted = mode === 'brick' && rows.length > 1;
      const cellW = box.w / (shifted ? cols + 0.5 : cols);
      const cellH = box.h / rows.length;
      const channel = channelFor(cellW, cellH, gap);
      const availW = cellW - channel;
      const availH = cellH - channel;
      if (availW < 1 || availH < 1) continue;
      const aspect = clamp(availW / availH, minAspect, ASPECT_MAX);
      const tileW = int(Math.min(availW, availH * aspect));
      const tileH = int(tileW / aspect);
      if (tileW < 1 || tileH < 1) continue;
      const last = rows[rows.length - 1]!;
      const expected = latticeRows(cols * rows.length, cols, mode)[
        rows.length - 1
      ]!;
      const ragged = last !== expected;
      /** A pattern that keeps the minimum face always wins over one that does not. */
      const roomy = tileW >= MIN_TILE_W && tileH >= MIN_TILE_H;
      const score =
        tileW *
        tileH *
        (ragged ? 0.9 : 1) *
        (mode === 'brick' ? 1 : 1.04) *
        (roomy ? 1 : 0.001);
      if (!best || score > best.score) {
        best = { mode, rows, cols, cellW, cellH, tileW, tileH, score };
      }
    }
  }
  return best;
}

function pageSize(box: Box, gap: number): number {
  for (let k = CALL_MYCELIUM_PAGE_CAP; k > 1; k -= 1) {
    const lattice = bestLattice(k, box, gap);
    if (lattice && lattice.tileW >= MIN_TILE_W && lattice.tileH >= MIN_TILE_H) {
      return k;
    }
  }
  return 1;
}

/** A whole pixel inside [lo, hi], moved from the middle by the fixed drift of this tile. */
function driftWithin(lo: number, hi: number, u: number): number {
  const from = Math.ceil(lo);
  const to = Math.max(from, Math.floor(hi));
  const at = from + (to - from) * (0.5 + 0.5 * DRIFT * (2 * u - 1));
  return clamp(Math.round(at), from, to);
}

function place(
  ids: readonly string[],
  lattice: Lattice,
  box: Box,
  gap: number,
  out: Record<string, CallLayoutRect>,
): void {
  const { rows, cols, mode, cellW, cellH, tileW, tileH } = lattice;
  const pad = gap / 2;
  const still = ids.length === 1;
  let index = 0;
  rows.forEach((count, row) => {
    const onPattern = mode === 'brick' && rows.length > 1 && count === cols;
    const rowLeft = onPattern
      ? (row % 2) * (cellW / 2)
      : (box.w - count * cellW) / 2;
    for (let col = 0; col < count; col += 1) {
      const id = ids[index]!;
      const cellX = box.x + rowLeft + col * cellW;
      const cellY = box.y + row * cellH;
      out[id] = {
        x: driftWithin(
          cellX + pad,
          cellX + cellW - pad - tileW,
          still ? 0.5 : unit(index, 1),
        ),
        y: driftWithin(
          cellY + pad,
          cellY + cellH - pad - tileH,
          still ? 0.5 : unit(index, 2),
        ),
        w: tileW,
        h: tileH,
        visible: true,
        /**
         * Every node is a `main`: `grid` promises full rows and one shared row line (the pager
         * and the strip clearance read it that way), which a network does not give.
         */
        role: 'main',
      };
      index += 1;
    }
  });
}

export function solveMyceliumLayout(
  input: CallLayoutInput,
  grid: (input: CallLayoutInput) => CallLayoutResult,
): CallLayoutResult {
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
  const fallback = (): CallLayoutResult => ({
    ...grid(input),
    resolved: 'mycelium',
  });
  if (
    input.compact ||
    box.w < MIN_BOX_W ||
    box.h < MIN_BOX_H ||
    input.items.length === 0 ||
    input.items.some((item) => item.kind === 'share')
  ) {
    return fallback();
  }

  const ids = input.items.map((item) => item.id);
  const size = pageSize(box, gap);
  const pageCount = Math.max(1, Math.ceil(ids.length / size));
  const page = clamp(int(input.page), 0, pageCount - 1);
  const visibleIds = ids.slice(page * size, page * size + size);
  const lattice = bestLattice(visibleIds.length, box, gap);
  if (!lattice) return fallback();

  const rects: Record<string, CallLayoutRect> = {};
  place(visibleIds, lattice, box, gap, rects);
  return {
    rects,
    page,
    pageCount,
    overflowCount: ids.length - visibleIds.length,
    resolved: 'mycelium',
    split: null,
  };
}

/* -------------------------------------------------------------------------- */
/* The network drawn behind the tiles                                          */
/* -------------------------------------------------------------------------- */

export type MyceliumPoint = readonly [number, number];

export type MyceliumTileRect = {
  x: number;
  y: number;
  w: number;
  h: number;
  visible?: boolean;
  /** Solver role, when the rectangles come from it: the lattice makes every tile a `main`. */
  role?: string;
};

export type MyceliumThread = {
  key: string;
  kind: 'link' | 'root';
  /** Tile the thread starts at. */
  from: string;
  /** Tile it reaches; `null` for a root, which runs off the canvas. */
  to: string | null;
  /** Whole thread: tile centre, junction, tile centre (or the canvas edge). */
  path: readonly [MyceliumPoint, MyceliumPoint, MyceliumPoint];
  /** The part not covered by a tile, in the same direction: what a pulse travels. */
  span: readonly [MyceliumPoint, MyceliumPoint, MyceliumPoint];
  /** A short side branch from the junction, when there is free room for it. */
  sprout: MyceliumPoint | null;
};

export type MyceliumNetwork = { threads: MyceliumThread[] };

/** Shorter visible stretches are specks, not threads (the 4 px gaps of the compact grid). */
const MIN_VISIBLE = 10;
const CLEARANCE = 3;

type Tile = { id: string; x: number; y: number; w: number; h: number };

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function point(x: number, y: number): MyceliumPoint {
  return [round1(x), round1(y)];
}

function inside(p: MyceliumPoint, r: Tile, grow: number): boolean {
  return (
    p[0] > r.x - grow &&
    p[0] < r.x + r.w + grow &&
    p[1] > r.y - grow &&
    p[1] < r.y + r.h + grow
  );
}

/** Liang-Barsky: does the segment pass through the rectangle grown by `grow`? */
function crosses(
  p: MyceliumPoint,
  q: MyceliumPoint,
  r: Tile,
  grow: number,
): boolean {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  let t0 = 0;
  let t1 = 1;
  const edges: Array<[number, number]> = [
    [-dx, p[0] - (r.x - grow)],
    [dx, r.x + r.w + grow - p[0]],
    [-dy, p[1] - (r.y - grow)],
    [dy, r.y + r.h + grow - p[1]],
  ];
  for (const [a, b] of edges) {
    if (a === 0) {
      if (b <= 0) return false;
      continue;
    }
    const t = b / a;
    if (a < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return t0 < t1;
}

/** Where the ray from the centre of `r` along (dx, dy) leaves it. */
function exitOf(r: Tile, dx: number, dy: number): [number, number] {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const tx = dx === 0 ? Infinity : r.w / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : r.h / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return [cx + dx * t, cy + dy * t];
}

function sproutFrom(
  junction: MyceliumPoint,
  dirX: number,
  dirY: number,
  seed: number,
  tiles: readonly Tile[],
  width: number,
  height: number,
): MyceliumPoint | null {
  if (unit(seed, 5) > 0.62) return null;
  const side = unit(seed, 6) < 0.5 ? -1 : 1;
  const lean = (unit(seed, 7) - 0.5) * 0.9;
  /** Perpendicular to the thread, leaning along it. */
  const sx = -dirY * side + dirX * lean;
  const sy = dirX * side + dirY * lean;
  const norm = Math.hypot(sx, sy) || 1;
  const length = 12 + unit(seed, 8) * 18;
  const end = point(
    junction[0] + (sx / norm) * length,
    junction[1] + (sy / norm) * length,
  );
  if (end[0] < 4 || end[1] < 4 || end[0] > width - 4 || end[1] > height - 4) {
    return null;
  }
  for (const tile of tiles) {
    if (inside(end, tile, 4) || crosses(junction, end, tile, CLEARANCE)) {
      return null;
    }
  }
  return end;
}

/**
 * Threads for the visible tiles. Pure; the order of the result and every coordinate depend only
 * on the rectangles and the canvas size, never on who speaks.
 */
export function buildMyceliumNetwork(
  rects: Record<string, MyceliumTileRect>,
  width: number,
  height: number,
): MyceliumNetwork {
  const threads: MyceliumThread[] = [];
  if (!(width > 0) || !(height > 0)) return { threads };
  const tiles: Tile[] = Object.keys(rects)
    .sort()
    .map((id) => ({ id, ...rects[id]! }))
    .filter((r) => r.visible !== false && r.w > 0 && r.h > 0)
    .map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  if (tiles.length === 0) return { threads };

  const centre = (r: Tile): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];

  /** Links: Gabriel neighbours (no other tile centre inside the circle on the pair). */
  for (let i = 0; i < tiles.length; i += 1) {
    for (let j = i + 1; j < tiles.length; j += 1) {
      const a = tiles[i]!;
      const b = tiles[j]!;
      const [ax, ay] = centre(a);
      const [bx, by] = centre(b);
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) continue;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const others = tiles.filter((t) => t !== a && t !== b);
      const crowded = others.some((t) => {
        const [cx, cy] = centre(t);
        return Math.hypot(cx - mx, cy - my) < dist / 2 - 0.5;
      });
      if (crowded) continue;
      const ux = dx / dist;
      const uy = dy / dist;
      const [pax, pay] = exitOf(a, ux, uy);
      const [pbx, pby] = exitOf(b, -ux, -uy);
      const visible = (pbx - pax) * ux + (pby - pay) * uy;
      if (visible < MIN_VISIBLE) continue;
      const pa = point(pax, pay);
      const pb = point(pbx, pby);
      if (others.some((t) => crosses(pa, pb, t, CLEARANCE))) continue;

      const key = `${a.id}|${b.id}`;
      const seed = textHash(key);
      const along = 0.5 + (unit(seed, 1) - 0.5) * 0.3;
      const bend = (unit(seed, 2) - 0.5) * 2 * Math.min(visible * 0.3, 14);
      let junction = point(
        pax + (pbx - pax) * along - uy * bend,
        pay + (pby - pay) * along + ux * bend,
      );
      if (
        tiles.some((t) => inside(junction, t, CLEARANCE)) ||
        junction[0] < 2 ||
        junction[1] < 2 ||
        junction[0] > width - 2 ||
        junction[1] > height - 2
      ) {
        junction = point((pax + pbx) / 2, (pay + pby) / 2);
      }
      threads.push({
        key,
        kind: 'link',
        from: a.id,
        to: b.id,
        path: [point(ax, ay), junction, point(bx, by)],
        span: [pa, junction, pb],
        sprout: sproutFrom(junction, ux, uy, seed, tiles, width, height),
      });
    }
  }

  /** Roots: from a tile outwards, off the canvas, where no other tile is in the way. */
  const midX = width / 2;
  const midY = height / 2;
  for (const tile of tiles) {
    const [cx, cy] = centre(tile);
    const seed = textHash(tile.id);
    const fromMid = Math.hypot(cx - midX, cy - midY);
    const central = fromMid < Math.min(width, height) * 0.06;
    const base = central
      ? unit(seed, 1) * Math.PI * 2
      : Math.atan2(cy - midY, cx - midX);
    const angles = central
      ? [0, 1, 2, 3].map(
          (k) => base + (k * Math.PI) / 2 + (unit(seed, 10 + k) - 0.5) * 0.7,
        )
      : [base + 0.3 + unit(seed, 2) * 0.55, base - 0.3 - unit(seed, 3) * 0.55];
    angles.forEach((angle, k) => {
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const [px, py] = exitOf(tile, ux, uy);
      /** Where the ray leaves the canvas, a little beyond it (the svg clips). */
      const tx = ux === 0 ? Infinity : ((ux > 0 ? width : 0) - px) / ux;
      const ty = uy === 0 ? Infinity : ((uy > 0 ? height : 0) - py) / uy;
      const reach = Math.min(tx, ty);
      if (!Number.isFinite(reach) || reach < MIN_VISIBLE + 4) return;
      const pe = point(px, py);
      const end = point(px + ux * (reach + 4), py + uy * (reach + 4));
      const along = 0.42 + unit(seed, 20 + k) * 0.22;
      const side = unit(seed, 30 + k) < 0.5 ? -1 : 1;
      const bend = side * Math.min(reach * 0.22, 18);
      let kink = point(
        px + ux * reach * along - uy * bend,
        py + uy * reach * along + ux * bend,
      );
      const blocked = (candidate: MyceliumPoint) =>
        candidate[0] < 2 ||
        candidate[1] < 2 ||
        candidate[0] > width - 2 ||
        candidate[1] > height - 2 ||
        inside(candidate, tile, CLEARANCE) ||
        tiles.some(
          (t) =>
            t !== tile &&
            (crosses(pe, candidate, t, CLEARANCE) ||
              crosses(candidate, end, t, CLEARANCE)),
        ) ||
        crosses(candidate, end, tile, 0);
      if (blocked(kink)) {
        kink = point(px + ux * reach * along, py + uy * reach * along);
        if (blocked(kink)) return;
      }
      threads.push({
        key: `${tile.id}>${k}`,
        kind: 'root',
        from: tile.id,
        to: null,
        path: [point(cx, cy), kink, end],
        span: [pe, kink, end],
        sprout: sproutFrom(kink, ux, uy, seed + k + 1, tiles, width, height),
      });
    });
  }

  return { threads };
}

/** The same deterministic numbers for the living edges (`call-mycelium-edge.ts`). */
export { unit as myceliumUnit, textHash as myceliumTextHash };
