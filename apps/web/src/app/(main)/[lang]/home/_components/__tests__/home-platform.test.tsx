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
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import type { MemberHomePlatformItem } from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homePlatformCall,
  homePlatformSignal,
  translate,
} from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({
    relativeTime: () => '6h ago',
    dateTime: (date: Date) => `at:${date.toISOString().slice(0, 16)}`,
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);

import { HomePlatformWidget } from '../home-platform';

function renderWidget(
  items: MemberHomePlatformItem[] = [homePlatformCall(), homePlatformSignal()],
  {
    slot = 'rail',
    failed = false,
  }: { slot?: HomeWidgetSlot; failed?: boolean } = {},
) {
  render(
    <HomePlatformWidget
      lang="en"
      slot={slot}
      items={items}
      failed={failed}
      onRetry={() => undefined}
    />,
  );
}

describe('HomePlatformWidget', () => {
  afterEach(cleanup);

  it('is titled Across the platform, with EXPLORE to the network', () => {
    renderWidget();
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('across-the-platform');
    expect(heading.textContent).toBe('platformTitle:{"count":2}');
    expect(screen.getByText('platformSubtitle')).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'platformExplore' })
        .getAttribute('href'),
    ).toBe('/en/network');
  });

  it('tags a public call and opens the calendar of its space', () => {
    renderWidget([homePlatformCall()]);
    const row = screen.getByTestId('home-platform-row');
    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe('/en/dho/hypha-collective/calendar');
    expect(row.textContent).toContain('Hypha Collective');
    expect(row.textContent).toContain('platformOpenCall');
    expect(within(row).getByTestId('home-row-title').textContent).toBe(
      'Hypha Town Hall',
    );
    expect(row.textContent).toContain('at:2026-11-19T17:00');
    expect(row.textContent).not.toContain('liveNow');
    expect(row.querySelector('button, a')).toBeNull();
  });

  it('marks a public call that is live', () => {
    renderWidget([
      homePlatformCall({
        startsAt: '2026-11-15T16:00:00.000Z',
        endsAt: '2026-11-15T17:00:00.000Z',
      }),
    ]);
    expect(screen.getByTestId('home-platform-row').textContent).toContain(
      'liveNow',
    );
  });

  it('tags a public signal and opens the signal', () => {
    renderWidget([homePlatformSignal()]);
    const row = screen.getByTestId('home-platform-row');
    expect(row.getAttribute('href')).toBe(
      '/en/dho/seeds-migration/signals/seeds-migration',
    );
    expect(row.textContent).toContain('platformSignal');
    expect(row.textContent).toContain(
      '6h ago · signalCommentsCount:{"count":14}',
    );
  });

  it('adds one line of the text in the main column only', () => {
    renderWidget([homePlatformSignal()], { slot: 'main' });
    expect(screen.getByTestId('home-platform-row').textContent).toContain(
      'Where the migration is coordinated.',
    );
    cleanup();
    renderWidget([homePlatformSignal()], { slot: 'rail' });
    expect(screen.getByTestId('home-platform-row').textContent).not.toContain(
      'Where the migration is coordinated.',
    );
  });

  it('shows two rows and loads the rest on request', () => {
    renderWidget(
      [1, 2, 3, 4, 5].map((id) =>
        homePlatformSignal({ id: `signal:${id}`, slug: `s-${id}` }),
      ),
    );
    expect(screen.getAllByTestId('home-platform-row')).toHaveLength(2);
    expect(screen.getByTestId('home-load-more').textContent).toBe(
      'loadMore:{"count":3}',
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(screen.getAllByTestId('home-platform-row')).toHaveLength(5);
  });

  it('points to the network when nothing public is open', () => {
    renderWidget([]);
    const empty = screen.getByTestId('home-platform-empty');
    expect(empty.textContent).toContain('platformEmpty');
    expect(
      within(empty)
        .getByRole('link', { name: 'platformExploreNetwork' })
        .getAttribute('href'),
    ).toBe('/en/network');
  });

  it('keeps the widget with a retry when the read failed', () => {
    renderWidget([], { failed: true });
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionPlatform"}',
    );
    expect(screen.queryByTestId('home-platform-empty')).toBeNull();
  });
});
