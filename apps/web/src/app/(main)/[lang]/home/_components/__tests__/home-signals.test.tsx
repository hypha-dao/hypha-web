// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import type { MemberHomeSignalSort } from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homeSignal,
  homeSignals,
  resetHomeSignals,
  translate,
} from './home-test-utils';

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
vi.mock(
  '../use-home-signals',
  async () => (await import('./home-test-utils')).homeUseSignalsStubs,
);

import { HomeSignalList, HomeSignalsWidget } from '../home-signals';

/** The viewer's tags on a row or a card, in the order they show. */
const RELATION_TAGS = ['signalCreatedByYou', 'signalAssignedToYou'];
function relationTags(element?: HTMLElement) {
  return Array.from(element?.querySelectorAll('span') ?? [])
    .map((span) => span.textContent ?? '')
    .filter((text) => RELATION_TAGS.includes(text));
}

function renderWidget(
  signals = [homeSignal()],
  {
    total,
    slot = 'main',
    failed = false,
    loading = false,
    loadingMore = false,
    spaces = [],
    onClearSpaces = () => undefined,
    sort = 'activity',
    onSortChange = () => undefined,
  }: {
    /** Every matching signal on the server. Left out: as many as were read. */
    total?: number;
    slot?: HomeWidgetSlot;
    sort?: MemberHomeSignalSort;
    onSortChange?: (sort: MemberHomeSignalSort) => void;
    failed?: boolean;
    loading?: boolean;
    loadingMore?: boolean;
    spaces?: string[];
    onClearSpaces?: () => void;
  } = {},
) {
  resetHomeSignals({
    signals,
    total,
    error: failed ? new Error('Failed to load signals') : null,
    isLoading: loading,
    isLoadingMore: loadingMore,
  });
  return render(
    <HomeSignalsWidget
      lang="en"
      slot={slot}
      sort={sort}
      onSortChange={onSortChange}
      spaces={spaces}
      onClearSpaces={onClearSpaces}
    />,
  );
}

describe('HomeSignalsWidget', () => {
  afterEach(cleanup);

  it('is titled Latest signals, not Signals this week, with the icon and no count', () => {
    renderWidget([homeSignal(), homeSignal({ id: 302, slug: 'second' })], {
      total: 258,
    });
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('relevant-signals');
    // No "(258)" after the title: the key is asked for with no count.
    expect(heading.textContent).toBe('relevantSignalsTitle');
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

  it('asks the server for the order and the spaces chosen on Home', () => {
    renderWidget([homeSignal()], {
      sort: 'newest',
      spaces: ['hypha', 'hypha-energy'],
    });
    expect(homeSignals.asked.at(-1)).toEqual({
      sort: 'newest',
      spaces: ['hypha', 'hypha-energy'],
    });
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

  it('tags only a signal somebody else assigned to the viewer', () => {
    renderWidget(
      [
        // The viewer raised this one; its creator line already says so.
        homeSignal({ assignedToViewer: false }),
        homeSignal({ id: 302, slug: 'theirs', assignedToViewer: true }),
        homeSignal({ id: 303, slug: 'other' }),
      ],
      { slot: 'main' },
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    const [mine, assigned, other] = screen.getAllByTestId('home-signal-row');
    expect(relationTags(mine)).toEqual([]);
    expect(relationTags(assigned)).toEqual(['signalAssignedToYou']);
    expect(relationTags(other)).toEqual([]);
  });

  it('never says "Created by you", whatever an older feed still carries', () => {
    renderWidget([
      homeSignal({
        assignedToViewer: false,
        ...({ createdByViewer: true } as object),
      }),
    ]);
    const row = screen.getByTestId('home-signal-row');
    expect(relationTags(row)).toEqual([]);
    expect(row.textContent).not.toContain('signalCreatedByYou');
  });

  it('shows who raised the signal, with the portrait and the name', () => {
    renderWidget([
      homeSignal({
        creator: {
          id: 42,
          name: 'Ada Lovelace',
          avatarUrl: 'https://img.test/ada.png',
        },
      }),
      homeSignal({
        id: 302,
        slug: 'nameless',
        creator: { id: 43, name: '', avatarUrl: null },
      }),
    ]);
    const [named, nameless] = screen.getAllByTestId('home-signal-row');
    const creator = within(named!).getByTestId('home-signal-creator');
    expect(creator.textContent).toBe('Ada Lovelace');
    const avatar = within(creator).getByTestId('person-avatar');
    expect(avatar.dataset).toMatchObject({
      src: 'https://img.test/ada.png',
      name: 'Ada Lovelace',
      person: '42',
      size: 'sm',
      shape: 'circle',
    });
    // No name on the profile: the word the signal page uses.
    expect(
      within(nameless!).getByTestId('home-signal-creator').textContent,
    ).toBe('signalCreatorMember');
  });

  it('names nobody for a signal no person raised', () => {
    renderWidget([homeSignal({ creator: null })]);
    expect(screen.queryByTestId('home-signal-creator')).toBeNull();
    expect(screen.queryByTestId('person-avatar')).toBeNull();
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

  it('shows two rows, then the rest of the page, with the count of every signal in the footer', () => {
    renderWidget(
      [1, 2, 3, 4].map((id) => homeSignal({ id, slug: `signal-${id}` })),
      { total: 258 },
    );
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(2);
    // Of all 258, not of the four that were read.
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":2,"total":258}',
    );
    // The rows are here already: nothing is asked of the server yet.
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(4);
    expect(homeSignals.loadedMore).toBe(1);
  });

  it('asks the server for the next page once the rows read are all showing', () => {
    const page = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        homeSignal({ id: index + 1, slug: `signal-${index + 1}` }),
      );
    const view = renderWidget(page(20), { total: 258 });
    // 2 showing, then 12: both from the first page.
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(12);
    expect(homeSignals.loadedMore).toBe(0);
    // 22 are wanted and 20 were read: the next page is asked for.
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(homeSignals.loadedMore).toBe(1);
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(20);

    // The page arrives: the two rows that were waited for show.
    homeSignals.signals = page(40);
    view.rerender(
      <HomeSignalsWidget
        lang="en"
        slot="main"
        sort="activity"
        onSortChange={() => undefined}
        spaces={[]}
        onClearSpaces={() => undefined}
      />,
    );
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(22);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":22,"total":258}',
    );
  });

  it('holds LOAD MORE while the next page is on its way', () => {
    renderWidget(
      [1, 2].map((id) => homeSignal({ id, slug: `signal-${id}` })),
      { total: 9, loadingMore: true },
    );
    const more = screen.getByTestId('home-load-more') as HTMLButtonElement;
    expect(more.disabled).toBe(true);
    expect(more.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(more);
    expect(homeSignals.loadedMore).toBe(0);
  });

  it('starts over from two rows when the order changes', () => {
    const signals = [1, 2, 3, 4].map((id) =>
      homeSignal({ id, slug: `signal-${id}` }),
    );
    const view = renderWidget(signals);
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(4);
    view.rerender(
      <HomeSignalsWidget
        lang="en"
        slot="main"
        sort="newest"
        onSortChange={() => undefined}
        spaces={[]}
        onClearSpaces={() => undefined}
      />,
    );
    expect(screen.getAllByTestId('home-signal-row')).toHaveLength(2);
  });

  it('shows a placeholder while the first page is read, not an empty list', () => {
    renderWidget([], { loading: true });
    expect(screen.getByTestId('home-signals-loading')).toBeTruthy();
    expect(screen.queryByTestId('home-signals-empty')).toBeNull();
    expect(screen.queryByTestId('home-signal-row')).toBeNull();
    // The switch is there already: the order can be chosen while it loads.
    expect(screen.getByTestId('home-signals-sort')).toBeTruthy();
  });

  it('says there are no recent signals, without naming seven days', () => {
    renderWidget([], { total: 0 });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'relevantSignalsTitle',
    );
    expect(screen.getByTestId('home-signals-empty').textContent).toBe(
      'signalsEmpty',
    );
    expect(screen.queryByTestId('home-signal-row')).toBeNull();
  });

  it('offers to clear the space filter when it leaves no signals', () => {
    const onClearSpaces = vi.fn();
    renderWidget([], { spaces: ['zeta-lab'], onClearSpaces });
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
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));
    expect(homeSignals.refreshed).toBe(1);
  });
});

describe('HomeSignalList (SEE ALL)', () => {
  beforeEach(() => resetHomeSignals());
  afterEach(cleanup);

  const renderList = (
    signals = [homeSignal()],
    props: Partial<React.ComponentProps<typeof HomeSignalList>> = {},
  ) =>
    render(
      <HomeSignalList
        signals={signals}
        total={signals.length}
        lang="en"
        resetKey=""
        onLoadMore={() => undefined}
        loadingMore={false}
        onVoted={async () => undefined}
        {...props}
      />,
    );

  it('keeps the card with the production vote control', () => {
    renderList();
    const card = screen.getByTestId('home-signal-card');
    expect(within(card).getByRole('button', { name: 'vote' })).toBeTruthy();
    expect(within(card).getByRole('link').getAttribute('href')).toBe(
      '/en/dho/hypha/signals/office-hours',
    );
  });

  it('shows who raised the signal on the card', () => {
    renderList([
      homeSignal({
        creator: { id: 42, name: 'Ada Lovelace', avatarUrl: null },
      }),
    ]);
    const creator = within(screen.getByTestId('home-signal-card')).getByTestId(
      'home-signal-creator',
    );
    expect(creator.textContent).toBe('Ada Lovelace');
    expect(within(creator).getByTestId('person-avatar').dataset.person).toBe(
      '42',
    );
  });

  it('tags the card only when somebody else assigned it, as the row does', () => {
    renderList([
      homeSignal({ assignedToViewer: false }),
      homeSignal({ id: 302, slug: 'theirs', assignedToViewer: true }),
      homeSignal({ id: 303, slug: 'other' }),
    ]);
    const cards = screen.getAllByTestId('home-signal-card');
    expect(cards.map(relationTags)).toEqual([[], ['signalAssignedToYou'], []]);
    for (const card of cards) {
      expect(card.textContent).not.toContain('signalCreatedByYou');
    }
  });

  it('lists twenty cards and reads the next page on LOAD MORE', () => {
    const onLoadMore = vi.fn();
    renderList(
      Array.from({ length: 20 }, (_, index) =>
        homeSignal({ id: index + 1, slug: `signal-${index + 1}` }),
      ),
      { total: 258, onLoadMore },
    );
    expect(screen.getAllByTestId('home-signal-card')).toHaveLength(20);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":20,"total":258}',
    );
    expect(screen.getByTestId('home-load-more').textContent).toBe(
      'loadMore:{"count":20}',
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
