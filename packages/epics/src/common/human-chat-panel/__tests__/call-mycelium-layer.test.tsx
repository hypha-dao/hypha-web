// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { solveCallLayout } from '../call-layout-solver';
import { CallMyceliumLayer } from '../call-mycelium-layer';

/** #2597 Step E: the threads behind the tiles of the mycelium layout. */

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

function threadPaths(container: HTMLElement): string[] {
  return [...container.querySelectorAll('path.hypha-call-mycelium-thread')].map(
    (node) => node.getAttribute('d') ?? '',
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CallMyceliumLayer', () => {
  it('renders nothing without tiles, with only hidden tiles, or without a size', () => {
    setReducedMotion(false);
    const empty = render(<CallMyceliumLayer rects={{}} width={W} height={H} />);
    expect(empty.container.firstChild).toBeNull();

    const hidden = render(
      <CallMyceliumLayer
        rects={{ a: { x: 8, y: 8, w: 160, h: 90, visible: false } }}
        width={W}
        height={H}
      />,
    );
    expect(hidden.container.firstChild).toBeNull();

    const unsized = render(
      <CallMyceliumLayer rects={rectsFor(4)} width={0} height={0} />,
    );
    expect(unsized.container.firstChild).toBeNull();
  });

  it('is two decorative layers, threads behind the tiles and soft edges over them: hidden from assistive tech, no pointer events, no transform, no filter on either', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer rects={rectsFor(7)} width={W} height={H} />,
    );
    expect(container.children).toHaveLength(2);
    const [threads, edges] = [...container.children] as [
      SVGSVGElement,
      HTMLElement,
    ];
    expect(threads.hasAttribute('data-call-mycelium-layer')).toBe(true);
    expect(edges.hasAttribute('data-call-mycelium-edges')).toBe(true);
    expect(threads.tagName.toLowerCase()).toBe('svg');
    expect(edges.tagName.toLowerCase()).toBe('div');
    /** The threads keep the tiles' own stacking level (they come first in the DOM)... */
    expect(threads.style.zIndex).toBe('');
    /** ...the edges sit over the picture, under the badges (z 9, later in the DOM). */
    expect(edges.style.zIndex).toBe('9');
    expect(threads.getAttribute('focusable')).toBe('false');
    expect(threads.getAttribute('width')).toBe(String(W));
    expect(threads.getAttribute('height')).toBe(String(H));
    expect(edges.style.width).toBe(`${W}px`);
    expect(edges.style.height).toBe(`${H}px`);
    for (const layer of [threads, edges]) {
      expect(layer.getAttribute('aria-hidden')).toBe('true');
      expect(layer.style.pointerEvents).toBe('none');
      /** The layers themselves, and everything with children, stay untransformed. */
      for (const node of [layer, ...layer.querySelectorAll('*')]) {
        expect(node.hasAttribute('transform')).toBe(false);
        expect(node.hasAttribute('filter')).toBe(false);
        expect(node.hasAttribute('clip-path')).toBe(false);
        const style = (node as HTMLElement).style;
        expect(style?.filter ?? '').toBe('');
        if (node.childElementCount > 0) {
          expect(style?.transform ?? '').toBe('');
        }
      }
    }
    expect(threadPaths(container).length).toBeGreaterThan(7);
    expect(container.querySelector('style')!.textContent).not.toMatch(
      /filter:|clip-path|mask/,
    );
    expect(container.querySelector('video')).toBeNull();
  });

  it('nobody speaking: no thread is live and no pulse runs', () => {
    setReducedMotion(false);
    const { container } = render(
      <CallMyceliumLayer rects={rectsFor(7)} width={W} height={H} />,
    );
    expect(container.querySelectorAll('[data-live]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-mycelium-pulse]')).toHaveLength(0);
  });

  it('the speaker lights only their own threads and a pulse runs out along each', () => {
    setReducedMotion(false);
    const rects = rectsFor(7);
    const { container } = render(
      <CallMyceliumLayer rects={rects} width={W} height={H} activeId="cam-3" />,
    );
    const live = container.querySelectorAll('g[data-live]');
    const all = container.querySelectorAll('g[data-mycelium-thread]');
    expect(live.length).toBeGreaterThan(0);
    expect(live.length).toBeLessThan(all.length);
    const pulses = [...container.querySelectorAll('[data-mycelium-pulse]')];
    expect(pulses).toHaveLength(live.length);

    /** Every pulse starts on the edge of the speaker's tile (it travels outwards). */
    const r = rects['cam-3']!;
    for (const pulse of pulses) {
      const match = /^M(-?[\d.]+) (-?[\d.]+)/.exec(
        pulse.getAttribute('d') ?? '',
      )!;
      const x = Number(match[1]);
      const y = Number(match[2]);
      const onEdge =
        x >= r.x - 1 &&
        x <= r.x + r.w + 1 &&
        y >= r.y - 1 &&
        y <= r.y + r.h + 1 &&
        (Math.abs(x - r.x) <= 1 ||
          Math.abs(x - (r.x + r.w)) <= 1 ||
          Math.abs(y - r.y) <= 1 ||
          Math.abs(y - (r.y + r.h)) <= 1);
      expect(onEdge).toBe(true);
    }
  });

  it('a speaker change keeps every thread where it is, in the same DOM nodes', () => {
    setReducedMotion(false);
    const rects = rectsFor(9);
    const view = render(
      <CallMyceliumLayer rects={rects} width={W} height={H} activeId="cam-1" />,
    );
    const before = threadPaths(view.container);
    const nodes = [
      ...view.container.querySelectorAll('path.hypha-call-mycelium-thread'),
    ];
    /** The stage hands a new object with the same rectangles on every render. */
    view.rerender(
      <CallMyceliumLayer
        rects={{ ...rects }}
        width={W}
        height={H}
        activeId="cam-6"
      />,
    );
    expect(threadPaths(view.container)).toEqual(before);
    const after = [
      ...view.container.querySelectorAll('path.hypha-call-mycelium-thread'),
    ];
    expect(after).toHaveLength(nodes.length);
    after.forEach((node, i) => expect(node).toBe(nodes[i]));
    expect(
      view.container.querySelectorAll('[data-mycelium-pulse]').length,
    ).toBeGreaterThan(0);
  });

  it('a join keeps the thread nodes of the people already there (only new threads grow)', () => {
    setReducedMotion(false);
    const view = render(
      <CallMyceliumLayer rects={rectsFor(2)} width={W} height={H} />,
    );
    const link = view.container.querySelector(
      'g[data-mycelium-thread="link"] path',
    );
    expect(link).not.toBeNull();
    view.rerender(
      <CallMyceliumLayer rects={rectsFor(3)} width={W} height={H} />,
    );
    const links = [
      ...view.container.querySelectorAll('g[data-mycelium-thread="link"] path'),
    ];
    expect(links).toContain(link);
    expect(links.length).toBeGreaterThan(1);
  });

  it('reduced motion: the same static threads, the speaker still marked, no pulse rendered', () => {
    setReducedMotion(false);
    const rects = rectsFor(7);
    const moving = render(
      <CallMyceliumLayer rects={rects} width={W} height={H} activeId="cam-3" />,
    );
    const paths = threadPaths(moving.container);
    cleanup();

    setReducedMotion(true);
    const { container } = render(
      <CallMyceliumLayer rects={rects} width={W} height={H} activeId="cam-3" />,
    );
    const svg = container.querySelector('svg')!;
    expect(svg.hasAttribute('data-reduced-motion')).toBe(true);
    expect(threadPaths(container)).toEqual(paths);
    expect(container.querySelectorAll('g[data-live]').length).toBeGreaterThan(
      0,
    );
    expect(container.querySelectorAll('[data-mycelium-pulse]')).toHaveLength(0);
    /** The stylesheet also stops every animation for the same preference. */
    expect(container.querySelector('style')!.textContent).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[^}]*\{[^}]*animation: none/,
    );
  });
});
