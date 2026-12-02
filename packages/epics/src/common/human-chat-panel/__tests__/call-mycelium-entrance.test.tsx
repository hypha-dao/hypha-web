// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solveCallLayout } from '../call-layout-solver';
import {
  CALL_MYCELIUM_INTRO_ATTRIBUTE,
  CALL_MYCELIUM_LEVEL_PROPERTY,
} from '../call-mycelium-engine';
import {
  CALL_MYCELIUM_INTRO_MS,
  CALL_MYCELIUM_INTRO_SUBTLE,
  callMyceliumIntroArrivalMs,
  callMyceliumIntroLevel,
  callMyceliumIntroReach,
  createCallMyceliumIntroGate,
  createCallMyceliumIntroSession,
  type CallMyceliumIntroGate,
  type CallMyceliumIntroSession,
} from '../call-mycelium-intro';
import {
  CallMyceliumLayer,
  useCallMyceliumIntroEntry,
} from '../call-mycelium-layer';
import {
  installManualFrames,
  installManualVisibility,
  type ManualFrames,
  type ManualVisibility,
} from './call-mycelium-test-kit';

/**
 * #2597 Step E: the entrance of the mycelium layout, played by the layer's one animation loop.
 * Frames are under the test's control: the entrance starts at the first frame after it is taken.
 */

const W = 1280;
const H = 720;
const START = 5000;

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

beforeEach(() => {
  frames = installManualFrames();
  visibility = installManualVisibility();
  setReducedMotion(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  visibility.restore();
  frames.restore();
});

/** Runs frames every 16 ms from `from` (exclusive) up to `to` (inclusive, the last frame). */
function runTo(from: number, to: number): number {
  let now = from;
  while (now < to) {
    now = Math.min(to, now + 16);
    frames.step(now);
  }
  return now;
}

const playing = (container: HTMLElement) =>
  container.querySelectorAll(`[${CALL_MYCELIUM_INTRO_ATTRIBUTE}]`).length;

const levels = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-mycelium-edge]')].map(
    (box) => Number(box.style.getPropertyValue(CALL_MYCELIUM_LEVEL_PROPERTY)),
  );

const rings = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>('[data-mycelium-intro-ring]'),
];

const sparks = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>('[data-mycelium-intro-spark]'),
];

function entered(): CallMyceliumIntroGate {
  const gate = createCallMyceliumIntroGate();
  gate.enter();
  return gate;
}

function Layer(props: {
  n?: number;
  gate?: CallMyceliumIntroGate | null;
  entry?: number;
  session?: CallMyceliumIntroSession | null;
  levels?: (key: string) => number | null;
  rects?: ReturnType<typeof rectsFor>;
}) {
  return (
    <CallMyceliumLayer
      rects={props.rects ?? rectsFor(props.n ?? 7)}
      width={W}
      height={H}
      introGate={props.gate}
      introEntry={props.entry ?? 1}
      introSession={props.session}
      levels={props.levels}
    />
  );
}

describe('mycelium entrance in the layer', () => {
  it('plays once from the first frame: hidden before, a wave, lit threads and glints during, nothing left after', () => {
    const session = createCallMyceliumIntroSession();
    const { container } = render(<Layer gate={entered()} session={session} />);
    /** Counted when its first frame is drawn, not when it is queued. */
    expect(session.count).toBe(0);
    /** Rendered, not displayed, until the loop starts it. */
    expect(
      container.querySelectorAll('[data-mycelium-intro-root]'),
    ).toHaveLength(2);
    expect(playing(container)).toBe(0);
    expect(rings(container)).toHaveLength(1);
    expect(sparks(container).length).toBeGreaterThan(3);

    frames.step(START);
    expect(playing(container)).toBe(2);
    expect(session.count).toBe(1);
    let now = runTo(START, START + 250);
    const ring = rings(container)[0]!;
    expect(Number(ring.style.opacity)).toBeGreaterThan(0.4);
    expect(ring.style.transform).toMatch(/^scale\(0\.\d+\)$/);
    /** It is drawn after every rim and every tile's light: no rim cuts it. */
    const edges = container.querySelector('[data-call-mycelium-edges]')!;
    expect(edges.lastElementChild!.contains(ring)).toBe(true);
    const gradient = container.querySelector('[data-mycelium-intro-gradient]')!;
    const radiusAt250 = Number(gradient.getAttribute('r'));
    expect(radiusAt250).toBeGreaterThan(100);
    expect(radiusAt250).toBeLessThan(Math.hypot(W, H) / 2);
    const threads = container.querySelector<SVGElement>(
      '[data-mycelium-intro-threads]',
    )!;
    expect(Number(threads.style.opacity)).toBeCloseTo(1, 2);
    expect(threads.querySelectorAll('path').length).toBe(
      container.querySelectorAll('[data-mycelium-thread]').length,
    );

    /** Every glint flashes at some point, none before the wave is there. */
    const flashed = new Set<HTMLElement>();
    while (now < START + 1500) {
      now = runTo(now, now + 16);
      for (const spark of sparks(container)) {
        if (Number(spark.style.opacity) > 0.5) flashed.add(spark);
      }
    }
    expect(flashed.size).toBe(sparks(container).length);
    expect(Number(gradient.getAttribute('r'))).toBeGreaterThan(radiusAt250);

    now = runTo(now, START + CALL_MYCELIUM_INTRO_MS + 16);
    expect(playing(container)).toBe(0);
    for (const el of [...rings(container), ...sparks(container), threads]) {
      expect(Number(el.style.opacity)).toBe(0);
    }
    /** Over: later frames write nothing of it (the loop goes on for the voices). */
    const frozen = ring.style.transform;
    gradient.setAttribute('r', '7');
    runTo(now, now + 400);
    expect(playing(container)).toBe(0);
    expect(ring.style.transform).toBe(frozen);
    expect(gradient.getAttribute('r')).toBe('7');
    expect(levels(container).every((level) => level === 0)).toBe(true);
    expect(frames.pending()).toBe(1);
  });

  it('every pulse starts high when the wave reaches the tile (the centre first) and settles to the real voice', () => {
    const rects = rectsFor(7);
    const keys = Object.keys(rects).sort();
    const reach = keys.map((key) => {
      const r = rects[key]!;
      return callMyceliumIntroReach(r.x + r.w / 2, r.y + r.h / 2, W, H);
    });
    /** One person is really talking, steadily. */
    const talker = keys[2]!;
    const { container } = render(
      <Layer gate={entered()} levels={(key) => (key === talker ? 0.4 : 0)} />,
    );
    frames.step(START);
    let now = START;
    const peak = keys.map(() => 0);
    const firstLit = keys.map(() => Infinity);
    while (now < START + CALL_MYCELIUM_INTRO_MS + 400) {
      now = runTo(now, now + 16);
      const t = now - START;
      levels(container).forEach((level, i) => {
        peak[i] = Math.max(peak[i]!, level);
        if (keys[i] !== talker && level > 0.05) {
          firstLit[i] = Math.min(firstLit[i]!, t);
        }
        /** Never under the real voice, never under the entrance's own curve. */
        if (keys[i] !== talker) {
          expect(level).toBeCloseTo(callMyceliumIntroLevel(t, reach[i]!, 1), 1);
        }
      });
    }
    keys.forEach((key, i) => {
      expect(peak[i], key).toBeGreaterThan(0.85);
      if (key === talker) return;
      const arrival = callMyceliumIntroArrivalMs(reach[i]!);
      expect(firstLit[i]).toBeGreaterThanOrEqual(arrival);
      expect(firstLit[i]).toBeLessThan(arrival + 80);
    });
    /** The nearest tile to the centre lights before the farthest. */
    const quiet = keys.map((_, i) => i).filter((i) => keys[i] !== talker);
    const nearest = quiet.reduce((a, b) => (reach[a]! <= reach[b]! ? a : b));
    const farthest = quiet.reduce((a, b) => (reach[a]! >= reach[b]! ? a : b));
    expect(firstLit[nearest]!).toBeLessThan(firstLit[farthest]!);
    /** Afterwards: the voices only. */
    const settled = levels(container);
    keys.forEach((key, i) => {
      expect(settled[i]).toBeCloseTo(key === talker ? 0.4 : 0, 2);
    });
  });

  it('the wave makes each tile send a wave of its own as it arrives', () => {
    const { container } = render(<Layer gate={entered()} />);
    frames.step(START);
    runTo(START, START + 900);
    for (const box of container.querySelectorAll('[data-mycelium-edge]')) {
      const alive = [
        ...box.querySelectorAll<HTMLElement>('[data-mycelium-wave]'),
      ].filter((wave) => Number(wave.style.opacity) > 0);
      expect(alive.length).toBeGreaterThan(0);
    }
  });

  it('no gate (another layout never mounts the layer; a layer without a stage has none): no entrance', () => {
    const { container } = render(<Layer gate={null} />);
    runTo(START, START + 600);
    expect(playing(container)).toBe(0);
    expect(levels(container).every((level) => level === 0)).toBe(true);
    const closed = createCallMyceliumIntroGate();
    const again = render(<Layer gate={closed} />);
    runTo(START + 600, START + 1200);
    expect(playing(again.container)).toBe(0);
  });

  it('full once per call: later entries of the same call are the quiet one, a new call is full again', () => {
    const gate = createCallMyceliumIntroGate();
    const call = createCallMyceliumIntroSession();
    gate.enter();
    const view = render(<Layer gate={gate} entry={1} session={call} />);
    const peakOver = (from: number) => {
      let peak = 0;
      let glints = 0;
      let ring = 0;
      let now = from;
      frames.step(now);
      while (now < from + CALL_MYCELIUM_INTRO_MS + 100) {
        now = runTo(now, now + 16);
        peak = Math.max(peak, ...levels(view.container));
        ring = Math.max(ring, Number(rings(view.container)[0]!.style.opacity));
        glints += sparks(view.container).filter(
          (spark) => Number(spark.style.opacity) > 0,
        ).length;
      }
      return { peak, glints, ring, now };
    };
    const first = peakOver(START);
    expect(first.peak).toBeGreaterThan(0.9);
    expect(first.glints).toBeGreaterThan(0);

    /** A re-render without a new entry: nothing. */
    view.rerender(<Layer gate={gate} entry={1} session={call} />);
    const idle = peakOver(first.now);
    expect(idle.peak).toBe(0);
    expect(call.count).toBe(1);

    /** Dock, then large again: the quiet one, no glints. */
    gate.enter();
    view.rerender(<Layer gate={gate} entry={2} session={call} />);
    const second = peakOver(idle.now);
    expect(second.peak).toBeGreaterThan(0.2);
    expect(second.peak).toBeLessThanOrEqual(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(second.ring).toBeLessThan(first.ring * 0.35);
    expect(second.ring).toBeGreaterThan(0);
    expect(second.glints).toBe(0);
    expect(call.count).toBe(2);

    /** Left and joined again: a new session, the full entrance. */
    gate.enter();
    const rejoined = createCallMyceliumIntroSession();
    view.rerender(<Layer gate={gate} entry={3} session={rejoined} />);
    const third = peakOver(second.now);
    expect(third.peak).toBeGreaterThan(0.9);
    expect(third.glints).toBeGreaterThan(0);
    expect(rejoined.count).toBe(1);
    expect(call.count).toBe(2);
  });

  it('an entrance that never drew a frame (hidden tab, then the network left) is not counted: the next one is full', () => {
    const gate = createCallMyceliumIntroGate();
    const call = createCallMyceliumIntroSession();
    gate.enter();
    const view = render(<Layer gate={gate} entry={1} session={call} />);
    /** No frame runs (the tab is hidden), and a share removes the network. */
    view.unmount();
    expect(call.count).toBe(0);
    gate.enter();
    const again = render(<Layer gate={gate} entry={2} session={call} />);
    frames.step(START);
    let peak = 0;
    let now = START;
    while (now < START + CALL_MYCELIUM_INTRO_MS) {
      now = runTo(now, now + 16);
      peak = Math.max(peak, ...levels(again.container));
    }
    expect(call.count).toBe(1);
    expect(peak).toBeGreaterThan(0.9);
  });

  it('a queued entrance whose drawing goes (threads only, no soft edges) is cancelled, not counted; the next one is full', () => {
    const gate = createCallMyceliumIntroGate();
    const call = createCallMyceliumIntroSession();
    gate.enter();
    const view = render(<Layer gate={gate} entry={1} session={call} />);
    /** No frame yet (hidden tab); then the tiles shrink below a soft edge: threads stay. */
    const small = {
      'cam-0': { x: 100, y: 100, w: 80, h: 50, visible: true, role: 'main' },
      'cam-1': { x: 260, y: 100, w: 80, h: 50, visible: true, role: 'main' },
    } as unknown as ReturnType<typeof rectsFor>;
    view.rerender(<Layer gate={gate} entry={1} session={call} rects={small} />);
    expect(
      view.container.querySelectorAll('[data-mycelium-edge]'),
    ).toHaveLength(0);
    expect(
      view.container.querySelector('[data-call-mycelium-layer]'),
    ).not.toBeNull();
    let now = runTo(START, START + 600);
    expect(call.count).toBe(0);
    expect(playing(view.container)).toBe(0);

    /** Large again, a new entry: the full entrance, counted once it draws. */
    gate.enter();
    view.rerender(<Layer gate={gate} entry={2} session={call} />);
    let peak = 0;
    const from = now;
    while (now < from + CALL_MYCELIUM_INTRO_MS) {
      now = runTo(now, now + 16);
      peak = Math.max(peak, ...levels(view.container));
    }
    expect(call.count).toBe(1);
    expect(peak).toBeGreaterThan(0.9);
  });

  it('two entries in a row (maximize, then full screen a moment later) are one entrance, not a restart', () => {
    const gate = createCallMyceliumIntroGate();
    const call = createCallMyceliumIntroSession();
    gate.enter();
    const view = render(<Layer gate={gate} entry={1} session={call} />);
    frames.step(START);
    const now = runTo(START, START + 300);
    gate.enter();
    view.rerender(<Layer gate={gate} entry={2} session={call} />);
    runTo(now, now + 16);
    expect(call.count).toBe(1);
    /** Still the full one, 316 ms in. */
    expect(Math.max(...levels(view.container))).toBeGreaterThan(0.5);
    expect(gate.take()).toBe(false);
  });

  it('reduced motion: nothing is rendered for it, nothing plays, the call keeps its full entrance', () => {
    setReducedMotion(true);
    const gate = entered();
    const call = createCallMyceliumIntroSession();
    const { container } = render(<Layer gate={gate} session={call} />);
    expect(container.querySelector('[data-mycelium-intro-root]')).toBeNull();
    expect(container.querySelector('[data-mycelium-intro-ring]')).toBeNull();
    expect(container.querySelector('[data-mycelium-intro-spark]')).toBeNull();
    runTo(START, START + 600);
    expect(playing(container)).toBe(0);
    expect(levels(container).every((level) => level === 0)).toBe(true);
    expect(call.count).toBe(0);
  });

  it('nothing with children is transformed, filtered, masked or clipped while it plays', () => {
    const { container } = render(<Layer gate={entered()} />);
    frames.step(START);
    runTo(START, START + 400);
    expect(playing(container)).toBe(2);
    let transformed = 0;
    for (const node of container.querySelectorAll<HTMLElement>('*')) {
      const style = node.style;
      expect(style?.filter ?? '').toBe('');
      expect(style?.clipPath ?? '').toBe('');
      expect(node.hasAttribute('transform')).toBe(false);
      if (style?.transform) {
        transformed += 1;
        expect(node.childElementCount).toBe(0);
      }
    }
    expect(transformed).toBeGreaterThan(2);
  });
});

describe('useCallMyceliumIntroEntry (the stage side)', () => {
  let seen: ReturnType<typeof useCallMyceliumIntroEntry>;
  function Probe({ large, call }: { large: boolean; call: object | null }) {
    const ref = useRef<HTMLDivElement | null>(null);
    seen = useCallMyceliumIntroEntry(ref, large, call);
    return <div ref={ref} />;
  }

  function setFullscreen(element: Element | null) {
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => element,
    });
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
  }

  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).fullscreenElement;
  });

  it('opens the gate on entering a large view and on going full screen; closed in the compact windows', () => {
    const call = {};
    const view = render(<Probe large={false} call={call} />);
    expect(seen.gate.take()).toBe(false);
    expect(seen.entry).toBe(0);

    view.rerender(<Probe large call={call} />);
    expect(seen.entry).toBe(1);
    expect(seen.gate.take()).toBe(true);
    expect(seen.gate.take()).toBe(false);

    setFullscreen(document.body);
    expect(seen.entry).toBe(2);
    expect(seen.gate.take()).toBe(true);
    /** Leaving full screen is not an entry. */
    setFullscreen(null);
    expect(seen.entry).toBe(2);
    expect(seen.gate.take()).toBe(false);

    /** Back to the dock with an entrance still pending: it is dropped. */
    setFullscreen(document.body);
    view.rerender(<Probe large={false} call={call} />);
    expect(seen.gate.take()).toBe(false);
    /** The dock does not listen any more. */
    setFullscreen(document.body);
    expect(seen.gate.take()).toBe(false);

    view.rerender(<Probe large call={call} />);
    expect(seen.gate.take()).toBe(true);
  });

  it('the session belongs to the joined call: kept across windows and remounts, new for a new join', () => {
    const call = {};
    const view = render(<Probe large call={call} />);
    const session = seen.session;
    view.rerender(<Probe large={false} call={call} />);
    expect(seen.session).toBe(session);
    view.unmount();
    const again = render(<Probe large call={call} />);
    expect(seen.session).toBe(session);
    again.rerender(<Probe large call={{}} />);
    expect(seen.session).not.toBe(session);
    expect(seen.session.count).toBe(0);
    /** No call object: the stage's own, which a new stage starts afresh. */
    again.rerender(<Probe large call={null} />);
    const own = seen.session;
    expect(own).not.toBe(session);
    again.rerender(<Probe large={false} call={null} />);
    expect(seen.session).toBe(own);
    again.unmount();
    render(<Probe large call={null} />);
    expect(seen.session).not.toBe(own);
  });
});
