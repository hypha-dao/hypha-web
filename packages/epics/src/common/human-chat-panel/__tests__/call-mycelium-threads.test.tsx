// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMyceliumNetwork } from '../call-layout-mycelium';
import { solveCallLayout } from '../call-layout-solver';
import {
  CALL_MYCELIUM_EXCITE_PROPERTY,
  CALL_MYCELIUM_LEVEL_PROPERTY,
} from '../call-mycelium-engine';
import { createCallMyceliumIntroGate } from '../call-mycelium-intro';
import { CallMyceliumLayer } from '../call-mycelium-layer';
import {
  CALL_MYCELIUM_SIGNAL_POOL,
  CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
  callMyceliumThreadExcitation,
  callMyceliumThreadRoute,
} from '../call-mycelium-signals';
import {
  installManualFrames,
  installManualVisibility,
  type ManualFrames,
  type ManualVisibility,
} from './call-mycelium-test-kit';

/**
 * #2597 Step E: the threads of whoever is talking, in the DOM. The voice of ANY tile (not only
 * the active speaker) lights its threads and sends signals out along them; frames are under the
 * test's control.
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

let frames: ManualFrames;
let visibility: ManualVisibility;

/** Runs `count` frames of 16 ms after `from`; returns the time of the last one. */
function run(from: number, count: number, each?: () => void): number {
  let now = from;
  for (let i = 0; i < count; i += 1) {
    now += 16;
    frames.step(now);
    each?.();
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

const RECTS = rectsFor(7);
const THREADS = buildMyceliumNetwork(RECTS, W, H).threads;

function threadsOf(tile: string): string[] {
  return THREADS.filter(
    (thread) => thread.from === tile || thread.to === tile,
  ).map((thread) => thread.key);
}

function excites(container: HTMLElement): SVGElement[] {
  return [...container.querySelectorAll<SVGElement>('[data-mycelium-excite]')];
}

/** Thread key -> excitation written to the DOM (0 when the thread rests). */
function excitation(container: HTMLElement): Map<string, number> {
  const out = new Map<string, number>();
  for (const el of excites(container)) {
    const on = el.hasAttribute('data-on');
    const value = Number(
      el.style.getPropertyValue(CALL_MYCELIUM_EXCITE_PROPERTY),
    );
    /** Lit and a value, or neither. */
    expect(on).toBe(value > 0);
    out.set(el.getAttribute('data-mycelium-excite')!, on ? value : 0);
  }
  return out;
}

function signalNodes(container: HTMLElement): SVGElement[] {
  return [...container.querySelectorAll<SVGElement>('[data-mycelium-signal]')];
}

function shownSignals(container: HTMLElement): SVGElement[] {
  return signalNodes(container).filter((el) => Number(el.style.opacity) > 0);
}

function startOf(signal: SVGElement): [number, number] {
  const d = signal.querySelector('path')!.getAttribute('d') ?? '';
  const m = /^M(-?[\d.]+) (-?[\d.]+)/.exec(d);
  expect(m, d).not.toBeNull();
  return [Number(m![1]), Number(m![2])];
}

function onBorderOf(tile: string, [x, y]: [number, number]): boolean {
  const r = RECTS[tile]!;
  const within =
    x >= r.x - 1 && x <= r.x + r.w + 1 && y >= r.y - 1 && y <= r.y + r.h + 1;
  const onSide =
    Math.abs(x - r.x) <= 1 ||
    Math.abs(x - (r.x + r.w)) <= 1 ||
    Math.abs(y - r.y) <= 1 ||
    Math.abs(y - (r.y + r.h)) <= 1;
  return within && onSide;
}

function layer(
  levels: (key: string) => number,
  props: Partial<Parameters<typeof CallMyceliumLayer>[0]> = {},
) {
  return (
    <CallMyceliumLayer
      rects={RECTS}
      width={W}
      height={H}
      levels={levels}
      {...props}
    />
  );
}

describe('CallMyceliumLayer: the threads of whoever talks', () => {
  it('every thread has its light, at rest while nobody talks; a fixed pool of signals waits unseen', () => {
    setReducedMotion(false);
    const { container } = render(layer(() => 0));
    run(0, 120);
    expect(excites(container).map((el) => el.dataset.myceliumExcite)).toEqual(
      THREADS.map((thread) => thread.key),
    );
    expect([...excitation(container).values()].every((v) => v === 0)).toBe(
      true,
    );
    expect(signalNodes(container)).toHaveLength(CALL_MYCELIUM_SIGNAL_POOL);
    expect(shownSignals(container)).toHaveLength(0);
    /** The light lies exactly on its thread. */
    for (const el of excites(container)) {
      const thread = el.parentElement!.querySelector(
        'path.hypha-call-mycelium-thread',
      )!;
      for (const path of el.querySelectorAll('path')) {
        expect(path.getAttribute('d')).toBe(thread.getAttribute('d'));
      }
    }
  });

  it('a voice lights only the threads of its tile, more the louder it is, with no active speaker needed', () => {
    setReducedMotion(false);
    const lit = (level: number) => {
      const { container } = render(
        layer((key) => (key === 'cam-3' ? level : 0)),
      );
      run(0, 120);
      const values = excitation(container);
      cleanup();
      return values;
    };
    const mine = threadsOf('cam-3');
    expect(mine.length).toBeGreaterThan(2);

    const quiet = lit(0.2);
    const loud = lit(0.9);
    for (const thread of THREADS) {
      if (mine.includes(thread.key)) {
        expect(quiet.get(thread.key)).toBeCloseTo(
          callMyceliumThreadExcitation(0.2),
          1,
        );
        expect(loud.get(thread.key)).toBeCloseTo(1, 1);
      } else {
        expect(quiet.get(thread.key)).toBe(0);
        expect(loud.get(thread.key)).toBe(0);
      }
    }
    expect(loud.get(mine[0]!)!).toBeGreaterThan(quiet.get(mine[0]!)! * 3);
  });

  it('the light follows the voice: up at once, easing back when it stops, then gone', () => {
    setReducedMotion(false);
    let level = 0.6;
    const { container } = render(layer((key) => (key === 'cam-3' ? level : 0)));
    const thread = threadsOf('cam-3')[0]!;
    let now = run(0, 12);
    /** 200 ms in: already most of the way. */
    expect(excitation(container).get(thread)!).toBeGreaterThan(0.7);
    now = run(now, 60);
    level = 0;
    const falling: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      now = run(now, 6);
      falling.push(excitation(container).get(thread)!);
    }
    /** Not cut off: it is still lit a little after the voice stopped, and it only falls. */
    expect(falling[0]!).toBeGreaterThan(0.5);
    expect(falling[0]!).toBeLessThan(0.75);
    falling.reduce((before, value) => {
      expect(value).toBeLessThanOrEqual(before);
      return value;
    }, 1);
    run(now, 240);
    expect(excitation(container).get(thread)).toBe(0);
  });

  it('signals leave the tile of the speaker along its own threads, on the drawn line', () => {
    setReducedMotion(false);
    const { container } = render(layer((key) => (key === 'cam-3' ? 0.9 : 0)));
    const mine = THREADS.filter(
      (thread) => thread.from === 'cam-3' || thread.to === 'cam-3',
    );
    /** The whole route of each of the speaker's threads, from the speaker outwards. */
    const outward = new Set(
      mine.map((thread) => {
        const route = callMyceliumThreadRoute(
          thread.path,
          RECTS[thread.from],
          thread.to != null ? RECTS[thread.to] : null,
        );
        const points = thread.from === 'cam-3' ? route : [...route].reverse();
        return points
          .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`)
          .join(' ');
      }),
    );
    let most = 0;
    let seen = 0;
    run(0, 300, () => {
      const shown = shownSignals(container);
      most = Math.max(most, shown.length);
      for (const signal of shown) {
        seen += 1;
        const start = startOf(signal);
        expect(onBorderOf('cam-3', start)).toBe(true);
        /** Its whole path (tile, junction, far end) is one of the speaker's threads, outwards. */
        const d = signal.querySelector('path')!.getAttribute('d')!;
        expect(outward.has(d), d).toBe(true);
        expect(['signal', 'ripple']).toContain(signal.dataset.kind);
        /** The glow and the core are the same dash. */
        const paths = [...signal.querySelectorAll('path')];
        expect(paths).toHaveLength(2);
        expect(paths[1]!.getAttribute('d')).toBe(d);
      }
    });
    expect(seen).toBeGreaterThan(100);
    expect(most).toBeGreaterThan(3);
    expect(most).toBeLessThanOrEqual(
      CALL_MYCELIUM_SIGNALS_PER_SPEAKER + mine.length,
    );
  });

  it('a signal travels: its dash runs from the tile to the far end and fades out there', () => {
    setReducedMotion(false);
    const { container } = render(layer((key) => (key === 'cam-3' ? 0.5 : 0)));
    let now = run(0, 40);
    const signal = shownSignals(container).find(
      (el) => el.dataset.kind === 'signal',
    )!;
    expect(signal).toBeDefined();
    const d = signal.querySelector('path')!.getAttribute('d');
    let last = Number(signal.style.strokeDashoffset);
    let travelled = 0;
    /**
     * The most a dash can move in one 16 ms frame, independent of what this signal did: the
     * quickest travel is 0.45 s and a signal's dash at most half its path (50 units), on a path
     * of 100 + dash.
     */
    const maxStride = (16 / 450) * (100 + 50);
    let fadedNearEnd = false;
    let lastOpacity = Number(signal.style.opacity);
    let steps = 0;
    /** Until this one is gone (its slot hidden or taken by another thread). */
    for (; steps < 200; steps += 1) {
      now = run(now, 1);
      if (
        !(Number(signal.style.opacity) > 0) ||
        signal.querySelector('path')!.getAttribute('d') !== d
      ) {
        break;
      }
      const at = Number(signal.style.strokeDashoffset);
      /** The offset only falls: the dash only moves away from the speaker. */
      expect(at).toBeLessThan(last);
      /** No jump: every frame moves at most one bounded stride. */
      expect(last - at).toBeLessThanOrEqual(maxStride + 0.05);
      travelled += last - at;
      const opacity = Number(signal.style.opacity);
      if (at < -80 && opacity < lastOpacity) fadedNearEnd = true;
      lastOpacity = opacity;
      last = at;
    }
    expect(steps).toBeLessThan(200);
    expect(travelled).toBeGreaterThan(30);
    /**
     * It got to the far end before it went, and never past it. Within two frames of travel: its
     * opacity is written to three decimals, so the very last sliver of the fade already reads 0.
     */
    expect(last).toBeLessThanOrEqual(-100 + 2 * maxStride + 0.5);
    expect(last).toBeGreaterThan(-101);
    /** And it faded on its last stretch, not only vanished. */
    expect(fadedNearEnd).toBe(true);
  });

  it('louder: more signals on their way', () => {
    setReducedMotion(false);
    const total = (level: number) => {
      const { container } = render(
        layer((key) => (key === 'cam-3' ? level : 0)),
      );
      let sum = 0;
      /** After the ripple of the first word is gone. */
      const from = run(0, 120);
      run(from, 400, () => {
        sum += shownSignals(container).filter(
          (el) => el.dataset.kind === 'signal',
        ).length;
      });
      cleanup();
      return sum;
    };
    const silent = total(0);
    const quiet = total(0.2);
    const loud = total(0.9);
    expect(silent).toBe(0);
    expect(quiet).toBeGreaterThan(0);
    expect(loud).toBeGreaterThan(quiet * 1.5);
  });

  it('two people talking at once each light their own threads and send their own signals', () => {
    setReducedMotion(false);
    const { container } = render(
      layer((key) => (key === 'cam-1' ? 0.9 : key === 'cam-5' ? 0.3 : 0)),
    );
    const first = new Set(threadsOf('cam-1'));
    const second = new Set(threadsOf('cam-5'));
    const starts = { first: 0, second: 0 };
    run(0, 300, () => {
      for (const signal of shownSignals(container)) {
        const start = startOf(signal);
        const a = onBorderOf('cam-1', start);
        const b = onBorderOf('cam-5', start);
        expect(a || b).toBe(true);
        if (a) starts.first += 1;
        if (b) starts.second += 1;
      }
    });
    expect(starts.first).toBeGreaterThan(0);
    expect(starts.second).toBeGreaterThan(0);
    for (const [key, value] of excitation(container)) {
      if (first.has(key)) expect(value).toBeCloseTo(1, 1);
      else if (second.has(key)) {
        expect(value).toBeCloseTo(callMyceliumThreadExcitation(0.3), 1);
      } else expect(value).toBe(0);
    }
  });

  it('the entrance lifts the edges but excites no thread and sends no signal', () => {
    setReducedMotion(false);
    const gate = createCallMyceliumIntroGate();
    gate.enter();
    const { container } = render(
      layer(() => 0, { introGate: gate, introEntry: 1 }),
    );
    let lifted = 0;
    run(0, 200, () => {
      for (const box of container.querySelectorAll<HTMLElement>(
        '[data-mycelium-edge]',
      )) {
        lifted = Math.max(
          lifted,
          Number(box.style.getPropertyValue(CALL_MYCELIUM_LEVEL_PROPERTY)),
        );
      }
      expect(container.querySelectorAll('[data-on]')).toHaveLength(0);
      expect(shownSignals(container)).toHaveLength(0);
    });
    /** The entrance really played. */
    expect(lifted).toBeGreaterThan(0.5);
  });

  it('reduced motion: the threads of the speaker are coloured, nothing travels', () => {
    setReducedMotion(true);
    const { container } = render(layer((key) => (key === 'cam-3' ? 0.9 : 0)));
    run(0, 120);
    expect(signalNodes(container)).toHaveLength(0);
    const values = excitation(container);
    const mine = threadsOf('cam-3');
    for (const thread of THREADS) {
      if (mine.includes(thread.key)) {
        expect(values.get(thread.key)).toBeCloseTo(1, 1);
      } else expect(values.get(thread.key)).toBe(0);
    }
    expect(container.querySelector('style')!.textContent).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.hypha-call-mycelium-signal,[^{}]*\{ display: none/,
    );
  });

  it('reduced motion with threads but no soft edges (tiles too small): the speaker threads still colour', () => {
    setReducedMotion(true);
    const small = {
      'cam-a': { x: 100, y: 100, w: 80, h: 50 },
      'cam-b': { x: 260, y: 100, w: 80, h: 50 },
    };
    const links = buildMyceliumNetwork(small, W, H).threads.filter(
      (thread) => thread.kind === 'link',
    );
    expect(links.length).toBeGreaterThan(0);
    const { container } = render(
      layer((key) => (key === 'cam-a' ? 0.9 : 0), { rects: small }),
    );
    expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(0);
    run(0, 120);
    const values = excitation(container);
    for (const link of links) {
      expect(values.get(link.key)).toBeGreaterThan(0.5);
    }
  });

  it('tiles too small for a soft edge: the speaker pulse still follows the measured voice', () => {
    setReducedMotion(false);
    const small = {
      'cam-a': { x: 100, y: 100, w: 80, h: 50 },
      'cam-b': { x: 260, y: 100, w: 80, h: 50 },
    };
    const pulseOpacity = (level: number) => {
      const { container, unmount } = render(
        layer((key) => (key === 'cam-a' ? level : 0), {
          rects: small,
          activeId: 'cam-a',
        }),
      );
      expect(container.querySelectorAll('[data-mycelium-edge]')).toHaveLength(
        0,
      );
      run(0, 120);
      const pulses = [
        ...container.querySelectorAll<SVGElement>('[data-mycelium-pulse]'),
      ];
      expect(pulses.length).toBeGreaterThan(0);
      const opacity = Number(pulses[0]!.style.opacity);
      unmount();
      return opacity;
    };
    const quiet = pulseOpacity(0);
    const loud = pulseOpacity(0.9);
    expect(quiet).toBeCloseTo(0.3, 2);
    expect(loud).toBeGreaterThan(0.9);
  });

  it('a new speaker or a new render keeps every thread and signal node, and no ancestor is transformed', () => {
    setReducedMotion(false);
    let talker = 'cam-1';
    const levels = (key: string) => (key === talker ? 0.8 : 0);
    const view = render(layer(levels, { activeId: 'cam-1' }));
    let now = run(0, 60);
    const before = [...excites(view.container), ...signalNodes(view.container)];
    talker = 'cam-4';
    view.rerender(layer(levels, { activeId: 'cam-4', rects: { ...RECTS } }));
    now = run(now, 200);
    const after = [...excites(view.container), ...signalNodes(view.container)];
    expect(after).toHaveLength(before.length);
    after.forEach((node, i) => expect(node).toBe(before[i]));
    const values = excitation(view.container);
    for (const key of threadsOf('cam-4')) {
      expect(values.get(key)).toBeCloseTo(1, 1);
    }
    for (const key of threadsOf('cam-1')) {
      if (!threadsOf('cam-4').includes(key)) expect(values.get(key)).toBe(0);
    }
    expect(shownSignals(view.container).length).toBeGreaterThan(0);
    for (const node of view.container.querySelectorAll<HTMLElement>(
      '[data-call-mycelium-layer], [data-call-mycelium-layer] *',
    )) {
      expect(node.hasAttribute('transform')).toBe(false);
      expect(node.hasAttribute('filter')).toBe(false);
      expect(node.style.transform ?? '').toBe('');
      expect(node.style.filter ?? '').toBe('');
    }
    expect(view.container.querySelector('style')!.textContent).not.toMatch(
      /filter:|clip-path|mask|border:/,
    );
  });

  it('all of it runs on the one loop of the layer', () => {
    setReducedMotion(false);
    render(layer((key) => (key === 'cam-3' ? 0.9 : 0)));
    expect(frames.pending()).toBe(1);
    run(0, 50);
    expect(frames.pending()).toBe(1);
    expect(frames.requested()).toBe(51);
  });
});
