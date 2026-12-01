/**
 * The living edge of a mycelium tile (#2597 Step E): pure geometry, no DOM, no clock.
 *
 * The edge is a closed polygon of straight segments (the language of `MemberHomeMark`) that
 * follows the tile's border from the INSIDE: every vertex sits on the border or up to a few
 * pixels inwards, never outside the tile. Drawn over the tile, the strip between the border and
 * the polygon is painted ink, so the picture takes an organic, hand-cut outline without a
 * `clip-path`, a `transform` or a `filter` anywhere near the `<video>`.
 *
 * `phase` moves the vertices in and out (each on its own two slow sines); `energy` (the voice
 * level, 0..1) makes the cut a little deeper. The same inputs always give the same polygon.
 */
import { myceliumUnit } from './call-layout-mycelium';

export type CallMyceliumEdgeRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** The edge never reaches further into the tile than this, whatever the size or the voice. */
export const CALL_MYCELIUM_EDGE_MAX_WOBBLE = 7;
const WOBBLE_MIN = 2.5;
const WOBBLE_REST_MAX = 5;
const WOBBLE_RATIO = 0.03;
/** How much deeper a loud voice cuts. */
const ENERGY_GAIN = 0.4;
/** Distance between two vertices along a side. */
const VERTEX_SPACING = 54;
const MIN_PER_SIDE = 2;
const MAX_PER_SIDE = 12;
/** Share of the spacing a vertex is moved along its side (fixed per vertex). */
const ALONG_JITTER = 0.2;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Deepest cut for this tile and voice level, in pixels. */
export function callMyceliumEdgeWobble(
  rect: CallMyceliumEdgeRect,
  energy = 0,
): number {
  const rest = clamp(
    Math.min(rect.w, rect.h) * WOBBLE_RATIO,
    WOBBLE_MIN,
    WOBBLE_REST_MAX,
  );
  const e = clamp(Number.isFinite(energy) ? energy : 0, 0, 1);
  return Math.min(
    CALL_MYCELIUM_EDGE_MAX_WOBBLE,
    rest * (1 + ENERGY_GAIN * e),
    /** A tiny tile keeps most of its picture. */
    Math.max(0, Math.min(rect.w, rect.h) / 8),
  );
}

/** 0..1, two sines with a fixed rhythm and offset per vertex. */
function depthUnit(seed: number, index: number, phase: number): number {
  const f1 = 0.7 + myceliumUnit(seed + index, 11) * 0.6;
  const f2 = 1.6 + myceliumUnit(seed + index, 12) * 1.0;
  const p1 = myceliumUnit(seed + index, 13) * Math.PI * 2;
  const p2 = myceliumUnit(seed + index, 14) * Math.PI * 2;
  const wave =
    0.62 * Math.sin(phase * f1 + p1) + 0.38 * Math.sin(phase * f2 + p2);
  return clamp(0.5 + 0.5 * wave, 0, 1);
}

/**
 * Vertices of the edge, clockwise from the top-left corner, flat: `[x0, y0, x1, y1, ...]`.
 * The number of vertices depends only on the size of the tile.
 */
export function buildCallMyceliumEdgePoints(
  rect: CallMyceliumEdgeRect,
  seed: number,
  phase: number,
  energy = 0,
): number[] {
  const { x, y, w, h } = rect;
  if (!(w > 0) || !(h > 0)) return [];
  const amp = callMyceliumEdgeWobble(rect, energy);
  const out: number[] = [];
  let index = 0;
  /** Side by side: start corner, direction along the side, inward normal. */
  const sides: Array<[number, number, number, number, number, number, number]> =
    [
      [x, y, 1, 0, 0, 1, w],
      [x + w, y, 0, 1, -1, 0, h],
      [x + w, y + h, -1, 0, 0, -1, w],
      [x, y + h, 0, -1, 1, 0, h],
    ];
  for (const [sx, sy, dx, dy, nx, ny, length] of sides) {
    const count = clamp(
      Math.round(length / VERTEX_SPACING),
      MIN_PER_SIDE,
      MAX_PER_SIDE,
    );
    const step = length / count;
    for (let i = 0; i < count; i += 1) {
      if (i === 0) {
        /** A corner moves inwards on both axes: the corner is cut, never pushed out. */
        const a = depthUnit(seed, index, phase) * amp;
        const b = depthUnit(seed, index + 977, phase) * amp;
        out.push(
          round1(sx + (nx + dx) * (nx !== 0 ? a : b)),
          round1(sy + (ny + dy) * (ny !== 0 ? a : b)),
        );
      } else {
        const along =
          (i + (myceliumUnit(seed + index, 15) - 0.5) * 2 * ALONG_JITTER) *
          step;
        const depth = depthUnit(seed, index, phase) * amp;
        out.push(
          round1(sx + dx * along + nx * depth),
          round1(sy + dy * along + ny * depth),
        );
      }
      index += 1;
    }
  }
  return out;
}

/** `M x y L x y ... Z` for the edge. */
export function callMyceliumEdgePath(points: readonly number[]): string {
  if (points.length < 6) return '';
  let d = `M${points[0]} ${points[1]}`;
  for (let i = 2; i < points.length; i += 2) {
    d += `L${points[i]} ${points[i + 1]}`;
  }
  return `${d}Z`;
}

/**
 * The ink strip between the tile's border and the edge: the tile rectangle with the edge as a
 * hole (`fill-rule: evenodd`). `bleed` grows the rectangle outwards over the ink canvas, which
 * hides the seam between the tile and the drawing.
 */
export function callMyceliumVeilPath(
  rect: CallMyceliumEdgeRect,
  points: readonly number[],
  bleed = 1,
): string {
  const edge = callMyceliumEdgePath(points);
  if (!edge) return '';
  const x0 = round1(rect.x - bleed);
  const y0 = round1(rect.y - bleed);
  const x1 = round1(rect.x + rect.w + bleed);
  const y1 = round1(rect.y + rect.h + bleed);
  return `M${x0} ${y0}L${x1} ${y0}L${x1} ${y1}L${x0} ${y1}Z${edge}`;
}

/** The point at `s` (0..1, wraps) of the way around the edge. */
export function callMyceliumPointAt(
  points: readonly number[],
  s: number,
): [number, number] {
  const n = points.length / 2;
  if (n < 2) return [points[0] ?? 0, points[1] ?? 0];
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    total += Math.hypot(
      points[j * 2]! - points[i * 2]!,
      points[j * 2 + 1]! - points[i * 2 + 1]!,
    );
  }
  if (!(total > 0)) return [points[0]!, points[1]!];
  const wrapped = (((Number.isFinite(s) ? s : 0) % 1) + 1) % 1;
  let left = wrapped * total;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const ax = points[i * 2]!;
    const ay = points[i * 2 + 1]!;
    const bx = points[j * 2]!;
    const by = points[j * 2 + 1]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (left <= length && length > 0) {
      const t = left / length;
      return [ax + (bx - ax) * t, ay + (by - ay) * t];
    }
    left -= length;
  }
  return [points[0]!, points[1]!];
}

/**
 * How visible a spark is at time `t` (seconds of its own clock), 0..1: it glows for a while,
 * fades away completely, and comes back.
 */
export function callMyceliumSparkFade(
  t: number,
  seedA: number,
  seedB: number,
): number {
  const wave =
    0.5 +
    0.5 * Math.sin(t * 0.9 + seedA * Math.PI * 2) +
    0.35 * Math.sin(t * 2.3 + seedB * Math.PI * 2);
  const u = clamp((wave - 0.15) / 0.45, 0, 1);
  return u * u * (3 - 2 * u);
}
