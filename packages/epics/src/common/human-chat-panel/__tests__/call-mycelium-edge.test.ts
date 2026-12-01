import { describe, expect, it } from 'vitest';
import {
  CALL_MYCELIUM_FEATHER_MAX,
  CALL_MYCELIUM_FEATHER_MIN,
  CALL_MYCELIUM_MOTE_MAX,
  callMyceliumChromeInset,
  callMyceliumFeather,
  callMyceliumHasSoftEdge,
  callMyceliumMoteCapacity,
  callMyceliumMoteCount,
  callMyceliumMoteFade,
  callMyceliumMotePresence,
  callMyceliumMoteSpeed,
  callMyceliumNearestGap,
  callMyceliumOrbit,
  callMyceliumOrbitLength,
  callMyceliumOrbitPointAt,
  callMyceliumWaveLife,
  callMyceliumWaveRate,
  callMyceliumWaveReach,
  callMyceliumWaveShape,
  callMyceliumWaveStrength,
  type CallMyceliumOrbit,
} from '../call-mycelium-edge';

/** #2597 Step E: the soft edge of a mycelium tile, as pure geometry and curves. */

const SIZES = [
  { w: 96, h: 54 },
  { w: 180, h: 110 },
  { w: 320, h: 180 },
  { w: 640, h: 360 },
  { w: 1264, h: 704 },
  { w: 300, h: 420 },
];

const LEVELS = Array.from({ length: 21 }, (_, i) => i / 20);

/** Signed distance from a point to a rounded rectangle: 0 on it, positive outside. */
function signedDistance(orbit: CallMyceliumOrbit, px: number, py: number) {
  const cx = orbit.x + orbit.w / 2;
  const cy = orbit.y + orbit.h / 2;
  const qx = Math.abs(px - cx) - (orbit.w / 2 - orbit.r);
  const qy = Math.abs(py - cy) - (orbit.h / 2 - orbit.r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - orbit.r;
}

describe('callMyceliumFeather', () => {
  it('the fading rim stays within its limits and grows with the tile', () => {
    let last = 0;
    for (const short of [60, 120, 180, 240, 400, 700]) {
      const { feather, radius } = callMyceliumFeather({
        w: short * 1.6,
        h: short,
      });
      expect(feather).toBeGreaterThanOrEqual(CALL_MYCELIUM_FEATHER_MIN);
      expect(feather).toBeLessThanOrEqual(CALL_MYCELIUM_FEATHER_MAX);
      expect(feather).toBeGreaterThanOrEqual(last);
      /** The corner is rounder than the rim is wide, and always fits the tile. */
      expect(radius).toBeGreaterThan(feather);
      expect(radius).toBeLessThanOrEqual(short / 2);
      last = feather;
    }
    expect(callMyceliumFeather({ w: 700, h: 700 }).feather).toBe(
      CALL_MYCELIUM_FEATHER_MAX,
    );
  });

  it('only the rim fades: most of the picture is untouched, whatever the size', () => {
    for (const rect of SIZES) {
      const { feather } = callMyceliumFeather(rect);
      const clear = (rect.w - 2 * feather) * (rect.h - 2 * feather);
      expect(clear / (rect.w * rect.h)).toBeGreaterThan(0.5);
      /** A face in the middle half of the tile is never near the rim. */
      expect(feather).toBeLessThan(Math.min(rect.w, rect.h) / 4);
    }
  });

  it('a tiny tile keeps most of its picture, and nothing breaks at zero', () => {
    expect(callMyceliumFeather({ w: 48, h: 30 }).feather).toBe(5);
    expect(callMyceliumFeather({ w: 0, h: 0 })).toEqual({
      feather: 0,
      radius: 0,
    });
  });

  it('small tiles stay plain, and labels move in by less than the rim', () => {
    expect(callMyceliumHasSoftEdge({ w: 95, h: 200 })).toBe(false);
    expect(callMyceliumHasSoftEdge({ w: 200, h: 53 })).toBe(false);
    expect(callMyceliumHasSoftEdge({ w: 96, h: 54 })).toBe(true);
    expect(callMyceliumChromeInset({ w: 80, h: 50 })).toBe(0);
    expect(callMyceliumChromeInset(null)).toBe(0);
    for (const rect of SIZES) {
      const inset = callMyceliumChromeInset(rect);
      expect(inset).toBeGreaterThan(0);
      expect(inset).toBeLessThan(callMyceliumFeather(rect).feather);
    }
  });
});

describe('the orbit (a smooth rounded path around the tile)', () => {
  const orbits = SIZES.map((size, i) => {
    const rect = { x: 40 + i * 7, y: 30 + i * 3, ...size };
    return {
      rect,
      orbit: callMyceliumOrbit(rect, callMyceliumFeather(rect).radius, -1),
    };
  });

  it('runs parallel to the tile, outside it when the inset is negative', () => {
    const rect = { x: 100, y: 50, w: 320, h: 180 };
    expect(callMyceliumOrbit(rect, 30, -4)).toEqual({
      x: 96,
      y: 46,
      w: 328,
      h: 188,
      r: 34,
    });
    expect(callMyceliumOrbit(rect, 30, 10)).toEqual({
      x: 110,
      y: 60,
      w: 300,
      h: 160,
      r: 20,
    });
    /** The radius never outgrows the shape. */
    expect(callMyceliumOrbit({ x: 0, y: 0, w: 40, h: 20 }, 50).r).toBe(10);
  });

  it('every point lies on the rounded rectangle', () => {
    for (const { orbit } of orbits) {
      for (let i = 0; i < 400; i += 1) {
        const at = callMyceliumOrbitPointAt(orbit, i / 400);
        expect(Math.abs(signedDistance(orbit, at.x, at.y))).toBeLessThan(1e-6);
      }
    }
  });

  it('is travelled at an even pace: equal steps are equally long, and they add up to the length', () => {
    for (const { orbit } of orbits) {
      const length = callMyceliumOrbitLength(orbit);
      const n = 2000;
      let total = 0;
      let previous = callMyceliumOrbitPointAt(orbit, 0);
      for (let i = 1; i <= n; i += 1) {
        const at = callMyceliumOrbitPointAt(orbit, i / n);
        const step = Math.hypot(at.x - previous.x, at.y - previous.y);
        expect(step).toBeLessThanOrEqual(length / n + 1e-6);
        expect(step).toBeGreaterThan((length / n) * 0.99);
        total += step;
        previous = at;
      }
      expect(total).toBeGreaterThan(length * 0.999);
      expect(total).toBeLessThanOrEqual(length + 1e-6);
    }
  });

  it('has no corner: the direction turns a little at a time and never jumps', () => {
    for (const { orbit } of orbits) {
      const n = 1440;
      const length = callMyceliumOrbitLength(orbit);
      /** The tightest turn is on the quarter circles: step / radius. */
      const most = length / n / orbit.r + 1e-6;
      let previous = callMyceliumOrbitPointAt(orbit, 0).angle;
      let turned = 0;
      for (let i = 1; i <= n; i += 1) {
        const { angle } = callMyceliumOrbitPointAt(orbit, i / n);
        let delta = angle - previous;
        if (delta < -Math.PI) delta += Math.PI * 2;
        expect(delta).toBeGreaterThanOrEqual(-1e-9);
        expect(delta).toBeLessThanOrEqual(most);
        turned += delta;
        previous = angle;
      }
      /** One full clockwise turn. */
      expect(turned).toBeCloseTo(Math.PI * 2, 6);
    }
  });

  it('the normal is a unit vector, square to the way, pointing away from the tile', () => {
    for (const { orbit } of orbits) {
      for (let i = 0; i < 200; i += 1) {
        const at = callMyceliumOrbitPointAt(orbit, i / 200);
        expect(Math.hypot(at.nx, at.ny)).toBeCloseTo(1, 9);
        expect(
          at.nx * Math.cos(at.angle) + at.ny * Math.sin(at.angle),
        ).toBeCloseTo(0, 9);
        /** A step along the normal leaves the shape by that much. */
        expect(
          signedDistance(orbit, at.x + at.nx * 2, at.y + at.ny * 2),
        ).toBeCloseTo(2, 6);
        expect(
          signedDistance(orbit, at.x - at.nx * 2, at.y - at.ny * 2),
        ).toBeCloseTo(-2, 6);
      }
    }
  });

  it('starts on the top side, wraps around, and survives nonsense', () => {
    const orbit = { x: 10, y: 20, w: 200, h: 100, r: 20 };
    const start = callMyceliumOrbitPointAt(orbit, 0);
    expect(start.x).toBeCloseTo(30, 9);
    expect(start.y).toBeCloseTo(20, 9);
    expect(start.angle).toBe(0);
    const a = callMyceliumOrbitPointAt(orbit, 0.3);
    for (const s of [1.3, -0.7, 7.3]) {
      const b = callMyceliumOrbitPointAt(orbit, s);
      expect(b.x).toBeCloseTo(a.x, 6);
      expect(b.y).toBeCloseTo(a.y, 6);
    }
    expect(callMyceliumOrbitPointAt(orbit, Number.NaN)).toEqual(start);
    expect(
      callMyceliumOrbitPointAt({ x: 5, y: 6, w: 0, h: 0, r: 0 }, 0.4),
    ).toMatchObject({ x: 5, y: 6 });
  });
});

describe('motes', () => {
  it('one faint wanderer when quiet, more with the voice, never fewer when louder', () => {
    expect(callMyceliumMoteCount(0)).toBe(1);
    expect(callMyceliumMoteCount(1)).toBe(CALL_MYCELIUM_MOTE_MAX);
    let last = 0;
    for (const level of LEVELS) {
      const count = callMyceliumMoteCount(level);
      expect(count).toBeGreaterThanOrEqual(last);
      last = count;
    }
    expect(callMyceliumMoteCount(0.2)).toBe(2);
    expect(callMyceliumMoteCount(0.5)).toBe(4);
    /** A small tile is not crowded. */
    expect(callMyceliumMoteCount(1, 2)).toBe(2);
    expect(callMyceliumMoteCount(Number.NaN)).toBe(1);
  });

  it('each mote fades in with the level (no pop), and none exists past the last', () => {
    for (let index = 0; index < CALL_MYCELIUM_MOTE_MAX; index += 1) {
      let last = 0;
      for (let i = 0; i <= 200; i += 1) {
        const presence = callMyceliumMotePresence(index, i / 200);
        expect(presence).toBeGreaterThanOrEqual(last);
        expect(presence).toBeLessThanOrEqual(1);
        expect(presence - last).toBeLessThan(index === 0 ? 1.01 : 0.06);
        last = presence;
      }
      expect(last).toBe(1);
    }
    expect(callMyceliumMotePresence(CALL_MYCELIUM_MOTE_MAX, 1)).toBe(0);
    expect(callMyceliumMotePresence(-1, 1)).toBe(0);
  });

  it('the room for motes follows the length of the path', () => {
    expect(callMyceliumMoteCapacity(0)).toBe(2);
    expect(callMyceliumMoteCapacity(300)).toBe(2);
    expect(callMyceliumMoteCapacity(700)).toBe(3);
    expect(callMyceliumMoteCapacity(5000)).toBe(CALL_MYCELIUM_MOTE_MAX);
  });

  it('they drift when quiet and hurry with the voice', () => {
    let last = 0;
    for (const level of LEVELS) {
      const speed = callMyceliumMoteSpeed(level);
      expect(speed).toBeGreaterThan(last);
      last = speed;
    }
    expect(callMyceliumMoteSpeed(0)).toBeLessThan(30);
    expect(callMyceliumMoteSpeed(1)).toBeGreaterThan(
      callMyceliumMoteSpeed(0) * 8,
    );
  });

  it('a mote is sometimes gone and sometimes fully there, and never flashes', () => {
    let min = 1;
    let max = 0;
    let last = callMyceliumMoteFade(0, 0.3, 0.7);
    for (let i = 1; i <= 6000; i += 1) {
      const fade = callMyceliumMoteFade(i / 100, 0.3, 0.7);
      expect(fade).toBeGreaterThanOrEqual(0);
      expect(fade).toBeLessThanOrEqual(1);
      expect(Math.abs(fade - last)).toBeLessThan(0.06);
      min = Math.min(min, fade);
      max = Math.max(max, fade);
      last = fade;
    }
    expect(min).toBe(0);
    expect(max).toBe(1);
  });
});

describe('waves', () => {
  it('a calm breath every few seconds when quiet; quicker, stronger and shorter with the voice', () => {
    expect(1 / callMyceliumWaveRate(0)).toBeGreaterThan(4);
    expect(1 / callMyceliumWaveRate(0)).toBeLessThan(8);
    expect(callMyceliumWaveRate(1)).toBeGreaterThan(1.2);
    let last = { rate: 0, strength: 0, life: Infinity };
    for (const level of LEVELS) {
      const now = {
        rate: callMyceliumWaveRate(level),
        strength: callMyceliumWaveStrength(level),
        life: callMyceliumWaveLife(level),
      };
      expect(now.rate).toBeGreaterThan(last.rate);
      expect(now.strength).toBeGreaterThan(last.strength);
      expect(now.strength).toBeLessThanOrEqual(1);
      expect(now.life).toBeLessThan(last.life);
      expect(now.life).toBeGreaterThan(1);
      last = now;
    }
  });

  it('a wave grows fast then eases to a stop, swells in and thins out to nothing', () => {
    expect(callMyceliumWaveShape(0)).toEqual({ grow: 0, alpha: 0 });
    expect(callMyceliumWaveShape(1)).toEqual({ grow: 1, alpha: 0 });
    let last = callMyceliumWaveShape(0);
    let peak = 0;
    let firstStep = 0;
    let lastStep = 0;
    for (let i = 1; i <= 200; i += 1) {
      const now = callMyceliumWaveShape(i / 200);
      expect(now.grow).toBeGreaterThanOrEqual(last.grow);
      expect(now.alpha).toBeGreaterThanOrEqual(0);
      expect(now.alpha).toBeLessThanOrEqual(1);
      /** No flash in or out. */
      expect(Math.abs(now.alpha - last.alpha)).toBeLessThan(0.08);
      if (i === 1) firstStep = now.grow - last.grow;
      if (i === 200) lastStep = now.grow - last.grow;
      peak = Math.max(peak, now.alpha);
      last = now;
    }
    expect(peak).toBeGreaterThan(0.6);
    expect(firstStep).toBeGreaterThan(lastStep * 20);
    expect(callMyceliumWaveShape(Number.NaN)).toEqual({ grow: 0, alpha: 0 });
    expect(callMyceliumWaveShape(4)).toEqual({ grow: 1, alpha: 0 });
  });

  it('reaches further with a stronger voice and a bigger tile, never as far as the neighbour', () => {
    const rect = { w: 320, h: 180 };
    expect(callMyceliumWaveReach(rect, 0.8)).toBeGreaterThan(
      callMyceliumWaveReach(rect, 0.2),
    );
    expect(callMyceliumWaveReach({ w: 640, h: 360 }, 0.5)).toBeGreaterThan(
      callMyceliumWaveReach({ w: 160, h: 90 }, 0.5),
    );
    for (const gap of [0, 1, 8, 24, 40]) {
      const reach = callMyceliumWaveReach(rect, 1, gap);
      expect(reach).toBeGreaterThanOrEqual(0);
      expect(reach).toBeLessThanOrEqual(Math.max(0, gap - 2));
    }
    expect(callMyceliumWaveReach(rect, 1, 1000)).toBe(
      callMyceliumWaveReach(rect, 1),
    );
  });

  it('the gap is the free space to the nearest other tile', () => {
    const rect = { x: 100, y: 100, w: 200, h: 100 };
    const right = { x: 330, y: 120, w: 200, h: 100 };
    const below = { x: 100, y: 212, w: 200, h: 100 };
    const diagonal = { x: 303, y: 204, w: 50, h: 50 };
    expect(callMyceliumNearestGap(rect, [rect])).toBe(Infinity);
    expect(callMyceliumNearestGap(rect, [rect, right])).toBe(30);
    expect(callMyceliumNearestGap(rect, [rect, right, below])).toBe(12);
    expect(callMyceliumNearestGap(rect, [rect, right, below, diagonal])).toBe(
      5,
    );
    /** Overlapping tiles: no room at all. */
    expect(
      callMyceliumNearestGap(rect, [{ x: 150, y: 150, w: 10, h: 10 }]),
    ).toBe(0);
  });
});
