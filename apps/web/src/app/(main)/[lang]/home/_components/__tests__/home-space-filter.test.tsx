// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MockLink, homeSpace, translate } from './home-test-utils';

vi.mock('next-intl', () => ({ useTranslations: () => translate }));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);

import {
  HOME_SPACE_TILES,
  HomeSpaceFilter,
  splitHomeSpaceTiles,
} from '../home-space-filter';
import { homeFitsTwoColumns } from '../use-home-columns';

const spaces = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    homeSpace({
      id: 500 + index,
      slug: `space-${index + 1}`,
      title: `Space ${String(index + 1).padStart(2, '0')}`,
      lastActivityAt: null,
    }),
  );

function Harness({ count }: { count: number }) {
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  return (
    <>
      <HomeSpaceFilter
        lang="en"
        spaces={spaces(count)}
        selected={selected}
        onChange={setSelected}
      />
      <output data-testid="selected">{[...selected].sort().join(',')}</output>
    </>
  );
}

const tile = (slug: string) =>
  screen
    .getAllByTestId('home-space-tile')
    .find((item) => item.getAttribute('data-space') === slug)!;
const selected = () => screen.getByTestId('selected').textContent;

describe('splitHomeSpaceTiles', () => {
  const ordered = spaces(10);

  it('gives the first seven a tile and puts the rest under more', () => {
    const split = splitHomeSpaceTiles(ordered, new Set());
    expect(split.tiles.map((space) => space.slug)).toEqual(
      ordered.slice(0, HOME_SPACE_TILES).map((space) => space.slug),
    );
    expect(split.more.map((space) => space.slug)).toEqual([
      'space-8',
      'space-9',
      'space-10',
    ]);
  });

  it('always gives a chosen space a tile', () => {
    const split = splitHomeSpaceTiles(ordered, new Set(['space-9']));
    expect(split.tiles.map((space) => space.slug)).toContain('space-9');
    expect(split.more.map((space) => space.slug)).toEqual([
      'space-8',
      'space-10',
    ]);
  });

  it('has nothing under more when every space fits', () => {
    expect(splitHomeSpaceTiles(spaces(3), new Set()).more).toEqual([]);
  });
});

describe('HomeSpaceFilter', () => {
  afterEach(cleanup);

  it('starts on All spaces with one tile per space', () => {
    render(<Harness count={3} />);
    const all = screen.getByTestId('home-space-filter-all');
    expect(all.textContent).toBe('allSpacesCount:{"count":3}');
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId('home-space-tile')).toHaveLength(3);
    expect(tile('space-1').getAttribute('aria-label')).toBe(
      'filterSpace:{"space":"Space 01"}',
    );
    expect(tile('space-1').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('home-space-filter-more')).toBeNull();
    expect(screen.queryByTestId('home-space-filter-chosen')).toBeNull();
  });

  it('filters by one or more spaces and clears with All spaces', () => {
    render(<Harness count={3} />);
    fireEvent.click(tile('space-2'));
    expect(selected()).toBe('space-2');
    expect(tile('space-2').getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByTestId('home-space-filter-all').getAttribute('aria-pressed'),
    ).toBe('false');
    fireEvent.click(tile('space-3'));
    expect(selected()).toBe('space-2,space-3');
    fireEvent.click(tile('space-2'));
    expect(selected()).toBe('space-3');
    fireEvent.click(screen.getByTestId('home-space-filter-all'));
    expect(selected()).toBe('');
  });

  it('names a tile on hover and links to the space', () => {
    render(<Harness count={2} />);
    const tips = screen.getAllByRole('tooltip');
    expect(tips[0]?.textContent).toContain('Space 01');
    expect(
      within(tips[0]!)
        .getByRole('link', { name: 'goToSpace' })
        .getAttribute('href'),
    ).toBe('/en/dho/space-1/overview');
  });

  it('lists a chosen space under the row with GO TO SPACE, for touch', () => {
    render(<Harness count={2} />);
    fireEvent.click(tile('space-2'));
    const chosen = screen.getByTestId('home-space-filter-chosen');
    expect(chosen.textContent).toContain('Space 02');
    expect(
      within(chosen)
        .getByRole('link', { name: 'goToSpace' })
        .getAttribute('href'),
    ).toBe('/en/dho/space-2/overview');
    fireEvent.click(
      within(chosen).getByRole('button', {
        name: 'removeSpaceFilter:{"space":"Space 02"}',
      }),
    );
    expect(selected()).toBe('');
  });

  it('keeps the spaces past seven under +N and gives a chosen one a tile', () => {
    render(<Harness count={10} />);
    expect(screen.getAllByTestId('home-space-tile')).toHaveLength(7);
    const more = screen.getByTestId('home-space-filter-more');
    expect(more.textContent).toBe('+3');
    expect(more.getAttribute('aria-label')).toBe('moreSpaces:{"count":3}');
    const options = screen.getAllByTestId('home-space-more-option');
    expect(options.map((option) => option.getAttribute('data-space'))).toEqual([
      'space-8',
      'space-9',
      'space-10',
    ]);
    fireEvent.click(options[1]!);
    expect(selected()).toBe('space-9');
    expect(screen.getAllByTestId('home-space-tile')).toHaveLength(8);
    expect(tile('space-9').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('home-space-filter-more').textContent).toBe('+2');
  });
});

describe('homeFitsTwoColumns', () => {
  it('needs a column wide enough for the rail', () => {
    expect(homeFitsTwoColumns(1200)).toBe(true);
    expect(homeFitsTwoColumns(820)).toBe(true);
    expect(homeFitsTwoColumns(819)).toBe(false);
    expect(homeFitsTwoColumns(400)).toBe(false);
  });

  it('assumes it fits until the column was measured', () => {
    expect(homeFitsTwoColumns(null)).toBe(true);
    expect(homeFitsTwoColumns(0)).toBe(true);
  });
});
