// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MockLink, translate } from './home-test-utils';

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

import { HomeLoadMoreList, HomeRow } from '../home-ui';

const rows = (count: number) =>
  Array.from({ length: count }, (_, index) => `row-${index + 1}`);

function renderList(
  items: string[],
  props: { initial?: number; step?: number; resetKey?: string } = {},
) {
  return render(
    <HomeLoadMoreList
      items={items}
      itemKey={(item) => item}
      label="Rows"
      renderItem={(item) => <p data-testid="row">{item}</p>}
      {...props}
    />,
  );
}

const shownRows = () =>
  screen.getAllByTestId('row').map((row) => row.textContent);

describe('HomeLoadMoreList', () => {
  afterEach(cleanup);

  it('shows a short list whole, with no footer', () => {
    renderList(rows(3));
    expect(shownRows()).toEqual(['row-1', 'row-2', 'row-3']);
    expect(screen.queryByTestId('home-load-more-count')).toBeNull();
    expect(screen.queryByTestId('home-load-more')).toBeNull();
  });

  it('shows three whole rows of a longer list and says how many there are', () => {
    renderList(rows(5));
    expect(shownRows()).toEqual(['row-1', 'row-2', 'row-3']);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":3,"total":5}',
    );
    expect(screen.getByTestId('home-load-more').textContent).toBe(
      'loadMore:{"count":2}',
    );
  });

  it('adds the rest on LOAD MORE, then offers to show less', () => {
    renderList(rows(5));
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(shownRows()).toHaveLength(5);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":5,"total":5}',
    );
    expect(screen.queryByTestId('home-load-more')).toBeNull();
    fireEvent.click(screen.getByTestId('home-show-less'));
    expect(shownRows()).toHaveLength(3);
  });

  it('adds at most ten rows a press', () => {
    renderList(rows(30));
    expect(screen.getByTestId('home-load-more').textContent).toBe(
      'loadMore:{"count":10}',
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(shownRows()).toHaveLength(13);
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(shownRows()).toHaveLength(23);
    expect(screen.getByTestId('home-load-more').textContent).toBe(
      'loadMore:{"count":7}',
    );
  });

  it('honours its own first page and step', () => {
    renderList(rows(6), { initial: 2, step: 3 });
    expect(shownRows()).toHaveLength(2);
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(shownRows()).toHaveLength(5);
  });

  it('starts over when the filter changes', () => {
    const view = renderList(rows(8), { resetKey: 'all' });
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(shownRows()).toHaveLength(8);
    view.rerender(
      <HomeLoadMoreList
        items={rows(6)}
        itemKey={(item) => item}
        label="Rows"
        resetKey="mentions"
        renderItem={(item) => <p data-testid="row">{item}</p>}
      />,
    );
    expect(shownRows()).toHaveLength(3);
  });

  it('keeps the rows on screen when polling shortens the list', () => {
    const view = renderList(rows(8));
    fireEvent.click(screen.getByTestId('home-load-more'));
    view.rerender(
      <HomeLoadMoreList
        items={rows(2)}
        itemKey={(item) => item}
        label="Rows"
        renderItem={(item) => <p data-testid="row">{item}</p>}
      />,
    );
    expect(shownRows()).toEqual(['row-1', 'row-2']);
    expect(screen.queryByTestId('home-load-more-count')).toBeNull();
  });

  it('names the list and never clips it in a scroll box', () => {
    renderList(rows(5));
    const list = screen.getByRole('list', { name: 'Rows' });
    expect(list.className).not.toContain('overflow');
    expect(list.getAttribute('style')).toBeNull();
  });
});

describe('HomeRow', () => {
  afterEach(cleanup);

  it('is one link with nothing clickable inside it', () => {
    render(
      <HomeRow slot="main" href="/en/somewhere" newTab testId="row">
        <span>Title</span>
      </HomeRow>,
    );
    const row = screen.getByTestId('row');
    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe('/en/somewhere');
    expect(row.getAttribute('target')).toBe('_blank');
    expect(row.className).toContain('craft-card-interactive');
    expect(row.querySelector('a, button')).toBeNull();
  });

  it('is one button when it opens something on the page, and marks the open one', () => {
    const onClick = vi.fn();
    const view = render(
      <HomeRow slot="rail" onClick={onClick} testId="row" label="Open it">
        <span>Title</span>
      </HomeRow>,
    );
    const row = screen.getByTestId('row');
    expect(row.tagName).toBe('BUTTON');
    expect(row.getAttribute('aria-label')).toBe('Open it');
    expect(row.getAttribute('data-selected')).toBeNull();
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
    view.rerender(
      <HomeRow slot="rail" onClick={onClick} testId="row" selected>
        <span>Title</span>
      </HomeRow>,
    );
    expect(screen.getByTestId('row').getAttribute('data-selected')).toBe(
      'true',
    );
  });
});
