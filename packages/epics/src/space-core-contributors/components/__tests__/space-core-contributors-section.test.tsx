// @vitest-environment jsdom
import * as React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import type {
  CoreContributorListStatus,
  CoreContributorRecord,
} from '@hypha-platform/core/client';

/**
 * What `useSearchParams` reports. Next brings it up to date after a history
 * write; `follows` off holds it back, to look at the moment in between.
 */
const address = vi.hoisted(() => ({
  search: '',
  follows: true,
  available: true,
  listeners: new Set<() => void>(),
}));

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => {
    address.listeners.add(listener);
    return () => {
      address.listeners.delete(listener);
    };
  };
  return {
    useSearchParams: () => {
      const search = useSyncExternalStore(subscribe, () => address.search);
      return address.available ? new URLSearchParams(search) : null;
    },
  };
});

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({
    dateTime: (date: Date) => date.toISOString().slice(0, 10),
    number: (value: number) => new Intl.NumberFormat('en').format(value),
  }),
}));

/** Every href a link was rendered with, shown or not: one entry per render. */
const linkRenders: string[] = [];

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => {
    linkRenders.push(href);
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

const contributors: CoreContributorRecord[] = [];
const load: { isLoading: boolean; error: Error | null } = {
  isLoading: false,
  error: null,
};

vi.mock('../../hooks/use-space-core-contributors', () => ({
  useSpaceCoreContributors: () => ({
    // Nothing has arrived while loading, or when the first load failed.
    overview:
      load.isLoading || load.error
        ? undefined
        : { spaceSlug: 'demo', contributors },
    isLoading: load.isLoading,
    error: load.error,
  }),
}));

vi.mock('../../../people/components/person-avatar', () => ({
  PersonAvatar: (props: { userName?: string }) => (
    <img alt={props.userName ?? ''} data-testid="contributor-avatar" />
  ),
}));

vi.mock('../../../common/empty', () => ({
  Empty: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="empty">{children}</div>
  ),
}));

import { SpaceCoreContributorsSection } from '../space-core-contributors-section';

function person(id: number): CoreContributorRecord['person'] {
  return {
    id,
    slug: `person-${id}`,
    name: `Person${id}`,
    surname: 'Member',
    nickname: null,
    avatarUrl: null,
    address: `0x${id.toString().padStart(40, '0')}`,
  };
}

function role(
  id: number,
  personId: number,
  title: string,
  status: CoreContributorRecord['status'] = 'active',
  endsAt = '2026-07-01T00:00:00.000Z',
): CoreContributorRecord {
  return {
    id,
    spaceId: 1,
    spaceSlug: 'demo',
    documentId: id,
    documentSlug: `core-${id}`,
    person: person(personId),
    roleTitle: title,
    durationValue: 6,
    durationUnit: 'months',
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '100', token: 'USDC' }],
    responsibilities: ['Host calls'],
    status,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt,
    creatorPersonId: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

const LIST = '/en/dho/demo/core-contributors';
const writeAddress = window.History.prototype.replaceState;
let replaceState: MockInstance<Parameters<History['replaceState']>, void>;

function reportAddress() {
  address.search = window.location.search;
  for (const listener of address.listeners) listener();
}

/** The address changes by itself: a link to a tab, the browser's back. */
function goTo(url: string) {
  act(() => {
    writeAddress.call(window.history, null, '', url);
    reportAddress();
  });
}

function listUrl(status: CoreContributorListStatus) {
  return status === 'active' ? LIST : `${LIST}?status=${status}`;
}

/** The list as its page renders it: `status` is what the address says. */
function openList(
  status: CoreContributorListStatus = 'active',
  url = listUrl(status),
) {
  writeAddress.call(window.history, null, '', url);
  address.search = window.location.search;
  const view = render(
    <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status={status} />,
  );
  return {
    ...view,
    /** The page renders again and hands down this `status`. */
    page: (next: CoreContributorListStatus) =>
      view.rerender(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status={next}
        />,
      ),
  };
}

beforeEach(() => {
  writeAddress.call(window.history, null, '', LIST);
  address.search = '';
  // As Next does: a history write reaches `useSearchParams` with no request.
  replaceState = vi
    .spyOn(window.history, 'replaceState')
    .mockImplementation((data, unused, url) => {
      writeAddress.call(window.history, data, unused, url);
      if (address.follows) reportAddress();
    });
});

afterEach(() => {
  contributors.splice(0, contributors.length);
  load.isLoading = false;
  load.error = null;
  cleanup();
  replaceState.mockRestore();
  address.follows = true;
  address.available = true;
  linkRenders.length = 0;
});

describe('SpaceCoreContributorsSection', () => {
  it('Active shows only active people; Past shows Ended and newest-ended first; All is active then past', () => {
    contributors.splice(
      0,
      contributors.length,
      role(1, 1, 'Steward'),
      role(2, 2, 'Old facilitator', 'expired', '2024-01-01T00:00:00.000Z'),
      role(3, 3, 'Recent facilitator', 'expired', '2026-06-01T00:00:00.000Z'),
      role(4, 4, 'Proposed steward', 'proposed'),
    );

    const { unmount: unmountActive } = openList('active');
    expect(screen.getByText('Person1 Member')).toBeTruthy();
    expect(screen.queryByText('Person2 Member')).toBeNull();
    expect(screen.queryByText('Person3 Member')).toBeNull();
    expect(screen.queryByText('Person4 Member')).toBeNull();
    unmountActive();

    const { unmount: unmountPast } = openList('past');
    const pastNames = screen
      .getAllByRole('link')
      .map((node) => node.textContent ?? '');
    expect(pastNames[0]).toContain('Person3 Member');
    expect(pastNames[1]).toContain('Person2 Member');
    expect(screen.getAllByTestId('core-contributor-ended-tag').length).toBe(2);
    expect(screen.queryByText('Person1 Member')).toBeNull();
    expect(screen.queryByText('Person4 Member')).toBeNull();
    unmountPast();

    openList('all');
    const allNames = screen
      .getAllByRole('link')
      .map((node) => node.textContent ?? '');
    expect(allNames[0]).toContain('Person1 Member');
    expect(allNames[1]).toContain('Person3 Member');
    expect(allNames[2]).toContain('Person2 Member');
  });

  it('marks every card link with the list and the open tab, so the person page can lead back', () => {
    const PERSON = '/en/dho/demo/core-contributors/person';
    const seed = () =>
      contributors.splice(
        0,
        contributors.length,
        role(1, 1, 'Steward'),
        role(2, 2, 'Old facilitator', 'expired', '2024-01-01T00:00:00.000Z'),
      );
    const cardHrefs = () =>
      screen
        .getAllByRole('link')
        .map((node) => node.getAttribute('href'))
        .filter((href) => href?.startsWith(PERSON));

    seed();
    const active = openList('active');
    // Active is the default tab, so only the origin is named.
    expect(cardHrefs()).toEqual([`${PERSON}/person-1?from=list`]);
    active.unmount();

    seed();
    const past = openList('past');
    expect(cardHrefs()).toEqual([`${PERSON}/person-2?from=list&status=past`]);
    past.unmount();

    seed();
    openList('all');
    // Active and past cards alike lead back to All, the tab they were on.
    expect(cardHrefs()).toEqual([
      `${PERSON}/person-1?from=list&status=all`,
      `${PERSON}/person-2?from=list&status=all`,
    ]);
  });

  it('uses the existing empty-state when there are no matching roles', () => {
    openList('past');
    expect(screen.getByTestId('empty').textContent).toBe('emptyPast');
  });

  describe('status filter', () => {
    const STATUSES = ['active', 'past', 'all'] as const;

    function tab(status: (typeof STATUSES)[number]) {
      return screen.getByTestId(`core-contributors-status-${status}`);
    }

    function seedMixed() {
      contributors.splice(
        0,
        contributors.length,
        // Person 1: two active roles and an ended one.
        role(1, 1, 'Steward'),
        role(2, 1, 'Host'),
        role(3, 1, 'Earlier steward', 'expired', '2025-01-01T00:00:00.000Z'),
        role(4, 2, 'Treasury lead'),
        role(5, 3, 'Old facilitator', 'expired', '2024-01-01T00:00:00.000Z'),
        role(6, 4, 'Proposed steward', 'proposed'),
        role(7, 5, 'Rejected steward', 'rejected'),
      );
    }

    it('is the shared filter row used on Agreements: text tabs with the active one underlined', () => {
      seedMixed();
      openList('active');

      const list = screen.getByRole('tablist', { name: 'filterLabel' });
      expect(list.getAttribute('data-testid')).toBe(
        'core-contributors-status-tabs',
      );
      // Scrolls sideways on a narrow screen instead of clipping, as elsewhere.
      expect(list.parentElement?.className).toContain('overflow-x-auto');
      const tabs = screen.getAllByRole('tab');
      expect(tabs.map((node) => node.getAttribute('data-testid'))).toEqual(
        STATUSES.map((status) => `core-contributors-status-${status}`),
      );
      for (const node of tabs) {
        expect(node.getAttribute('data-tabs-variant')).toBe('switch');
        expect(node.className).toContain('uppercase');
        expect(node.className).toContain('data-[state=active]:border-accent-9');
        // Not the filled pill it used to be.
        expect(node.className).not.toContain('rounded-md');
        expect(node.className).not.toContain('bg-foreground');
      }
      expect(tab('active').getAttribute('aria-selected')).toBe('true');
      expect(tab('past').getAttribute('aria-selected')).toBe('false');
      expect(tab('all').getAttribute('aria-selected')).toBe('false');
    });

    it('shows beside each filter how many cards it lists', () => {
      seedMixed();
      const expected = { active: 2, past: 2, all: 4 };
      for (const status of STATUSES) {
        const { unmount } = openList(status);
        // Every count is shown whichever filter is open.
        expect(tab('active').textContent).toBe('filterActive(2)');
        expect(tab('past').textContent).toBe('filterPast(2)');
        expect(tab('all').textContent).toBe('filterAll(4)');
        // The open filter's count is the number of cards under it.
        expect(
          screen
            .getAllByRole('link')
            .filter((node) =>
              node.getAttribute('href')?.includes('/core-contributors/person/'),
            ),
        ).toHaveLength(expected[status]);
        expect(tab(status).getAttribute('aria-selected')).toBe('true');
        unmount();
      }
    });

    it('shows zero counts for a space with no roles, and for proposed or rejected ones only', () => {
      const { unmount } = openList('active');
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive(0)',
        'filterPast(0)',
        'filterAll(0)',
      ]);
      expect(screen.getByTestId('empty').textContent).toBe('emptyActive');
      unmount();

      contributors.push(
        role(1, 1, 'Proposed steward', 'proposed'),
        role(2, 2, 'Rejected steward', 'rejected'),
      );
      openList('all');
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive(0)',
        'filterPast(0)',
        'filterAll(0)',
      ]);
    });

    it('shows no count while loading or when the list failed to load, rather than a wrong zero', () => {
      seedMixed();
      load.isLoading = true;
      const { unmount } = openList('active');
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive',
        'filterPast',
        'filterAll',
      ]);
      unmount();

      load.isLoading = false;
      load.error = new Error('offline');
      openList('active');
      expect(screen.getByText('listLoadError')).toBeTruthy();
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive',
        'filterPast',
        'filterAll',
      ]);
    });

    it('keeps the same behaviour: choosing a filter puts it in the address, Active without a query', () => {
      seedMixed();
      openList('active');
      const shown = () =>
        `${window.location.pathname}${window.location.search}`;

      fireEvent.mouseDown(tab('past'), { button: 0 });
      expect(shown()).toBe(`${LIST}?status=past`);
      fireEvent.mouseDown(tab('all'), { button: 0 });
      expect(shown()).toBe(`${LIST}?status=all`);
      fireEvent.mouseDown(tab('active'), { button: 0 });
      expect(shown()).toBe(LIST);
      // Replaced, not pushed: the browser's Back leaves the list as before.
      expect(replaceState.mock.calls).toEqual([
        [null, '', `${LIST}?status=past`],
        [null, '', `${LIST}?status=all`],
        [null, '', LIST],
      ]);
    });

    it('changes only the status in the address: other values and the hash stay', () => {
      seedMixed();
      openList('active', `${LIST}?invite=abc#roles`);
      const shown = () =>
        `${window.location.pathname}${window.location.search}${window.location.hash}`;

      fireEvent.mouseDown(tab('past'), { button: 0 });
      expect(shown()).toBe(`${LIST}?invite=abc&status=past#roles`);
      fireEvent.mouseDown(tab('all'), { button: 0 });
      expect(shown()).toBe(`${LIST}?invite=abc&status=all#roles`);
      fireEvent.mouseDown(tab('active'), { button: 0 });
      expect(shown()).toBe(`${LIST}?invite=abc#roles`);
    });

    describe('the open tab, the card links and the address move together', () => {
      const PERSON = '/en/dho/demo/core-contributors/person';
      // What a card link must end with under each tab.
      const QUERY = {
        active: '?from=list',
        past: '?from=list&status=past',
        all: '?from=list&status=all',
      } as const;
      // seedMixed: person 1 holds active roles and an ended one, so has a
      // card under every tab.
      const PEOPLE = {
        active: ['person-1', 'person-2'],
        past: ['person-1', 'person-3'],
        all: ['person-1', 'person-2', 'person-1', 'person-3'],
      } as const;

      const cardHrefs = () =>
        screen
          .queryAllByRole('link')
          .map((node) => node.getAttribute('href') ?? '')
          .filter((href) => href.includes('/core-contributors/person/'));

      /** One tab is open, and every card on screen is its card, naming it. */
      function expectShows(status: (typeof STATUSES)[number]) {
        for (const value of STATUSES) {
          expect(tab(value).getAttribute('aria-selected')).toBe(
            String(value === status),
          );
        }
        expect(cardHrefs()).toEqual(
          PEOPLE[status].map((slug) => `${PERSON}/${slug}${QUERY[status]}`),
        );
      }

      it('switches the tab, its cards and their links on the click, with nothing to wait for', () => {
        seedMixed();
        // The hardest moment: Next has not reported the new address yet.
        address.follows = false;
        openList('active');
        expectShows('active');

        fireEvent.mouseDown(tab('past'), { button: 0 });
        expectShows('past');
        expect(window.location.search).toBe('?status=past');
        fireEvent.mouseDown(tab('all'), { button: 0 });
        expectShows('all');
        expect(window.location.search).toBe('?status=all');
        // The address is reported: nothing moves.
        act(() => reportAddress());
        expectShows('all');
        fireEvent.mouseDown(tab('active'), { button: 0 });
        expectShows('active');
        expect(window.location.search).toBe('');
        act(() => reportAddress());
        expectShows('active');
      });

      it('stays on the chosen tab when the page renders again, and follows the address when it changes by itself', () => {
        seedMixed();
        const view = openList('active');

        fireEvent.mouseDown(tab('past'), { button: 0 });
        // The server was not asked, so the page still hands down Active.
        view.page('active');
        expectShows('past');
        view.page('past');
        expectShows('past');
        // A link to another tab, the browser's back and forward.
        goTo(`${LIST}?status=all`);
        expectShows('all');
        goTo(LIST);
        expectShows('active');
        goTo(`${LIST}?status=past`);
        expectShows('past');
        // Not a tab: Active, as on the server.
        goTo(`${LIST}?status=everything`);
        expectShows('active');
        // Only the click wrote to the address.
        expect(replaceState).toHaveBeenCalledTimes(1);
      });

      it('reads the tab from the page where the address is not available', () => {
        seedMixed();
        address.available = false;
        const view = openList('past');
        expectShows('past');
        view.page('all');
        expectShows('all');
        fireEvent.mouseDown(tab('active'), { button: 0 });
        expectShows('active');
        view.page('past');
        expectShows('past');
      });

      it('never renders a card link without the list it is on: every tab, every switch, loading and failure', () => {
        const switches = ['past', 'all', 'active', 'all', 'past'] as const;
        const press = (status: (typeof STATUSES)[number]) =>
          fireEvent.mouseDown(tab(status), { button: 0 });

        // Opened on each tab, then switched, the address keeping up.
        for (const first of STATUSES) {
          seedMixed();
          const view = openList(first);
          for (const next of switches) press(next);
          view.unmount();
        }
        // Switched with the address lagging, then catching up.
        seedMixed();
        address.follows = false;
        const lagging = openList('active');
        for (const next of switches) {
          press(next);
          lagging.page(next);
          act(() => reportAddress());
        }
        lagging.unmount();
        address.follows = true;
        // The address moving by itself, to tabs and to values that are none.
        const moved = openList('all');
        for (const query of ['', '?status=past', '?status=x', '?status=all']) {
          goTo(`${LIST}${query}`);
        }
        moved.unmount();
        // An address that names no tab, and one with other values.
        openList('active', `${LIST}?status=nope&invite=abc`).unmount();
        // No address to read.
        address.available = false;
        const blind = openList('past');
        for (const next of switches) press(next);
        blind.unmount();
        address.available = true;
        // Loading, then loaded; a failed load.
        load.isLoading = true;
        const loading = openList('past');
        expect(cardHrefs()).toEqual([]);
        press('all');
        expect(cardHrefs()).toEqual([]);
        load.isLoading = false;
        loading.page('all');
        expectShows('all');
        load.error = new Error('offline');
        loading.page('all');
        expect(cardHrefs()).toEqual([]);
        press('active');
        load.error = null;
        loading.page('active');
        expectShows('active');

        // Every render of every card, shown or thrown away.
        const cardRenders = linkRenders.filter((href) =>
          href.includes('/core-contributors/person/'),
        );
        expect(cardRenders.length).toBeGreaterThan(100);
        expect(linkRenders).toEqual(cardRenders);
        const allowed = new Set<string>(Object.values(QUERY));
        for (const href of cardRenders) {
          const url = new URL(href, 'http://x');
          expect(url.searchParams.get('from')).toBe('list');
          expect(allowed.has(url.search)).toBe(true);
        }
      });
    });
  });
});
