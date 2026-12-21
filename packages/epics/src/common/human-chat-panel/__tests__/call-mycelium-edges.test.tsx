// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solveCallLayout } from '../call-layout-solver';
import {
  CALL_MYCELIUM_FEATHER_MAX,
  CALL_MYCELIUM_FEATHER_MIN,
  CALL_MYCELIUM_MOTE_MAX,
  callMyceliumFeather,
  callMyceliumNearestGap,
  callMyceliumWavePaintedExtent,
  CALL_MYCELIUM_WAVE_BLUR,
} from '../call-mycelium-edge';
import {
  CALL_MYCELIUM_FEATHER_PROPERTY,
  CALL_MYCELIUM_LEVEL_PROPERTY,
  CALL_MYCELIUM_RADIUS_PROPERTY,
} from '../call-mycelium-engine';
import {
  createCallMyceliumIntroGate,
  createCallMyceliumIntroSession,
} from '../call-mycelium-intro';
import { CallMyceliumLayer } from '../call-mycelium-layer';
import {
  installManualFrames,
  installManualVisibility,
  type ManualFrames,
  type ManualVisibility,
} from './call-mycelium-test-kit';

/**
 * #2597 Step E: the soft, living edges of the mycelium tiles (a rim that fades into the ink, a
 * glow, light motes and waves), driven by the voice from one animation loop. Frames and tab
 * visibility are under the test's control.
 */

const W = 1280;
const H = 720;

function rectsFor(n: number) {
  return solveCallLayout({
    width: W,
    height: H,
    gap: 8,
    insets: { top: 8, right: 8, bottom: 8, left: 8 },
    items: Array.from({ length: n }, (_, i) => ({
      id: `cam-${i}`,
      kind: 'camera' as const,
      isLocal: i === 0,
    })),
    layout: 'mycelium',
    activeId: null,
    page: 0,
    compact: false,
  }).rects;
}

function setReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function edgeBox(container: HTMLElement, key: string): HTMLElement {
  const box = container.querySelector<HTMLElement>(
    `[data-mycelium-edge="${key}"]`,
  );
  expect(box).not.toBeNull();
  return box!;
}

function levelOf(box: HTMLElement): number {
  return Number(box.style.getPropertyValue(CALL_MYCELIUM_LEVEL_PROPERTY));
}

function placeOf(box: HTMLElement) {
  return {
    x: parseFloat(box.style.left),
    y: parseFloat(box.style.top),
    w: parseFloat(box.style.width),
    h: parseFloat(box.style.height),
  };
}

function motesOf(box: Element): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>('[data-mycelium-mote]')];
}

function wavesOf(box: Element): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>('[data-mycelium-wave]')];
}

function shown(el: HTMLElement): boolean {
  return Number(el.style.opacity) > 0;
}

/** Where a mote is, in the coordinates of its tile's box. */
function moteAt(mote: HTMLElement): [number, number] {
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(
    mote.style.transform,
  );
  expect(m).not.toBeNull();
  return [Number(m![1]), Number(m![2])];
}

/** How much a wave has grown, per axis. */
function waveScale(wave: HTMLElement): [number, number] {
  const m = /scale\((-?[\d.]+), (-?[\d.]+)\)/.exec(wave.style.transform);
  expect(m).not.toBeNull();
  return [Number(m![1]), Number(m![2])];
}

let frames: ManualFrames;
let visibility: ManualVisibility;

/** Runs `count` frames of 16 ms after `from`; returns the time of the last one. */
function run(from: number, count: number): number {
  let now = from;
  for (let i = 0; i < count; i += 1) {
    now += 16;
    frames.step(now);
  }
  return now;
}

beforeEach(() => {
  frames = installManualFrames();
  visibility = installManualVisibility();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  visibility.restore();
  frames.restore();
});

describe('CallMyceliumLayer soft edges', () => {
  it('every visible tile gets a rim and a light box on its own rectangle, with a feather that fits it', () => {
    setReducedMotion(false);
    for (const n of [1, 2, 7, 12, 19]) {
      const rects = rectsFor(n);
      const { container } = render(
        <CallMyceliumLayer rects={rects} width={W} height={H} />,
      );
      expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(
        n,
      );
      expect(container.querySelectorAll('[data-mycelium-rim]')).toHaveLength(n);
      for (const [key, rect] of Object.entries(rects)) {
        const box = edgeBox(container, key);
        const rim = container.querySelector<HTMLElement>(
          `[data-mycelium-rim="${key}"]`,
        )!;
        for (const el of [box, rim]) {
          expect(placeOf(el)).toEqual({
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
          });
          const feather = parseFloat(
            el.style.getPropertyValue(CALL_MYCELIUM_FEATHER_PROPERTY),
          );
          const radius = parseFloat(
            el.style.getPropertyValue(CALL_MYCELIUM_RADIUS_PROPERTY),
          );
          expect({ feather, radius }).toEqual(callMyceliumFeather(rect));
          expect(feather).toBeGreaterThanOrEqual(CALL_MYCELIUM_FEATHER_MIN);
          expect(feather).toBeLessThanOrEqual(CALL_MYCELIUM_FEATHER_MAX);
          /** The rim never comes near the middle of the picture. */
          expect(feather).toBeLessThan(Math.min(rect.w, rect.h) / 4);
        }
        expect(motesOf(box)).toHaveLength(CALL_MYCELIUM_MOTE_MAX);
        expect(wavesOf(box)).toHaveLength(3);
      }
      cleanup();
    }
  });

  it('there is no outline: nothing drawn over the tiles is a line, a polygon or a border', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer rects={rectsFor(7)} width={W} height={H} />,
    );
    const edges = container.querySelector('[data-call-mycelium-edges]')!;
    expect(edges.tagName.toLowerCase()).toBe('div');
    expect(
      edges.querySelectorAll('svg, path, polygon, polyline, line, rect'),
    ).toHaveLength(0);
    const css = container.querySelector('style')!.textContent!;
    const edgeRules = css
      .split('\n')
      .filter((rule) =>
        /^\.hypha-call-mycelium-(edge|rim|feather|aura|mote|wave)/.test(rule),
      );
    expect(edgeRules.length).toBeGreaterThanOrEqual(6);
    for (const rule of edgeRules) {
      expect(rule).not.toMatch(/border(-(top|right|bottom|left|width))?:/);
      expect(rule).not.toMatch(/outline|stroke/);
    }
    /** All rims come before all lights: the ink of one tile never cuts a neighbour's glow. */
    const order = [...edges.children].map((el) =>
      el.hasAttribute('data-mycelium-rim')
        ? 'rim'
        : el.hasAttribute('data-mycelium-edge')
        ? 'light'
        : 'intro',
    );
    /** The entrance's own light is drawn last, over both. */
    expect(order).toEqual([
      ...Array(7).fill('rim'),
      ...Array(7).fill('light'),
      'intro',
    ]);
  });

  it('only motes and waves carry a transform (leaves), and nothing carries a filter, a mask or a clip', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(7)}
        width={W}
        height={H}
        levels={() => 0.9}
      />,
    );
    run(0, 200);
    let transformed = 0;
    for (const el of container.querySelectorAll<HTMLElement>('*')) {
      expect(el.style?.filter ?? '').toBe('');
      expect(el.style?.clipPath ?? '').toBe('');
      expect(el.hasAttribute('filter')).toBe(false);
      expect(el.hasAttribute('clip-path')).toBe(false);
      expect(el.hasAttribute('mask')).toBe(false);
      if ((el.style?.transform ?? '') === '') continue;
      transformed += 1;
      expect(el.childElementCount).toBe(0);
      expect(
        el.hasAttribute('data-mycelium-mote') ||
          el.hasAttribute('data-mycelium-wave'),
      ).toBe(true);
    }
    expect(transformed).toBeGreaterThan(7);
    expect(container.querySelector('style')!.textContent).not.toMatch(
      /filter:|clip-path|mask/,
    );
    expect(container.querySelector('video')).toBeNull();
  });

  it('the grid used for compact windows keeps plain tiles: threads only, no edge layer', () => {
    setReducedMotion(false);
    const rects = {
      a: { x: 4, y: 4, w: 200, h: 120, visible: true, role: 'grid' },
      b: { x: 240, y: 4, w: 200, h: 120, visible: true, role: 'grid' },
    };
    const { container } = render(
      <CallMyceliumLayer rects={rects} width={480} height={128} />,
    );
    expect(
      container.querySelector('[data-call-mycelium-layer]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-call-mycelium-edges]')).toBeNull();
    expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(0);
  });

  it('a voice raises the level of that tile only and moves its motes, and React never re-renders', () => {
    setReducedMotion(false);
    const voice: Record<string, number> = { 'cam-2': 0.9 };
    let commits = 0;
    const { container } = render(
      <Profiler id="layer" onRender={() => (commits += 1)}>
        <CallMyceliumLayer
          rects={rectsFor(7)}
          width={W}
          height={H}
          levels={(key) => voice[key] ?? 0}
        />
      </Profiler>,
    );
    const commitsAfterMount = commits;
    expect(commitsAfterMount).toBeGreaterThan(0);
    const loud = edgeBox(container, 'cam-2');
    const quiet = edgeBox(container, 'cam-5');
    const nodesBefore = [...container.querySelectorAll('*')];
    const place = placeOf(loud);
    expect(levelOf(loud)).toBe(0);

    let now = run(1000, 30);
    expect(levelOf(loud)).toBeGreaterThan(0.8);
    expect(levelOf(quiet)).toBe(0);
    /** The tile itself never moves with the voice. */
    expect(placeOf(loud)).toEqual(place);
    const transforms = () => motesOf(loud).map((mote) => mote.style.transform);
    const before = transforms();
    now = run(now, 30);
    expect(transforms()).not.toEqual(before);
    /** The quiet tile shows one mote at most. */
    expect(motesOf(quiet).filter(shown).length).toBeLessThanOrEqual(1);

    /** The voice stops: the level falls slowly (release), then reaches silence. */
    voice['cam-2'] = 0;
    now = run(now, 6);
    expect(levelOf(loud)).toBeGreaterThan(0.6);
    run(now, 400);
    expect(levelOf(loud)).toBe(0);

    /** All of it without one React commit, in the same DOM nodes. */
    expect(commits).toBe(commitsAfterMount);
    const nodesAfter = [...container.querySelectorAll('*')];
    expect(nodesAfter).toHaveLength(nodesBefore.length);
    nodesAfter.forEach((node, i) => expect(node).toBe(nodesBefore[i]));
  });

  it('motes multiply and hurry with the voice: one slow wanderer when quiet, several fast ones when talking', () => {
    setReducedMotion(false);
    const rects = rectsFor(2);
    const measure = (level: number) => {
      const { container } = render(
        <CallMyceliumLayer
          rects={rects}
          width={W}
          height={H}
          levels={() => level}
        />,
      );
      const motes = motesOf(edgeBox(container, 'cam-1'));
      /** Let the level settle, then watch a minute. */
      let now = run(0, 60);
      let most = 0;
      let travelled = 0;
      let steps = 0;
      let last: [number, number] | null = null;
      let jump = 0;
      for (let i = 0; i < 3750; i += 1) {
        now = run(now, 1);
        most = Math.max(most, motes.filter(shown).length);
        if (shown(motes[0]!)) {
          const at = moteAt(motes[0]!);
          if (last) {
            const step = Math.hypot(at[0] - last[0], at[1] - last[1]);
            travelled += step;
            steps += 1;
            jump = Math.max(jump, step);
          }
          last = at;
        } else {
          last = null;
        }
      }
      cleanup();
      return { most, pace: travelled / Math.max(1, steps), jump };
    };
    const quiet = measure(0);
    const talking = measure(0.9);
    expect(quiet.most).toBe(1);
    expect(talking.most).toBeGreaterThanOrEqual(4);
    expect(quiet.pace).toBeGreaterThan(0);
    expect(talking.pace).toBeGreaterThan(quiet.pace * 5);
    /** Smooth: a mote never jumps, even at full speed (well under 10 px a frame). */
    expect(talking.jump).toBeLessThan(10);
  });

  it('a mote stays on the smooth path around its tile, just outside the picture', () => {
    setReducedMotion(false);
    const rects = rectsFor(4);
    const { container } = render(
      <CallMyceliumLayer
        rects={rects}
        width={W}
        height={H}
        levels={() => 0.7}
      />,
    );
    const rect = rects['cam-1']!;
    const { feather } = callMyceliumFeather(rect);
    const motes = motesOf(edgeBox(container, 'cam-1'));
    let now = 0;
    let seen = 0;
    for (let i = 0; i < 1500; i += 1) {
      now = run(now, 1);
      for (const mote of motes.filter(shown)) {
        const [x, y] = moteAt(mote);
        /** Signed distance to the tile's rectangle: negative inside. */
        const dx = Math.max(-x, x - rect.w);
        const dy = Math.max(-y, y - rect.h);
        const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
        const depth = outside > 0 ? outside : Math.max(dx, dy);
        /** Never over the clear picture, never far out in the background. */
        expect(depth).toBeGreaterThan(-feather * 0.8);
        expect(depth).toBeLessThan(10);
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(1500);
  });

  it('waves: a calm breath when quiet, quick strong pulses when talking, never as far as the neighbour', () => {
    setReducedMotion(false);
    const rects = rectsFor(7);
    const others = Object.values(rects);
    const measure = (level: number) => {
      const { container } = render(
        <CallMyceliumLayer
          rects={rects}
          width={W}
          height={H}
          levels={() => level}
        />,
      );
      let births = 0;
      let peak = 0;
      let furthest = 0;
      const rect = rects['cam-3']!;
      const inset = callMyceliumFeather(rect).feather * 0.4;
      const gap = callMyceliumNearestGap(rect, others);
      const waves = wavesOf(edgeBox(container, 'cam-3'));
      const was = waves.map(() => false);
      let now = run(0, 60);
      /** Twenty seconds. */
      for (let i = 0; i < 1250; i += 1) {
        now = run(now, 1);
        waves.forEach((wave, j) => {
          const on = shown(wave);
          if (on && !was[j]) births += 1;
          was[j] = on;
          if (!on) return;
          peak = Math.max(peak, Number(wave.style.opacity));
          const [sx, sy] = waveScale(wave);
          expect(sx).toBeGreaterThanOrEqual(1);
          expect(sy).toBeGreaterThanOrEqual(1);
          const out = ((sx - 1) * (rect.w - inset * 2)) / 2 - inset;
          furthest = Math.max(furthest, out);
          /** The same distance on both axes: the ring stays parallel to the tile. */
          expect(((sy - 1) * (rect.h - inset * 2)) / 2 - inset).toBeCloseTo(
            out,
            0,
          );
        });
      }
      cleanup();
      return { births, peak, furthest, gap };
    };
    const quiet = measure(0);
    const talking = measure(0.9);
    expect(quiet.births).toBeGreaterThanOrEqual(2);
    expect(quiet.births).toBeLessThanOrEqual(5);
    expect(talking.births).toBeGreaterThan(quiet.births * 4);
    expect(quiet.peak).toBeGreaterThan(0.05);
    expect(quiet.peak).toBeLessThan(0.2);
    expect(talking.peak).toBeGreaterThan(quiet.peak * 3);
    /** Out of the tile, into the background... */
    expect(quiet.furthest).toBeGreaterThan(4);
    expect(talking.furthest).toBeGreaterThanOrEqual(quiet.furthest);
    /** ...and never onto the nearest neighbour. */
    expect(Number.isFinite(talking.gap)).toBe(true);
    expect(talking.furthest).toBeLessThanOrEqual(talking.gap - 2 + 0.1);
  });

  it('without a level source the active speaker counts as talking', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(4)}
        width={W}
        height={H}
        activeId="cam-1"
      />,
    );
    run(0, 40);
    expect(levelOf(edgeBox(container, 'cam-1'))).toBeGreaterThan(0.5);
    expect(levelOf(edgeBox(container, 'cam-0'))).toBe(0);
  });

  it('reads the LiveKit room through the stage tiles (identity of the feed)', () => {
    setReducedMotion(false);
    const ana = { identity: '@ana:example.org:tab', audioLevel: 0.2844 };
    const room = {
      localParticipant: { identity: '@me:example.org:tab', audioLevel: 0 },
      remoteParticipants: new Map([['@ana:example.org:tab', ana]]),
    };
    const tiles = [
      { key: 'cam-0', feed: { identity: '@me:example.org:tab' } },
      { key: 'cam-1', feed: { identity: '@ana:example.org:tab' } },
    ];
    const rects = rectsFor(2);
    const view = render(
      <CallMyceliumLayer
        rects={rects}
        width={W}
        height={H}
        room={room}
        tiles={tiles}
        /** The active speaker is somebody else: a measured level wins. */
        activeId="cam-0"
      />,
    );
    const now = run(0, 40);
    expect(levelOf(edgeBox(view.container, 'cam-1'))).toBeCloseTo(0.8, 1);
    expect(levelOf(edgeBox(view.container, 'cam-0'))).toBe(0);

    /** The stage re-renders with new objects for the same people: the level carries on. */
    view.rerender(
      <CallMyceliumLayer
        rects={{ ...rects }}
        width={W}
        height={H}
        room={room}
        tiles={tiles.map((tile) => ({ ...tile }))}
        activeId="cam-1"
      />,
    );
    expect(levelOf(edgeBox(view.container, 'cam-1'))).toBeCloseTo(0.8, 1);
    ana.audioLevel = 0;
    run(now, 400);
    expect(levelOf(edgeBox(view.container, 'cam-1'))).toBe(0);
  });

  it('a live wave keeps clear of a neighbour that came closer after it started', () => {
    setReducedMotion(false);
    const tile = { x: 100, y: 100, w: 320, h: 180 };
    const far = {
      'cam-0': tile,
      'cam-1': { x: 900, y: 100, w: 320, h: 180 },
    };
    const view = render(
      <CallMyceliumLayer rects={far} width={W} height={H} levels={() => 1} />,
    );
    const inset = callMyceliumFeather(tile).feather * 0.4;
    const waves = wavesOf(edgeBox(view.container, 'cam-0'));
    let now = run(0, 30);
    /** Waves are on their way, born with the far neighbour's clearance. */
    expect(waves.some(shown)).toBe(true);
    const near = { ...far, 'cam-1': { x: 430, y: 100, w: 320, h: 180 } };
    const gap = callMyceliumNearestGap(tile, Object.values(near));
    expect(gap).toBe(10);
    view.rerender(
      <CallMyceliumLayer rects={near} width={W} height={H} levels={() => 1} />,
    );
    let checked = 0;
    for (let i = 0; i < 60; i += 1) {
      now = run(now, 1);
      for (const wave of waves) {
        if (!shown(wave)) continue;
        const [sx] = waveScale(wave);
        const out = ((sx - 1) * (tile.w - inset * 2)) / 2 - inset;
        expect(out).toBeLessThanOrEqual(gap - 2 + 0.1);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('the painted wave glow (box plus blur, both scaled) stays out of a close neighbour', () => {
    setReducedMotion(false);
    const tile = { x: 100, y: 100, w: 320, h: 180 };
    /** 10 px apart: the full blur (2.2 x feather) alone would paint past the neighbour. */
    const rects = {
      'cam-0': tile,
      'cam-1': { x: 430, y: 100, w: 320, h: 180 },
    };
    const gap = callMyceliumNearestGap(tile, [rects['cam-1']]);
    expect(gap).toBe(10);
    const view = render(
      <CallMyceliumLayer rects={rects} width={W} height={H} levels={() => 1} />,
    );
    const { feather } = callMyceliumFeather(tile);
    const inset = feather * 0.4;
    const box = edgeBox(view.container, 'cam-0');
    const blur = Number.parseFloat(
      box.style.getPropertyValue('--mycelium-wave-blur'),
    );
    expect(feather * CALL_MYCELIUM_WAVE_BLUR).toBeGreaterThan(gap);
    expect(blur).toBeLessThanOrEqual((gap - 2) / 2 + 0.05);
    expect(view.container.querySelector('style')!.textContent).toMatch(
      /hypha-call-mycelium-wave \{[^}]*box-shadow: 0 0 var\(--mycelium-wave-blur/,
    );
    const inner = Math.min(tile.w, tile.h) - inset * 2;
    let now = 0;
    let checked = 0;
    for (let i = 0; i < 200; i += 1) {
      now = run(now, 1);
      for (const wave of wavesOf(box)) {
        if (!shown(wave)) continue;
        const [sx, sy] = waveScale(wave);
        const outX = ((sx - 1) * (tile.w - inset * 2)) / 2;
        const outY = ((sy - 1) * (tile.h - inset * 2)) / 2;
        for (const out of [outX, outY]) {
          expect(
            callMyceliumWavePaintedExtent(out, inset, blur, inner),
          ).toBeLessThanOrEqual(gap - 2 + 0.1);
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a speaker change and a join keep the edge elements of the people already there, and their waves on their way', () => {
    setReducedMotion(false);
    const rects = rectsFor(3);
    const talk = () => 0.7;
    const view = render(
      <CallMyceliumLayer
        rects={rects}
        width={W}
        height={H}
        activeId="cam-0"
        levels={talk}
      />,
    );
    /** Until a wave of cam-0 has just left (visible, young enough to outlive the steps below). */
    let now = run(0, 60);
    const cam0Waves = () => wavesOf(edgeBox(view.container, 'cam-0'));
    let live: HTMLElement | undefined;
    for (let i = 0; i < 400 && !live; i += 1) {
      const hidden = cam0Waves().filter((wave) => !shown(wave));
      now = run(now, 1);
      live = hidden.find(shown);
    }
    expect(live).toBeDefined();
    now = run(now, 2);
    expect(shown(live!)).toBe(true);
    const keys = ['cam-0', 'cam-1', 'cam-2'];
    const elementsOf = (key: string) => {
      const box = edgeBox(view.container, key);
      const rim = view.container.querySelector(`[data-mycelium-rim="${key}"]`)!;
      return [
        rim,
        ...rim.querySelectorAll('*'),
        box,
        ...box.querySelectorAll('*'),
      ];
    };
    const before = keys.map(elementsOf);
    const waveStyles = () =>
      wavesOf(edgeBox(view.container, 'cam-0')).map(
        (wave) => `${wave.style.opacity}|${wave.style.transform}`,
      );
    const waves = waveStyles();

    view.rerender(
      <CallMyceliumLayer
        rects={{ ...rects }}
        width={W}
        height={H}
        activeId="cam-2"
        levels={talk}
      />,
    );
    keys.forEach((key, i) => {
      const after = elementsOf(key);
      expect(after).toHaveLength(before[i]!.length);
      after.forEach((node, j) => expect(node).toBe(before[i]![j]));
    });
    /** Nothing restarts on a speaker change. */
    expect(waveStyles()).toEqual(waves);

    const liveBeforeJoin = live!.style.transform;
    view.rerender(
      <CallMyceliumLayer
        rects={rectsFor(4)}
        width={W}
        height={H}
        activeId="cam-2"
        levels={talk}
      />,
    );
    keys.forEach((key, i) => {
      const after = elementsOf(key);
      expect(after).toHaveLength(before[i]!.length);
      after.forEach((node, j) => expect(node).toBe(before[i]![j]));
    });
    expect(
      view.container.querySelectorAll('[data-mycelium-edge]'),
    ).toHaveLength(4);
    /** The wave on its way is still there after the join, visible, and keeps growing. */
    expect(cam0Waves()).toContain(live);
    expect(shown(live!)).toBe(true);
    run(now, 1);
    expect(shown(live!)).toBe(true);
    expect(live!.style.transform).not.toBe(liveBeforeJoin);
  });

  it('a new layout glides the edge to the new rectangle with the tile (240 ms); a resize snaps', () => {
    setReducedMotion(false);
    const from = { a: { x: 100, y: 100, w: 320, h: 180 } };
    const to = { a: { x: 500, y: 300, w: 320, h: 180 } };
    const view = render(
      <CallMyceliumLayer rects={from} width={W} height={H} />,
    );
    const at = () => {
      const place = placeOf(edgeBox(view.container, 'a'));
      /** The rim is always exactly where the light is. */
      expect(
        placeOf(
          view.container.querySelector<HTMLElement>('[data-mycelium-rim="a"]')!,
        ),
      ).toEqual(place);
      return [place.x, place.y];
    };
    let now = run(0, 5);
    expect(at()).toEqual([100, 100]);

    view.rerender(<CallMyceliumLayer rects={to} width={W} height={H} />);
    /** Not there yet: the tile itself is still on its way. */
    expect(at()).toEqual([100, 100]);
    now = run(now, 5);
    const [midX, midY] = at();
    expect(midX).toBeGreaterThan(100);
    expect(midX).toBeLessThan(500);
    expect(midY).toBeGreaterThan(100);
    expect(midY).toBeLessThan(300);
    /** Whole pixels: no blurry half-pixel rim on the way. */
    expect(Number.isInteger(midX!)).toBe(true);
    now = run(now, 20);
    expect(at()).toEqual([500, 300]);

    /** The canvas changes size (window resize): no glide, the tiles do not glide either. */
    view.rerender(<CallMyceliumLayer rects={from} width={W - 40} height={H} />);
    expect(at()).toEqual([100, 100]);
    /** And when the stage says so. */
    view.rerender(
      <CallMyceliumLayer
        rects={to}
        width={W - 40}
        height={H}
        animate={false}
      />,
    );
    expect(at()).toEqual([500, 300]);
    run(now, 2);
    expect(at()).toEqual([500, 300]);
  });

  it('reduced motion: the static soft rim, no motes, no waves; the voice still sets the glow', () => {
    setReducedMotion(true);
    const rects = rectsFor(7);
    const { container } = render(
      <CallMyceliumLayer
        rects={rects}
        width={W}
        height={H}
        activeId="cam-2"
        levels={(key) => (key === 'cam-2' ? 0.9 : 0)}
      />,
    );
    const edges = container.querySelector('[data-call-mycelium-edges]')!;
    expect(edges.hasAttribute('data-reduced-motion')).toBe(true);
    expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(7);
    expect(container.querySelectorAll('[data-mycelium-rim]')).toHaveLength(7);
    expect(container.querySelectorAll('[data-mycelium-mote]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-mycelium-wave]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-mycelium-pulse]')).toHaveLength(0);

    const places = () =>
      Object.keys(rects).map((key) => placeOf(edgeBox(container, key)));
    const before = places();
    run(0, 120);
    expect(places()).toEqual(before);
    /** Nothing anywhere is moved. */
    for (const el of container.querySelectorAll<HTMLElement>('*')) {
      expect(el.style?.transform ?? '').toBe('');
    }
    expect(levelOf(edgeBox(container, 'cam-2'))).toBeGreaterThan(0.8);
    expect(levelOf(edgeBox(container, 'cam-5'))).toBe(0);
    /** The stylesheet hides motes and waves for the same preference, whatever the script does. */
    expect(container.querySelector('style')!.textContent).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[^@]*\.hypha-call-mycelium-mote, \.hypha-call-mycelium-wave \{ display: none/,
    );
  });

  it('the loop pauses in a hidden tab: nothing is requested, nothing is written', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(4)}
        width={W}
        height={H}
        levels={() => 0.9}
      />,
    );
    expect(frames.pending()).toBe(1);
    run(0, 5);
    visibility.set('hidden');
    expect(frames.pending()).toBe(0);
    const requested = frames.requested();
    const markup = container.innerHTML;
    run(100, 30);
    expect(frames.requested()).toBe(requested);
    expect(container.innerHTML).toBe(markup);

    visibility.set('visible');
    expect(frames.pending()).toBe(1);
    run(5000, 3);
    expect(container.innerHTML).not.toBe(markup);
  });

  it('one loop for the whole layer, and unmount leaves no frame behind', () => {
    setReducedMotion(false);
    const view = render(
      <CallMyceliumLayer
        rects={rectsFor(19)}
        width={W}
        height={H}
        activeId="cam-3"
      />,
    );
    expect(frames.pending()).toBe(1);
    run(0, 10);
    expect(frames.pending()).toBe(1);
    expect(frames.requested()).toBe(11);
    view.unmount();
    expect(frames.pending()).toBe(0);
    visibility.set('hidden');
    visibility.set('visible');
    expect(frames.requested()).toBe(11);
  });

  it('reduced motion on a stage without edges: no loop while nothing is drawn; threads keep one for their colour', () => {
    setReducedMotion(true);
    const rects = {
      a: { x: 4, y: 4, w: 200, h: 120, visible: true, role: 'grid' },
      b: { x: 240, y: 4, w: 200, h: 120, visible: true, role: 'grid' },
    };
    const view = render(
      <CallMyceliumLayer rects={rects} width={0} height={0} />,
    );
    expect(frames.requested()).toBe(0);
    /** Sized: the threads are drawn, and the loop writes the colour of whoever talks. */
    view.rerender(<CallMyceliumLayer rects={rects} width={480} height={128} />);
    expect(view.container.querySelector('[data-mycelium-edge]')).toBeNull();
    expect(frames.requested()).toBeGreaterThan(0);
  });

  it('the pulses on the speaker threads run on the same loop, faster with the voice', () => {
    setReducedMotion(false);
    const measure = (level: number) => {
      const { container } = render(
        <CallMyceliumLayer
          rects={rectsFor(7)}
          width={W}
          height={H}
          activeId="cam-3"
          levels={(key) => (key === 'cam-3' ? level : 0)}
        />,
      );
      const pulse = container.querySelector<SVGElement>(
        '[data-mycelium-pulse]',
      )!;
      let now = run(0, 60);
      let moved = 0;
      let last = Number(pulse.style.strokeDashoffset);
      for (let i = 0; i < 30; i += 1) {
        now = run(now, 1);
        const at = Number(pulse.style.strokeDashoffset);
        /** The offset falls from 18 to -100 and starts again. */
        moved += (((last - at) % 118) + 118) % 118;
        last = at;
      }
      cleanup();
      return moved;
    };
    const quiet = measure(0);
    const talking = measure(0.9);
    expect(quiet).toBeGreaterThan(0);
    expect(talking).toBeGreaterThan(quiet * 2.5);
  });
});

describe('CallMyceliumLayer in-call states (#2857)', () => {
  const silent = () => 0;
  const layer = (
    states: Parameters<typeof CallMyceliumLayer>[0]['states'],
    activeId: string | null = null,
  ) => (
    <CallMyceliumLayer
      rects={rectsFor(7)}
      width={W}
      height={H}
      activeId={activeId}
      states={states}
      levels={silent}
    />
  );

  it.each([
    ['attention', '#fde047'],
    ['energized', '#4ade80'],
    ['discouraged', '#b8a48c'],
    ['tension', '#fb4d5f'],
  ] as const)('the edge of a person in %s takes %s', (state, color) => {
    setReducedMotion(false);
    const { container } = render(layer({ 'cam-2': state }));
    expect(
      edgeBox(container, 'cam-2').style.getPropertyValue('--space-accent'),
    ).toBe(color);
    expect(
      edgeBox(container, 'cam-5').style.getPropertyValue('--space-accent'),
    ).toBe('');
  });

  it('the edge glows without a voice, and settles when the state ends', () => {
    setReducedMotion(false);
    const { container, rerender } = render(layer({ 'cam-2': 'attention' }));
    const now = run(1000, 10);
    expect(levelOf(edgeBox(container, 'cam-2'))).toBeCloseTo(0.3);
    expect(levelOf(edgeBox(container, 'cam-5'))).toBe(0);

    rerender(layer({}));
    run(now, 10);
    expect(levelOf(edgeBox(container, 'cam-2'))).toBe(0);
    expect(
      edgeBox(container, 'cam-2').style.getPropertyValue('--space-accent'),
    ).toBe('');
  });

  it('a voice louder than the state wins', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(7)}
        width={W}
        height={H}
        states={{ 'cam-2': 'discouraged' }}
        levels={(key) => (key === 'cam-2' ? 0.9 : 0)}
      />,
    );
    run(1000, 40);
    expect(levelOf(edgeBox(container, 'cam-2'))).toBeGreaterThan(0.8);
  });

  it('with reduced motion the glow holds still', () => {
    setReducedMotion(true);
    const { container } = render(layer({ 'cam-2': 'tension' }));
    const now = run(1000, 60);
    const box = edgeBox(container, 'cam-2');
    expect(levelOf(box)).toBeCloseTo(0.6);
    run(now, 120);
    expect(levelOf(box)).toBeCloseTo(0.6);
  });

  it('the pulses on the threads keep the pace of the real voice', () => {
    setReducedMotion(false);
    const offsets = (states: Parameters<typeof layer>[0]) => {
      const { container } = render(layer(states, 'cam-3'));
      const pulse = container.querySelector<SVGElement>(
        '[data-mycelium-pulse]',
      )!;
      const seen: string[] = [];
      let now = 1000;
      for (let i = 0; i < 40; i += 1) {
        now = run(now, 1);
        seen.push(pulse.style.strokeDashoffset);
      }
      cleanup();
      return seen;
    };
    expect(offsets({ 'cam-3': 'tension' })).toEqual(offsets({}));
  });

  it('with the state layer on, an emoji leaves the edge its own color', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(7)}
        width={W}
        height={H}
        states={{ 'cam-2': 'emoji' }}
        energy={() => 0}
        levels={silent}
      />,
    );
    run(1000, 10);
    const box = edgeBox(container, 'cam-2');
    expect(box.style.getPropertyValue('--space-accent')).toBe('');
    expect(levelOf(box)).toBe(0);
  });

  it('a lively call lifts the quiet edges a little', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(7)}
        width={W}
        height={H}
        energy={() => 1}
        levels={silent}
      />,
    );
    run(1000, 10);
    expect(levelOf(edgeBox(container, 'cam-5'))).toBeCloseTo(0.1);
  });

  it('Tension holds its waves back only where the full effects are on', () => {
    setReducedMotion(false);
    const mostWaves = (energy: (() => number) | null) => {
      /** With the entrance, which hands every tile a wave. */
      const gate = createCallMyceliumIntroGate();
      gate.enter();
      const { container } = render(
        <CallMyceliumLayer
          rects={rectsFor(7)}
          width={W}
          height={H}
          states={{ 'cam-2': 'tension' }}
          energy={energy}
          introGate={gate}
          introEntry={1}
          introSession={createCallMyceliumIntroSession()}
          levels={silent}
        />,
      );
      const waves = edgeBox(container, 'cam-2').querySelectorAll<HTMLElement>(
        '[data-mycelium-wave]',
      );
      let most = 0;
      let now = 1000;
      for (let i = 0; i < 200; i += 1) {
        now = run(now, 1);
        const lit = [...waves].filter((w) => Number(w.style.opacity) > 0);
        most = Math.max(most, lit.length);
      }
      cleanup();
      return most;
    };
    expect(mostWaves(() => 0)).toBe(0);
    expect(mostWaves(null)).toBeGreaterThan(0);
  });
});
