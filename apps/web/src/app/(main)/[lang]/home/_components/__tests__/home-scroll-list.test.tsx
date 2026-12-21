// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/epics', () => ({
  resolveSpaceDisplayLogoUrl: () => null,
}));
vi.mock('@hypha-platform/ui', () => ({}));

import { HomeScrollList, homeScrollViewportHeight } from '../home-ui';

const CARD = 159;
const GAP = 8;

function cards(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    top: index * (CARD + GAP),
    height: CARD,
  }));
}

describe('homeScrollViewportHeight', () => {
  it('fits three whole cards and a peek of the fourth', () => {
    expect(homeScrollViewportHeight(cards(5), 3, 48)).toBe(
      2 * (CARD + GAP) + CARD + 48,
    );
  });

  it('leaves a list with no more rows than that at its full height', () => {
    expect(homeScrollViewportHeight(cards(3), 3, 48)).toBeNull();
    expect(homeScrollViewportHeight([], 3, 48)).toBeNull();
  });

  it('follows rows of different heights', () => {
    const rows = [
      { top: 0, height: 140 },
      { top: 148, height: 180 },
      { top: 336, height: 159 },
      { top: 503, height: 159 },
    ];
    expect(homeScrollViewportHeight(rows, 3, 48)).toBe(336 + 159 + 48);
  });
});

describe('HomeScrollList with visibleItems', () => {
  const descriptors = {
    offsetTop: Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetTop',
    ),
    offsetHeight: Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetHeight',
    ),
  };

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get(this: HTMLElement) {
        return Number(this.dataset.top ?? 0);
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return Number(this.dataset.height ?? 0);
      },
    });
  });
  afterAll(() => {
    Object.defineProperty(
      HTMLElement.prototype,
      'offsetTop',
      descriptors.offsetTop!,
    );
    Object.defineProperty(
      HTMLElement.prototype,
      'offsetHeight',
      descriptors.offsetHeight!,
    );
  });
  afterEach(cleanup);

  function renderList(count: number) {
    render(
      <HomeScrollList maxHeight={999} visibleItems={3} label="signals">
        <div>
          {cards(count).map((card, index) => (
            <article
              key={index}
              data-top={card.top}
              data-height={card.height}
            />
          ))}
        </div>
      </HomeScrollList>,
    );
    return screen.getByRole('region', { name: 'signals' });
  }

  it('sizes the viewport to the rendered rows', () => {
    expect(renderList(5).style.maxHeight).toBe(
      `${2 * (CARD + GAP) + CARD + 48}px`,
    );
  });

  it('re-measures when polling swaps in a taller row', async () => {
    const list = (rows: Array<{ id: string; height: number }>) => {
      let top = 0;
      return (
        <HomeScrollList maxHeight={999} visibleItems={3} label="signals">
          <div>
            {rows.map((row) => {
              const card = (
                <article key={row.id} data-top={top} data-height={row.height} />
              );
              top += row.height + GAP;
              return card;
            })}
          </div>
        </HomeScrollList>
      );
    };
    const before = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
      id,
      height: CARD,
    }));
    const { rerender } = render(list(before));
    const region = screen.getByRole('region', { name: 'signals' });
    expect(region.style.maxHeight).toBe(`${2 * (CARD + GAP) + CARD + 48}px`);

    rerender(list([{ id: 'new', height: 200 }, ...before.slice(0, 4)]));
    await waitFor(() =>
      expect(region.style.maxHeight).toBe(
        `${200 + GAP + CARD + GAP + CARD + 48}px`,
      ),
    );
  });

  it('keeps the fallback height when every row already fits', () => {
    expect(renderList(3).style.maxHeight).toBe('999px');
  });
});
