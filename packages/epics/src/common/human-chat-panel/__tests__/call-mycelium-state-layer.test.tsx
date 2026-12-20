// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CallMyceliumStateLayer,
  type CallMyceliumStateTile,
} from '../call-mycelium-state-layer';
import {
  installManualFrames,
  type ManualFrames,
} from './call-mycelium-test-kit';

let frames: ManualFrames;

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

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  setReducedMotion(false);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  frames = installManualFrames();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  frames.restore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const tile = (
  key: string,
  over: Partial<CallMyceliumStateTile> = {},
): CallMyceliumStateTile => ({
  key,
  rect: { x: 10, y: 20, w: 320, h: 180 },
  mood: null,
  attentionOrder: null,
  away: false,
  emoji: [],
  ...over,
});

const layer = (tiles: CallMyceliumStateTile[]) => (
  <CallMyceliumStateLayer tiles={tiles} people={2} width={800} height={600} />
);

const boxes = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-fx]')].map(
    (el) =>
      `${el.dataset.fxTile}:${el.dataset.fx}${
        el.hasAttribute('data-leaving') ? ':leaving' : ''
      }`,
  );

/** Frames until the loop stops asking, or `limit` is reached. */
function run(from: number, count: number) {
  let now = from;
  for (let i = 0; i < count && frames.pending() > 0; i += 1) {
    now += 50;
    act(() => frames.step(now));
  }
  return now;
}

describe('CallMyceliumStateLayer (#2857)', () => {
  it('draws a box per effect, and a mood ends with its window', () => {
    const { container } = render(
      layer([
        tile('a', { mood: { kind: 'discouraged', startedAt: 10_000 } }),
        tile('b', { mood: { kind: 'tension', startedAt: 10_000 } }),
        tile('c', { attentionOrder: 1 }),
      ]),
    );
    expect(boxes(container)).toEqual([
      'a:discouraged',
      'b:tension',
      'c:attention',
    ]);
    act(() => vi.advanceTimersByTime(5000));
    expect(boxes(container)).toEqual([
      'a:discouraged:leaving',
      'b:tension:leaving',
      'c:attention',
    ]);
    act(() => vi.advanceTimersByTime(500));
    expect(boxes(container)).toEqual(['c:attention']);
  });

  it('grows the Discouraged box past its tile', () => {
    const { container } = render(
      layer([tile('a', { mood: { kind: 'discouraged', startedAt: 10_000 } })]),
    );
    const box = container.querySelector<HTMLElement>('[data-fx]')!;
    /** round(0.22 * 180) = 40 on every side. */
    expect([box.style.left, box.style.width]).toEqual(['-30px', '400px']);
  });

  it('one pulse per fresh emoji, none for an old one', () => {
    const { container } = render(
      layer([
        tile('a', {
          emoji: [
            { id: 1, emoji: '👍', at: 8_000 },
            { id: 2, emoji: '👍', at: 9_900 },
          ],
        }),
      ]),
    );
    expect(container.querySelectorAll('[data-fx-pulse]')).toHaveLength(1);
  });

  it('an effect that ends does not move the ones still running', () => {
    const hand = (key: string, attentionOrder: number) =>
      tile(key, { attentionOrder });
    const { container, rerender } = render(
      layer([hand('a', 1), hand('b', 2), hand('c', 3)]),
    );
    rerender(layer([hand('a', 1), hand('b', 2), tile('c')]));
    expect(boxes(container)).toEqual([
      'a:attention',
      'b:attention',
      'c:attention:leaving',
    ]);
  });

  it('a pulse mounted late goes on from its age, and a redraw leaves it alone', () => {
    const tiles = [tile('a', { emoji: [{ id: 1, emoji: '👍', at: 9_700 }] })];
    const { container, rerender } = render(layer(tiles));
    const delay = () =>
      container.querySelector<HTMLElement>('[data-fx-pulse]')!.style
        .animationDelay;
    expect(delay()).toBe('-300ms');
    vi.setSystemTime(10_200);
    rerender(layer([...tiles]));
    expect(delay()).toBe('-300ms');
  });

  it('one person on two devices: a pulse on each tile', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const emoji = [{ id: 1, emoji: '👍', at: 10_000 }];
    const { container } = render(
      layer([tile('laptop', { emoji }), tile('phone', { emoji })]),
    );
    expect(container.querySelectorAll('[data-fx-pulse]')).toHaveLength(2);
    expect(errors).not.toHaveBeenCalled();
  });

  it('runs no frames while nothing emits', () => {
    render(layer([tile('a', { attentionOrder: 1 })]));
    expect(frames.requested()).toBe(0);
  });

  it('the loop runs while a tile emits and stops once the air is clear', () => {
    const { rerender } = render(
      layer([tile('a', { mood: { kind: 'energized', startedAt: 10_000 } })]),
    );
    const now = run(0, 10);
    expect(frames.pending()).toBe(1);
    rerender(layer([tile('a')]));
    run(now, 200);
    expect(frames.pending()).toBe(0);
  });

  it('with reduced motion there is nothing at all', () => {
    setReducedMotion(true);
    const { container } = render(
      layer([
        tile('a', {
          attentionOrder: 1,
          emoji: [{ id: 1, emoji: '👍', at: 10_000 }],
        }),
      ]),
    );
    expect(container.innerHTML).toBe('');
  });
});
