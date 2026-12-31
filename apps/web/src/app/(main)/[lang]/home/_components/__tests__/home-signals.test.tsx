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
import type { MemberHomeSignalSort } from '@hypha-platform/core/member-home-feed';

import { FIXED_NOW, MockLink, homeSignal, translate } from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({
    relativeTime: (date: Date) =>
      `${Math.round((FIXED_NOW.getTime() - date.getTime()) / 86_400_000)}d ago`,
    dateTime: (date: Date) => date.toISOString().slice(0, 10),
    number: (value: number) => `n${value}`,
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
vi.mock('@hypha-platform/core/client', () => ({
  isSignalDueOverdue: (due: Date, now: number) => due.getTime() < now,
}));

import { HomeSignalList, HomeSignalsWidget } from '../home-signals';

function renderWidget(
  signals = [homeSignal()],
  {
    total = signals.length,
    slot = 'main',
    failed = false,
    spaceFiltered = false,
    onClearSpaces = () => undefined,
    sort = 'activity',
    onSortChange = () => undefined,
  }: {
    total?: number;
    slot?: HomeWidgetSlot;
    sort?: MemberHomeSignalSort;
    onSortChange?: (sort: MemberHomeSignalSort) => void;
    failed?: boolean;
    spaceFiltered?: boolean;
    onClearSpaces?: () => void;
  } = {},
) {
  render(
    <HomeSignalsWidget
      lang="en"
      slot={slot}
      signals={signals}
      total={total}
      sort={sort}
      onSortChange={onSortChange}
      failed={failed}
      spaceFiltered={spaceFiltered}
      onClearSpaces={onClearSpaces}
      onRetry={() => undefined}
    />,
  );
}

describe('HomeSignalsWidget', () => {
  afterEach(cleanup);

  it('is titled Latest signals, not Signals this week, with the count and icon', () => {
    renderWidget([homeSignal(), homeSignal({ id: 302, slug: 'second' })]);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('relevant-signals');
    expect(heading.textContent).toBe('relevantSignalsTitle:{"count":2}');
    expect(within(heading).getByTestId('section-icon-coherence')).toBeTruthy();
    expect(screen.getByText('relevantSignalsSubtitle')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'seeAll' }).getAttribute('href'),
    ).toBe('/en/home/signals');
    expect(document.body.textContent).not.toContain('ThisWeek');
  });

  it('makes the whole row the link to the signal, with no vote control in it', () => {
    renderWidget([
      homeSignal({
        upvotes: { ...homeSignal().upvotes, netVoteCount: 12 },
        messages: 4,
      }),
    ]);
    const row = screen.getByTestId('home-signal-row');
    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe('/en/dho/hypha/signals/office-hours');
    expect(row.getAttribute('target')).toBe('_blank');
    expect(row.querySelector('button, a')).toBeNull();
    expect(row.textContent).toContain('Hypha');
    expect(within(row).getByTestId('signal-type').textContent).toBe(
      'Opportunity',
    );
    expect(within(row).getByTestId('home-signal-score').textContent).toContain(
      'n12',
    );
    expect(row.textContent).toContain('signalCommentsCount:{"count":4}');
    expect(within(row).getByTestId('home-row-title').textContent).toBe(
      'Open office hours for space stewards',
    );
    expect(row.textContent).toContain('A weekly open hour.');
  });

  it('lists a signal older than a week, with its age', () => {
    renderWidget([homeSignal({ createdAt: '2026-11-04T16:20:00.000Z' })]);
    expect(screen.getByTestId('home-signal-row').textContent).toContain(
      '11d ago',
    );
  });

  it('offers latest activity and newest on the shared switch tabs, and reports a choice', () => {
    const chosen: string[] = [];
    renderWidget([homeSignal()], {
      onSortChange: (sort) => chosen.push(sort),
    });
    const tabs = screen.getByTestId('home-signals-sort');
    expect(tabs.getAttribute('aria-label')).toBe('signalsSortLabel');
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['signalsSortActivity', 'signalsSortNewest']);
    expect(tabs.closest('[data-value]')?.getAttribute('data-value')).toBe(
      'activity',
    );
    fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
    expect(chosen).toEqual(['newest']);
  });

  it('shows the time the list is ordered by: the last comment under latest activity', () => {
    const commented = homeSignal({
      createdAt: '2026-09-01T10:00:00.000Z',
      lastCommentAt: '2026-11-13T16:20:00.000Z',
    });
    const quiet = homeSignal({
      id: 302,
      slug: 'quiet',
      createdAt: '2026-11-10T16:20:00.000Z',
    });
    renderWidget([commented, quiet], { sort: 'activity' });
    const [first, second] = screen.getAllByTestId('home-signal-row');
    expect(
      within(first!).getByTestId('home-signal-last-comment').textContent,
    ).toBe('signalLastReply:{"time":"2d ago"}');
    expect(within(first!).queryByTestId('home-signal-created')).toBeNull();
    // Nobody commented: it counts from when it was raised.
    expect(within(second!).getByTestId('home-signal-created').textContent).toBe(
      '5d ago',
    );
    expect(
      within(second!).queryByTestId('home-signal-last-comment'),
    ).toBeNull();
  });

  it('shows when the signal was raised under newest, commented or not', () => {
    renderWidget(
      [
        homeSignal({
          createdAt: '2026-11-04T16:20:00.000Z',
          lastCommentAt: '2026-11-15T15:20:00.000Z',
        }),
      ],
      { sort: 'newest' },
    );
    const row = screen.getByTestId('home-signal-row');
    expect(within(row).getByTestId('home-signal-created').textContent).toBe(
      '11d ago',
    );
    expect(within(row).queryByTestId('home-signal-last-comment')).toBeNull();
  });

  it('leaves the switch out when the signals failed to load', () => {
    renderWidget([], { failed: true });
    expect(screen.queryByTestId('home-signals-sort')).toBeNull();
  });

  it('leaves the excerpt out in the rail', () => {
    renderWidget([homeSignal()], { slot: 'rail' });
    const row = screen.getByTestId('home-signal-row');
    expect(row.textContent).not.toContain('A weekly open hour.');
    expect(within(row).getByTestId('home-row-title')).toBeTruthy();
  });

  it('marks a signal assigned to the viewer', () => {
    renderWidget([
      homeSignal({ assignedToViewer: true }),
      homeSignal({ id: 302, slug: 'other' }),
    ]);
    const [mine, other] = screen.getAllByTestId('home-signal-row');
    expect(mine?.textContent).toContain('signalAssignedToYou');
    expect(other?.textContent).not.toContain('signalAssignedToYou');
  });

  it('shows a signal deadline, marked once it has passed', () => {
    renderWidget(
      [
        homeSignal({
          id: 311,
          slug: 'soon',
          dueAt: '2026-11-25T12:00:00.000Z',
        }),
        homeSignal({
          id: 312,
          slug: 'late',
          dueAt: '2026-11-10T12:00:00.000Z',
        }),
      ],
      { total: 2 },
    );
    const due = screen.getAllByTestId('home-signal-due');
    expect(due.map((entry) => entry.textContent)).toEqual([
      'questDue:{"date":"2026-11-25"}',
      'questDue:{"date":"2026-11-10"}',
    ]);
    expect(due[0]?.className).not.toContain('text-error-11');
    expect(due[1]?.className).toContain('text-error-11');
  });

  it('shows two rows and loads the rest on request', () => {
    renderWidget(
      [1, 2, 3, 4].map((id) => homeSignal({ id, slug: `signal-${id}` })),
      { total: 9 },
    );
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'relevantSignalsTitle:{"count":9}',
    );
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(2);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":2,"total":4}',
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(4);
  });

  it('says there are no recent signals, without naming seven days', () => {
    renderWidget([], { total: 0 });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'relevantSignalsTitle:{"count":0}',
    );
    expect(screen.getByTestId('home-signals-empty').textContent).toBe(
      'signalsEmpty',
    );
    expect(screen.queryByTestId('home-signal-row')).toBeNull();
  });

  it('offers to clear the space filter when it leaves no signals', () => {
    const onClearSpaces = vi.fn();
    renderWidget([], { spaceFiltered: true, onClearSpaces });
    expect(screen.getByTestId('home-signals-empty').textContent).toContain(
      'signalsEmptyFiltered',
    );
    fireEvent.click(screen.getByRole('button', { name: 'clearFilter' }));
    expect(onClearSpaces).toHaveBeenCalledTimes(1);
  });

  it('keeps the widget with a retry when the signals failed to load', () => {
    renderWidget([], { failed: true });
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionSignals"}',
    );
  });
});

describe('HomeSignalList (SEE ALL)', () => {
  afterEach(cleanup);

  it('keeps the card with the production vote control', () => {
    render(
      <HomeSignalList
        signals={[homeSignal()]}
        lang="en"
        onVoted={async () => undefined}
      />,
    );
    const card = screen.getByTestId('home-signal-card');
    expect(within(card).getByRole('button', { name: 'vote' })).toBeTruthy();
    expect(within(card).getByRole('link').getAttribute('href')).toBe(
      '/en/dho/hypha/signals/office-hours',
    );
  });
});
