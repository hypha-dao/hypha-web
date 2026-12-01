import { describe, expect, it } from 'vitest';
import {
  CALL_MYCELIUM_EDGE_MAX_WOBBLE,
  buildCallMyceliumEdgePoints,
  callMyceliumEdgePath,
  callMyceliumEdgeWobble,
  callMyceliumPointAt,
  callMyceliumSparkFade,
  callMyceliumVeilPath,
  type CallMyceliumEdgeRect,
} from '../call-mycelium-edge';

/** #2597 Step E: the organic outline of a mycelium tile (pure geometry). */

const RECTS: CallMyceliumEdgeRect[] = [
  { x: 8, y: 8, w: 160, h: 90 },
  { x: 120, y: 64, w: 372, h: 209 },
  { x: 0, y: 0, w: 96, h: 54 },
  { x: 300, y: 20, w: 240, h: 320 },
  { x: 16, y: 16, w: 1248, h: 702 },
];
const SEEDS = [0, 1, 77, 2166136261, 4294967295];
const PHASES = [0, 0.4, 3.1, 17.25, 400.5];
const ENERGIES = [0, 0.3, 1];

function pairs(points: readonly number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < points.length; i += 2) {
    out.push([points[i]!, points[i + 1]!]);
  }
  return out;
}

describe('buildCallMyceliumEdgePoints', () => {
  it('is deterministic: the same inputs always give the same polygon', () => {
    for (const rect of RECTS) {
      const a = buildCallMyceliumEdgePoints(rect, 77, 3.1, 0.6);
      const b = buildCallMyceliumEdgePoints({ ...rect }, 77, 3.1, 0.6);
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThanOrEqual(16);
    }
  });

  it('every vertex is on the border or inside it, never deeper than the wobble', () => {
    for (const rect of RECTS) {
      for (const seed of SEEDS) {
        for (const phase of PHASES) {
          for (const energy of ENERGIES) {
            const wobble = callMyceliumEdgeWobble(rect, energy);
            expect(wobble).toBeGreaterThan(0);
            expect(wobble).toBeLessThanOrEqual(CALL_MYCELIUM_EDGE_MAX_WOBBLE);
            const points = pairs(
              buildCallMyceliumEdgePoints(rect, seed, phase, energy),
            );
            for (const [px, py] of points) {
              /** Inside the tile (the picture is never pushed outwards)... */
              expect(px).toBeGreaterThanOrEqual(rect.x);
              expect(px).toBeLessThanOrEqual(rect.x + rect.w);
              expect(py).toBeGreaterThanOrEqual(rect.y);
              expect(py).toBeLessThanOrEqual(rect.y + rect.h);
              /** ...and within the wobble of the nearest side (0.05: coordinates have 0.1 px). */
              const depth = Math.min(
                px - rect.x,
                rect.x + rect.w - px,
                py - rect.y,
                rect.y + rect.h - py,
              );
              expect(depth).toBeLessThanOrEqual(wobble + 0.05);
            }
          }
        }
      }
    }
  });

  it('covers only a thin strip of the picture: the inner area stays free', () => {
    for (const rect of RECTS) {
      for (const phase of PHASES) {
        const points = pairs(buildCallMyceliumEdgePoints(rect, 77, phase, 1));
        /** Shoelace area of the polygon against the area of the tile. */
        let twice = 0;
        points.forEach(([ax, ay], i) => {
          const [bx, by] = points[(i + 1) % points.length]!;
          twice += ax * by - bx * ay;
        });
        const area = Math.abs(twice) / 2;
        const inner =
          (rect.w - 2 * CALL_MYCELIUM_EDGE_MAX_WOBBLE) *
          (rect.h - 2 * CALL_MYCELIUM_EDGE_MAX_WOBBLE);
        expect(area).toBeGreaterThanOrEqual(inner);
        expect(area).toBeLessThanOrEqual(rect.w * rect.h);
      }
    }
  });

  it('goes clockwise from the top-left corner with one vertex near each corner', () => {
    const rect = RECTS[1]!;
    const points = pairs(buildCallMyceliumEdgePoints(rect, 5, 1.2, 0));
    const near = (cx: number, cy: number) =>
      points.filter(
        ([px, py]) =>
          Math.abs(px - cx) <= CALL_MYCELIUM_EDGE_MAX_WOBBLE &&
          Math.abs(py - cy) <= CALL_MYCELIUM_EDGE_MAX_WOBBLE,
      ).length;
    expect(near(rect.x, rect.y)).toBe(1);
    expect(near(rect.x + rect.w, rect.y)).toBe(1);
    expect(near(rect.x + rect.w, rect.y + rect.h)).toBe(1);
    expect(near(rect.x, rect.y + rect.h)).toBe(1);
    let twice = 0;
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]!;
      twice += ax * by - bx * ay;
    });
    /** Positive in screen coordinates (y down) is clockwise. */
    expect(twice).toBeGreaterThan(0);
  });

  it('is not a plain rectangle, changes with the phase and keeps its vertex count', () => {
    const rect = RECTS[1]!;
    const a = buildCallMyceliumEdgePoints(rect, 5, 0, 0);
    const b = buildCallMyceliumEdgePoints(rect, 5, 1.5, 0);
    expect(a).not.toEqual(b);
    expect(a).toHaveLength(b.length);
    const depths = pairs(a).map(([px, py]) =>
      Math.min(
        px - rect.x,
        rect.x + rect.w - px,
        py - rect.y,
        rect.y + rect.h - py,
      ),
    );
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(1);
    /** Another tile (seed) has another outline. */
    expect(buildCallMyceliumEdgePoints(rect, 6, 0, 0)).not.toEqual(a);
  });

  it('a small step of the phase moves every vertex only a little (no jumps)', () => {
    const rect = RECTS[1]!;
    for (const phase of PHASES) {
      const a = buildCallMyceliumEdgePoints(rect, 77, phase, 0.5);
      const b = buildCallMyceliumEdgePoints(rect, 77, phase + 0.045, 0.5);
      a.forEach((value, i) =>
        expect(Math.abs(value - b[i]!)).toBeLessThan(0.75),
      );
    }
  });

  it('a louder voice cuts a little deeper, within the limit', () => {
    const rect = RECTS[1]!;
    expect(callMyceliumEdgeWobble(rect, 1)).toBeGreaterThan(
      callMyceliumEdgeWobble(rect, 0),
    );
    expect(callMyceliumEdgeWobble(RECTS[4]!, 1)).toBe(
      CALL_MYCELIUM_EDGE_MAX_WOBBLE,
    );
    expect(callMyceliumEdgeWobble(rect, Number.NaN)).toBe(
      callMyceliumEdgeWobble(rect, 0),
    );
  });

  it('gives nothing for an empty rectangle', () => {
    expect(
      buildCallMyceliumEdgePoints({ x: 0, y: 0, w: 0, h: 90 }, 1, 0),
    ).toEqual([]);
    expect(callMyceliumEdgePath([])).toBe('');
    expect(callMyceliumVeilPath({ x: 0, y: 0, w: 0, h: 0 }, [])).toBe('');
  });
});

describe('paths', () => {
  it('the edge is one closed path of straight segments', () => {
    const points = buildCallMyceliumEdgePoints(RECTS[0]!, 3, 0.5, 0);
    const d = callMyceliumEdgePath(points);
    expect(d).toMatch(/^M-?[\d.]+ -?[\d.]+(L-?[\d.]+ -?[\d.]+)+Z$/);
    expect(d.match(/L/g)).toHaveLength(points.length / 2 - 1);
  });

  it('the veil is the tile rectangle (plus the bleed) with the edge as a hole', () => {
    const rect = RECTS[0]!;
    const points = buildCallMyceliumEdgePoints(rect, 3, 0.5, 0);
    const d = callMyceliumVeilPath(rect, points);
    expect(d).toBe(`M7 7L169 7L169 99L7 99Z${callMyceliumEdgePath(points)}`);
    expect(callMyceliumVeilPath(rect, points, 0)).toContain(
      'M8 8L168 8L168 98L8 98Z',
    );
  });
});

describe('callMyceliumPointAt', () => {
  const square = [0, 0, 100, 0, 100, 100, 0, 100];

  it('walks the perimeter by length and wraps around', () => {
    expect(callMyceliumPointAt(square, 0)).toEqual([0, 0]);
    expect(callMyceliumPointAt(square, 0.125)).toEqual([50, 0]);
    expect(callMyceliumPointAt(square, 0.5)).toEqual([100, 100]);
    expect(callMyceliumPointAt(square, 0.875)).toEqual([0, 50]);
    expect(callMyceliumPointAt(square, 1.125)).toEqual([50, 0]);
    expect(callMyceliumPointAt(square, -0.125)).toEqual([0, 50]);
    expect(callMyceliumPointAt(square, Number.NaN)).toEqual([0, 0]);
  });

  it('always lands on the edge of a real outline', () => {
    const rect = RECTS[1]!;
    const points = buildCallMyceliumEdgePoints(rect, 9, 2, 1);
    for (let s = 0; s < 1; s += 0.013) {
      const [px, py] = callMyceliumPointAt(points, s);
      expect(px).toBeGreaterThanOrEqual(rect.x);
      expect(px).toBeLessThanOrEqual(rect.x + rect.w);
      expect(py).toBeGreaterThanOrEqual(rect.y);
      expect(py).toBeLessThanOrEqual(rect.y + rect.h);
      const depth = Math.min(
        px - rect.x,
        rect.x + rect.w - px,
        py - rect.y,
        rect.y + rect.h - py,
      );
      expect(depth).toBeLessThanOrEqual(CALL_MYCELIUM_EDGE_MAX_WOBBLE + 0.05);
    }
  });
});

describe('callMyceliumSparkFade', () => {
  it('stays in 0..1, and a spark is sometimes gone and sometimes fully there', () => {
    let gone = 0;
    let full = 0;
    for (let t = 0; t < 120; t += 0.05) {
      const fade = callMyceliumSparkFade(t, 0.3, 0.8);
      expect(fade).toBeGreaterThanOrEqual(0);
      expect(fade).toBeLessThanOrEqual(1);
      if (fade === 0) gone += 1;
      if (fade === 1) full += 1;
    }
    expect(gone).toBeGreaterThan(50);
    expect(full).toBeGreaterThan(50);
  });

  it('fades smoothly: no flash between two frames', () => {
    for (let t = 0; t < 60; t += 0.016) {
      expect(
        Math.abs(
          callMyceliumSparkFade(t + 0.016, 0.3, 0.8) -
            callMyceliumSparkFade(t, 0.3, 0.8),
        ),
      ).toBeLessThan(0.12);
    }
  });
});
