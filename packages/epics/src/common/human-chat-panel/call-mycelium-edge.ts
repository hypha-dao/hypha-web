/**
 * The soft edge of a mycelium tile (#2597 Step E): pure geometry and curves, no DOM, no clock.
 *
 * A tile has no drawn border. Its picture fades into the ink canvas over a soft rim (the
 * feather), and what lives around it moves on smooth curves:
 * - the ORBIT is a rounded rectangle (four sides joined by quarter circles, no corner anywhere)
 *   that the light motes travel, just outside the feathered rim;
 * - the motes come and go with the voice (`callMyceliumMotePresence`, `callMyceliumMoteFade`);
 * - WAVES of light leave the tile into the background, slow and faint when quiet, quick and
 *   stronger with the voice (`callMyceliumWave*`).
 *
 * The same inputs always give the same numbers.
 */

export type CallMyceliumEdgeRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? clamp(n, 0, 1) : 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/** The rim that fades into the ink is never narrower or wider than this, in pixels. */
export const CALL_MYCELIUM_FEATHER_MIN = 10;
export const CALL_MYCELIUM_FEATHER_MAX = 24;
const FEATHER_RATIO = 0.085;
/** The soft corner, as a multiple of the feather. */
const RADIUS_PER_FEATHER = 1.9;

/**
 * Where the glow and the waves start, as a share of the feather inwards from the tile's border:
 * about where the picture has half faded.
 */
export const CALL_MYCELIUM_GLOW_INSET = 0.4;

/** Smaller tiles stay plain: a fading rim would cost too much face. */
export const CALL_MYCELIUM_SOFT_EDGE_MIN_W = 96;
export const CALL_MYCELIUM_SOFT_EDGE_MIN_H = 54;

export function callMyceliumHasSoftEdge(
  rect: Pick<CallMyceliumEdgeRect, 'w' | 'h'>,
): boolean {
  return (
    rect.w >= CALL_MYCELIUM_SOFT_EDGE_MIN_W &&
    rect.h >= CALL_MYCELIUM_SOFT_EDGE_MIN_H
  );
}

export type CallMyceliumFeather = {
  /** Width of the rim that fades out, in pixels (the picture is untouched further in). */
  feather: number;
  /** Radius of the soft corner. */
  radius: number;
};

/** How wide the fading rim of a tile is: it grows with the tile, within the limits. */
export function callMyceliumFeather(
  rect: Pick<CallMyceliumEdgeRect, 'w' | 'h'>,
): CallMyceliumFeather {
  const short = Math.max(0, Math.min(rect.w, rect.h));
  const feather = Math.round(
    Math.min(
      clamp(
        short * FEATHER_RATIO,
        CALL_MYCELIUM_FEATHER_MIN,
        CALL_MYCELIUM_FEATHER_MAX,
      ),
      /** A tiny tile keeps most of its picture. */
      short / 6,
    ),
  );
  return {
    feather,
    radius: Math.round(Math.min(feather * RADIUS_PER_FEATHER, short / 2)),
  };
}

/**
 * How far the labels and badges of a mycelium tile move in from its border, so they sit on the
 * picture and not on the rim that fades out.
 */
export function callMyceliumChromeInset(
  rect: Pick<CallMyceliumEdgeRect, 'w' | 'h'> | null | undefined,
): number {
  if (!rect || !callMyceliumHasSoftEdge(rect)) return 0;
  return Math.round(callMyceliumFeather(rect).feather * 0.7);
}

/** Free space between a tile and the nearest other tile, in pixels (0 when they touch). */
export function callMyceliumNearestGap(
  rect: CallMyceliumEdgeRect,
  others: readonly CallMyceliumEdgeRect[],
): number {
  let nearest = Infinity;
  for (const other of others) {
    if (other === rect) continue;
    const dx = Math.max(
      other.x - (rect.x + rect.w),
      rect.x - (other.x + other.w),
      0,
    );
    const dy = Math.max(
      other.y - (rect.y + rect.h),
      rect.y - (other.y + other.h),
      0,
    );
    nearest = Math.min(nearest, Math.hypot(dx, dy));
  }
  return nearest;
}

/** A rounded rectangle: the smooth closed curve things travel around a tile. */
export type CallMyceliumOrbit = {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
};

/**
 * The orbit of a tile: its rectangle moved `inset` pixels inwards (negative: outwards), with the
 * corner radius following so the curve stays parallel to the tile's own soft corner.
 */
export function callMyceliumOrbit(
  rect: CallMyceliumEdgeRect,
  radius: number,
  inset = 0,
): CallMyceliumOrbit {
  const w = Math.max(0, rect.w - inset * 2);
  const h = Math.max(0, rect.h - inset * 2);
  return {
    x: rect.x + (rect.w - w) / 2,
    y: rect.y + (rect.h - h) / 2,
    w,
    h,
    r: clamp(radius - inset, 0, Math.min(w, h) / 2),
  };
}

/** Length of the orbit, in pixels. */
export function callMyceliumOrbitLength(orbit: CallMyceliumOrbit): number {
  return (
    2 * (orbit.w - 2 * orbit.r) +
    2 * (orbit.h - 2 * orbit.r) +
    2 * Math.PI * orbit.r
  );
}

export type CallMyceliumOrbitPoint = {
  x: number;
  y: number;
  /** Direction of travel (clockwise on screen), radians. */
  angle: number;
  /** Unit normal pointing away from the tile. */
  nx: number;
  ny: number;
};

/**
 * The point at `s` (0..1, wraps) of the way around the orbit, by length, clockwise from the start
 * of the top side. The direction turns only on the quarter circles and never jumps.
 */
export function callMyceliumOrbitPointAt(
  orbit: CallMyceliumOrbit,
  s: number,
): CallMyceliumOrbitPoint {
  const { x, y, w, h, r } = orbit;
  const total = callMyceliumOrbitLength(orbit);
  if (!(total > 0)) return { x, y, angle: 0, nx: 0, ny: -1 };
  const wrapped = (((Number.isFinite(s) ? s : 0) % 1) + 1) % 1;
  let left = wrapped * total;
  const arc = (Math.PI / 2) * r;
  /** Per side: where it starts, which way it runs, and its length. */
  const sides: Array<[number, number, number, number]> = [
    [x + r, y, 0, w - 2 * r],
    [x + w, y + r, Math.PI / 2, h - 2 * r],
    [x + w - r, y + h, Math.PI, w - 2 * r],
    [x, y + h - r, (Math.PI * 3) / 2, h - 2 * r],
  ];
  for (const [sx, sy, angle, length] of sides) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    if (left <= length) {
      return { x: sx + dx * left, y: sy + dy * left, angle, nx: dy, ny: -dx };
    }
    left -= length;
    if (left <= arc) {
      const turned = angle + (r > 0 ? left / r : 0);
      /** Centre of the quarter circle: `r` to the inside of the end of the side. */
      const cx = sx + dx * length - dy * r;
      const cy = sy + dy * length + dx * r;
      const nx = Math.sin(turned);
      const ny = -Math.cos(turned);
      return { x: cx + nx * r, y: cy + ny * r, angle: turned, nx, ny };
    }
    left -= arc;
  }
  return { x: x + r, y, angle: 0, nx: 0, ny: -1 };
}

/** The most motes one tile ever shows. */
export const CALL_MYCELIUM_MOTE_MAX = 5;
/** Voice level from which mote number `index` starts to appear. */
const MOTE_THRESHOLDS = [0, 0.1, 0.26, 0.44, 0.62] as const;
const MOTE_FADE_IN = 0.14;

/**
 * How present mote `index` is at this voice level, 0..1. The first one is always around (a slow,
 * faint wanderer when nobody speaks); each further one fades in as the voice gets louder.
 */
export function callMyceliumMotePresence(index: number, level: number): number {
  const threshold = MOTE_THRESHOLDS[index];
  if (threshold === undefined) return 0;
  if (threshold === 0) return 1;
  return smoothstep(threshold, threshold + MOTE_FADE_IN, clamp01(level));
}

/** How many motes are around at this voice level (present at all), 1..`max`. */
export function callMyceliumMoteCount(
  level: number,
  max: number = CALL_MYCELIUM_MOTE_MAX,
): number {
  let count = 0;
  for (let i = 0; i < Math.min(max, MOTE_THRESHOLDS.length); i += 1) {
    if (callMyceliumMotePresence(i, level) > 0) count += 1;
  }
  return count;
}

/** How many motes fit a tile: a small tile is not crowded. */
export function callMyceliumMoteCapacity(orbitLength: number): number {
  return clamp(Math.floor(orbitLength / 210), 2, CALL_MYCELIUM_MOTE_MAX);
}

/** Pixels a second along the orbit: a slow drift when quiet, lively with a loud voice. */
export function callMyceliumMoteSpeed(level: number): number {
  return 16 + 250 * Math.pow(clamp01(level), 1.25);
}

/**
 * How visible a mote is at time `t` (seconds of its own clock), 0..1: it glows for a while,
 * fades away completely, and comes back.
 */
export function callMyceliumMoteFade(
  t: number,
  seedA: number,
  seedB: number,
): number {
  const wave =
    0.5 +
    0.5 * Math.sin(t * 0.9 + seedA * Math.PI * 2) +
    0.35 * Math.sin(t * 2.3 + seedB * Math.PI * 2);
  return smoothstep(0.15, 0.6, wave);
}

/** Waves a second: one calm breath every few seconds when quiet, quick with the voice. */
export function callMyceliumWaveRate(level: number): number {
  return 0.17 + 1.5 * Math.pow(clamp01(level), 1.1);
}

/** How bright a wave born at this level is at its brightest, 0..1. */
export function callMyceliumWaveStrength(level: number): number {
  return 0.16 + 0.6 * clamp01(level);
}

/** Seconds a wave born at this level lives: a quiet breath is long, a spoken one short. */
export function callMyceliumWaveLife(level: number): number {
  return 3.4 - 1.9 * clamp01(level);
}

/**
 * How far a wave travels out of a tile, in pixels: further with a stronger voice, and never as
 * far as the nearest neighbour (`gap`), whose picture it must not reach.
 */
export function callMyceliumWaveReach(
  rect: Pick<CallMyceliumEdgeRect, 'w' | 'h'>,
  strength: number,
  gap = Infinity,
): number {
  const base = clamp(Math.min(rect.w, rect.h) * 0.26, 18, 60);
  return Math.max(
    0,
    Math.min(base * (0.65 + 0.6 * clamp01(strength)), gap - 2),
  );
}

/** Blur of a wave's outer glow, as a share of the feather, where the gap allows it. */
export const CALL_MYCELIUM_WAVE_BLUR = 2.2;

/**
 * Blur of a tile's wave glow, in pixels: `CALL_MYCELIUM_WAVE_BLUR` x feather, but at most half of
 * the free space to the nearest neighbour (a blurred shadow paints past its box).
 */
export function callMyceliumWaveBlur(feather: number, gap = Infinity): number {
  const full = Math.max(0, feather) * CALL_MYCELIUM_WAVE_BLUR;
  if (!Number.isFinite(gap)) return full;
  return Math.max(0, Math.min(full, (gap - 2) * 0.5));
}

/**
 * How far past the tile's border a wave paints, in pixels: its box (`out` from where the picture
 * fades, `glowInset` inside the border) grown by the transform, plus its blur, which the same
 * scale enlarges. `inner` is the smaller side of the wave's unscaled box.
 */
export function callMyceliumWavePaintedExtent(
  out: number,
  glowInset: number,
  blur: number,
  inner: number,
): number {
  const side = Math.max(1, inner);
  return out - glowInset + (blur * (side + 2 * out)) / side;
}

/**
 * The largest `out` whose painted extent stays 2 px short of the nearest neighbour (`gap`): the
 * inverse of `callMyceliumWavePaintedExtent` at `gap - 2`. Infinity without a neighbour.
 */
export function callMyceliumWaveOutMax(
  gap: number,
  glowInset: number,
  blur: number,
  inner: number,
): number {
  if (!Number.isFinite(gap)) return Infinity;
  const side = Math.max(1, inner);
  return Math.max(0, (gap - 2 + glowInset - blur) / (1 + (2 * blur) / side));
}

/**
 * A wave at `progress` (0..1 of its life): how far out it is (`grow`, 0..1, fast at first and
 * easing to a stop) and how visible (`alpha`, 0..1: it swells in, then thins out to nothing).
 */
export function callMyceliumWaveShape(progress: number): {
  grow: number;
  alpha: number;
} {
  const p = clamp01(progress);
  const grow = 1 - Math.pow(1 - p, 1.8);
  const alpha = smoothstep(0, 0.16, p) * Math.pow(1 - p, 2.2);
  return { grow, alpha };
}
