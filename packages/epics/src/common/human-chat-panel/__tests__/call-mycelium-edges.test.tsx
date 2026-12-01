// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solveCallLayout } from '../call-layout-solver';
import { CALL_MYCELIUM_EDGE_MAX_WOBBLE } from '../call-mycelium-edge';
import { CALL_MYCELIUM_LEVEL_PROPERTY } from '../call-mycelium-engine';
import { CallMyceliumLayer } from '../call-mycelium-layer';
import {
  installManualFrames,
  installManualVisibility,
  type ManualFrames,
  type ManualVisibility,
} from './call-mycelium-test-kit';

/**
 * #2597 Step E: the living edges of the mycelium tiles (organic outline, glow, sparks), driven by
 * the voice from one animation loop. Frames and tab visibility are under the test's control.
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

function edgeGroup(container: HTMLElement, key: string): SVGGElement {
  const group = container.querySelector<SVGGElement>(
    `[data-mycelium-edge="${key}"]`,
  );
  expect(group).not.toBeNull();
  return group!;
}

function shapeOf(group: Element): string {
  return (
    group.querySelector('[data-mycelium-edge-shape]')!.getAttribute('d') ?? ''
  );
}

function levelOf(group: SVGGElement): number {
  return Number(group.style.getPropertyValue(CALL_MYCELIUM_LEVEL_PROPERTY));
}

function pointsOf(d: string): Array<[number, number]> {
  return [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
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

describe('CallMyceliumLayer living edges', () => {
  it('every visible tile has an edge inside its own border, never deeper than the wobble', () => {
    setReducedMotion(false);
    for (const n of [1, 2, 7, 12, 19]) {
      const rects = rectsFor(n);
      const { container } = render(
        <CallMyceliumLayer rects={rects} width={W} height={H} />,
      );
      expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(
        n,
      );
      for (const [key, rect] of Object.entries(rects)) {
        const group = edgeGroup(container, key);
        const points = pointsOf(shapeOf(group));
        expect(points.length).toBeGreaterThanOrEqual(8);
        for (const [x, y] of points) {
          expect(x).toBeGreaterThanOrEqual(rect.x);
          expect(x).toBeLessThanOrEqual(rect.x + rect.w);
          expect(y).toBeGreaterThanOrEqual(rect.y);
          expect(y).toBeLessThanOrEqual(rect.y + rect.h);
          const depth = Math.min(
            x - rect.x,
            rect.x + rect.w - x,
            y - rect.y,
            rect.y + rect.h - y,
          );
          expect(depth).toBeLessThanOrEqual(
            CALL_MYCELIUM_EDGE_MAX_WOBBLE + 0.05,
          );
        }
        /** The ink veil is the tile (1 px bleed over the canvas) with that edge as its hole. */
        const veil = group
          .querySelector('[data-mycelium-edge-veil]')!
          .getAttribute('d')!;
        expect(
          veil.startsWith(
            `M${rect.x - 1} ${rect.y - 1}L${rect.x + rect.w + 1} ${rect.y - 1}`,
          ),
        ).toBe(true);
        expect(veil.endsWith(shapeOf(group))).toBe(true);
      }
      cleanup();
    }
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

  it('a voice raises the level of that tile only, moves its sparks and shape, and React never re-renders', () => {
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
    const loud = edgeGroup(container, 'cam-2');
    const quiet = edgeGroup(container, 'cam-5');
    const nodesBefore = [...container.querySelectorAll('*')];
    const loudShape = shapeOf(loud);
    const quietShape = shapeOf(quiet);
    const sparkNode = loud.querySelector('[data-mycelium-spark-node]')!;
    const sparkPlace = () =>
      `${sparkNode.getAttribute('x')},${sparkNode.getAttribute('y')}`;
    const sparkAt = sparkPlace();
    expect(levelOf(loud)).toBe(0);

    let now = run(1000, 30);
    expect(levelOf(loud)).toBeGreaterThan(0.8);
    expect(levelOf(quiet)).toBe(0);
    expect(shapeOf(loud)).not.toBe(loudShape);
    expect(sparkPlace()).not.toBe(sparkAt);
    /** Quiet is calm: in half a second its edge has moved less than a pixel anywhere. */
    const before = pointsOf(quietShape);
    pointsOf(shapeOf(quiet)).forEach(([x, y], i) => {
      expect(Math.abs(x - before[i]![0])).toBeLessThan(1);
      expect(Math.abs(y - before[i]![1])).toBeLessThan(1);
    });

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

  it('talking is faster than quiet: the spark travels further and the edge changes more', () => {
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
      const group = edgeGroup(container, 'cam-1');
      const tail = group.querySelector<SVGElement>(
        '[data-mycelium-spark-tail]',
      )!;
      /** Where the head is, in path units (1000 a lap): the dash starts a tail behind it. */
      const head = () =>
        -Number(tail.style.strokeDashoffset) +
        Number(tail.style.strokeDasharray.split(' ')[0]);
      /** Let the level settle, then measure one second. */
      let now = run(0, 60);
      const shape = pointsOf(shapeOf(group));
      let moved = 0;
      let last = head();
      for (let i = 0; i < 60; i += 1) {
        now = run(now, 1);
        const at = head();
        moved += (((at - last) % 1000) + 1000) % 1000;
        last = at;
      }
      const after = pointsOf(shapeOf(group));
      const change = Math.max(
        ...after.map(([x, y], i) =>
          Math.max(Math.abs(x - shape[i]![0]), Math.abs(y - shape[i]![1])),
        ),
      );
      cleanup();
      return { moved, change };
    };
    const quiet = measure(0);
    const talking = measure(0.9);
    expect(quiet.moved).toBeGreaterThan(0);
    expect(talking.moved).toBeGreaterThan(quiet.moved * 8);
    expect(talking.change).toBeGreaterThan(quiet.change);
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
    expect(levelOf(edgeGroup(container, 'cam-1'))).toBeGreaterThan(0.5);
    expect(levelOf(edgeGroup(container, 'cam-0'))).toBe(0);
  });

  it('reads the LiveKit room through the stage tiles (identity of the feed)', () => {
    setReducedMotion(false);
    const ana = { identity: '@ana:example.org:tab', audioLevel: 0.64 };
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
    expect(levelOf(edgeGroup(view.container, 'cam-1'))).toBeCloseTo(0.8, 1);
    expect(levelOf(edgeGroup(view.container, 'cam-0'))).toBe(0);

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
    expect(levelOf(edgeGroup(view.container, 'cam-1'))).toBeCloseTo(0.8, 1);
    ana.audioLevel = 0;
    run(now, 400);
    expect(levelOf(edgeGroup(view.container, 'cam-1'))).toBe(0);
  });

  it('a speaker change and a join keep the edge elements of the people already there', () => {
    setReducedMotion(false);
    const rects = rectsFor(3);
    const view = render(
      <CallMyceliumLayer rects={rects} width={W} height={H} activeId="cam-0" />,
    );
    run(0, 10);
    const keys = ['cam-0', 'cam-1', 'cam-2'];
    const elementsOf = (key: string) => {
      const group = edgeGroup(view.container, key);
      return [group, ...group.querySelectorAll('*')];
    };
    const before = keys.map(elementsOf);

    view.rerender(
      <CallMyceliumLayer
        rects={{ ...rects }}
        width={W}
        height={H}
        activeId="cam-2"
      />,
    );
    keys.forEach((key, i) => {
      const after = elementsOf(key);
      expect(after).toHaveLength(before[i]!.length);
      after.forEach((node, j) => expect(node).toBe(before[i]![j]));
    });

    view.rerender(
      <CallMyceliumLayer
        rects={rectsFor(4)}
        width={W}
        height={H}
        activeId="cam-2"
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
  });

  it('a new layout glides the edge to the new rectangle with the tile (240 ms); a resize snaps', () => {
    setReducedMotion(false);
    const from = { a: { x: 100, y: 100, w: 320, h: 180 } };
    const to = { a: { x: 500, y: 300, w: 320, h: 180 } };
    const view = render(
      <CallMyceliumLayer rects={from} width={W} height={H} />,
    );
    const veilStart = () =>
      pointsOf(
        edgeGroup(view.container, 'a')
          .querySelector('[data-mycelium-edge-veil]')!
          .getAttribute('d')!,
      )[0]!;
    let now = run(0, 5);
    expect(veilStart()).toEqual([99, 99]);

    view.rerender(<CallMyceliumLayer rects={to} width={W} height={H} />);
    /** Not there yet: the tile itself is still on its way. */
    expect(veilStart()).toEqual([99, 99]);
    now = run(now, 5);
    const [midX, midY] = veilStart();
    expect(midX).toBeGreaterThan(99);
    expect(midX).toBeLessThan(499);
    expect(midY).toBeGreaterThan(99);
    expect(midY).toBeLessThan(299);
    now = run(now, 20);
    expect(veilStart()).toEqual([499, 299]);

    /** The canvas changes size (window resize): no glide, the tiles do not glide either. */
    view.rerender(<CallMyceliumLayer rects={from} width={W - 40} height={H} />);
    expect(veilStart()).toEqual([99, 99]);
    /** And when the stage says so. */
    view.rerender(
      <CallMyceliumLayer
        rects={to}
        width={W - 40}
        height={H}
        animate={false}
      />,
    );
    expect(veilStart()).toEqual([499, 299]);
    run(now, 2);
    expect(veilStart()).toEqual([499, 299]);
  });

  it('reduced motion: a calm static edge, no sparks, no shape animation; the voice still sets the glow', () => {
    setReducedMotion(true);
    const { container } = render(
      <CallMyceliumLayer
        rects={rectsFor(7)}
        width={W}
        height={H}
        activeId="cam-2"
        levels={(key) => (key === 'cam-2' ? 0.9 : 0)}
      />,
    );
    const edges = container.querySelector('[data-call-mycelium-edges]')!;
    expect(edges.hasAttribute('data-reduced-motion')).toBe(true);
    expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(7);
    expect(container.querySelectorAll('[data-mycelium-spark]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-mycelium-pulse]')).toHaveLength(0);

    const shapes = () =>
      [...container.querySelectorAll('[data-mycelium-edge]')].map(shapeOf);
    const before = shapes();
    for (const d of before) {
      expect(pointsOf(d).length).toBeGreaterThanOrEqual(8);
    }
    run(0, 120);
    expect(shapes()).toEqual(before);
    expect(levelOf(edgeGroup(container, 'cam-2'))).toBeGreaterThan(0.8);
    expect(levelOf(edgeGroup(container, 'cam-5'))).toBe(0);
    /** The stylesheet hides sparks for the same preference, whatever the script does. */
    expect(container.querySelector('style')!.textContent).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[^@]*\.hypha-call-mycelium-spark \{ display: none/,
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

  it('nothing to animate, no loop: reduced motion on a stage without edges', () => {
    setReducedMotion(true);
    render(
      <CallMyceliumLayer
        rects={{
          a: { x: 4, y: 4, w: 200, h: 120, visible: true, role: 'grid' },
          b: { x: 240, y: 4, w: 200, h: 120, visible: true, role: 'grid' },
        }}
        width={480}
        height={128}
      />,
    );
    expect(frames.requested()).toBe(0);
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
