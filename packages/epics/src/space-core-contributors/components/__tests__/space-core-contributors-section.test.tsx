// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreContributorRecord } from '@hypha-platform/core/client';

const replace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({
    dateTime: (date: Date) => date.toISOString().slice(0, 10),
    number: (value: number) => new Intl.NumberFormat('en').format(value),
  }),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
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

afterEach(() => {
  contributors.splice(0, contributors.length);
  load.isLoading = false;
  load.error = null;
  cleanup();
  replace.mockReset();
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

    const { unmount: unmountActive } = render(
      <SpaceCoreContributorsSection
        spaceSlug="demo"
        lang="en"
        status="active"
      />,
    );
    expect(screen.getByText('Person1 Member')).toBeTruthy();
    expect(screen.queryByText('Person2 Member')).toBeNull();
    expect(screen.queryByText('Person3 Member')).toBeNull();
    expect(screen.queryByText('Person4 Member')).toBeNull();
    unmountActive();

    const { unmount: unmountPast } = render(
      <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status="past" />,
    );
    const pastNames = screen
      .getAllByRole('link')
      .map((node) => node.textContent ?? '');
    expect(pastNames[0]).toContain('Person3 Member');
    expect(pastNames[1]).toContain('Person2 Member');
    expect(screen.getAllByTestId('core-contributor-ended-tag').length).toBe(2);
    expect(screen.queryByText('Person1 Member')).toBeNull();
    expect(screen.queryByText('Person4 Member')).toBeNull();
    unmountPast();

    render(
      <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status="all" />,
    );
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
    const active = render(
      <SpaceCoreContributorsSection
        spaceSlug="demo"
        lang="en"
        status="active"
      />,
    );
    // Active is the default tab, so only the origin is named.
    expect(cardHrefs()).toEqual([`${PERSON}/person-1?from=list`]);
    active.unmount();

    seed();
    const past = render(
      <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status="past" />,
    );
    expect(cardHrefs()).toEqual([`${PERSON}/person-2?from=list&status=past`]);
    past.unmount();

    seed();
    render(
      <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status="all" />,
    );
    // Active and past cards alike lead back to All, the tab they were on.
    expect(cardHrefs()).toEqual([
      `${PERSON}/person-1?from=list&status=all`,
      `${PERSON}/person-2?from=list&status=all`,
    ]);
  });

  it('uses the existing empty-state when there are no matching roles', () => {
    render(
      <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status="past" />,
    );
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
      render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="active"
        />,
      );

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
        const { unmount } = render(
          <SpaceCoreContributorsSection
            spaceSlug="demo"
            lang="en"
            status={status}
          />,
        );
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
      const { unmount } = render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="active"
        />,
      );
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
      render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="all"
        />,
      );
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive(0)',
        'filterPast(0)',
        'filterAll(0)',
      ]);
    });

    it('shows no count while loading or when the list failed to load, rather than a wrong zero', () => {
      seedMixed();
      load.isLoading = true;
      const { unmount } = render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="active"
        />,
      );
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive',
        'filterPast',
        'filterAll',
      ]);
      unmount();

      load.isLoading = false;
      load.error = new Error('offline');
      render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="active"
        />,
      );
      expect(screen.getByText('listLoadError')).toBeTruthy();
      expect(STATUSES.map((status) => tab(status).textContent)).toEqual([
        'filterActive',
        'filterPast',
        'filterAll',
      ]);
    });

    it('keeps the same behaviour: choosing a filter replaces the URL, Active without a query', () => {
      seedMixed();
      render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="active"
        />,
      );

      fireEvent.mouseDown(tab('past'), { button: 0 });
      expect(replace).toHaveBeenLastCalledWith(
        '/en/dho/demo/core-contributors?status=past',
        { scroll: false },
      );
      fireEvent.mouseDown(tab('all'), { button: 0 });
      expect(replace).toHaveBeenLastCalledWith(
        '/en/dho/demo/core-contributors?status=all',
        { scroll: false },
      );
      expect(replace).toHaveBeenCalledTimes(2);
    });

    describe('the open tab and the card links move together', () => {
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

      it('switches the tab, its cards and their links on the click, before the page has answered', () => {
        seedMixed();
        render(
          <SpaceCoreContributorsSection
            spaceSlug="demo"
            lang="en"
            status="active"
          />,
        );
        expectShows('active');

        // The page still says Active: `replace` is a stub, so nothing comes
        // back. This is the moment a quick click used to find Active's cards.
        fireEvent.mouseDown(tab('past'), { button: 0 });
        expectShows('past');
        fireEvent.mouseDown(tab('all'), { button: 0 });
        expectShows('all');
        fireEvent.mouseDown(tab('active'), { button: 0 });
        expectShows('active');
      });

      it('never shows a card link without the list it is on, on any tab or on the way between them', () => {
        seedMixed();
        const seen: string[] = [];
        const collect = () => seen.push(...cardHrefs());
        const view = render(
          <SpaceCoreContributorsSection
            spaceSlug="demo"
            lang="en"
            status="active"
          />,
        );
        collect();
        for (const next of ['past', 'all', 'active', 'all', 'past'] as const) {
          // On the click, with the page not yet caught up.
          fireEvent.mouseDown(tab(next), { button: 0 });
          collect();
          // And once it has.
          view.rerender(
            <SpaceCoreContributorsSection
              spaceSlug="demo"
              lang="en"
              status={next}
            />,
          );
          collect();
        }
        expect(seen.length).toBeGreaterThan(20);
        for (const href of seen) {
          expect(new URL(href, 'http://x').searchParams.get('from')).toBe(
            'list',
          );
        }
      });

      it('stays on the chosen tab when the page catches up, and follows the page when its tab changes by itself', () => {
        seedMixed();
        const view = render(
          <SpaceCoreContributorsSection
            spaceSlug="demo"
            lang="en"
            status="active"
          />,
        );
        const page = (status: (typeof STATUSES)[number]) =>
          view.rerender(
            <SpaceCoreContributorsSection
              spaceSlug="demo"
              lang="en"
              status={status}
            />,
          );

        fireEvent.mouseDown(tab('past'), { button: 0 });
        // An unrelated re-render, the page still on Active: the choice holds.
        page('active');
        expectShows('past');
        // The page lands on the chosen tab.
        page('past');
        expectShows('past');
        // The URL moved without a click here (a link, the browser's history).
        page('all');
        expectShows('all');
        page('active');
        expectShows('active');
        expect(replace).toHaveBeenCalledTimes(1);
      });
    });

    it('goes back to Active without a status in the URL', () => {
      seedMixed();
      render(
        <SpaceCoreContributorsSection
          spaceSlug="demo"
          lang="en"
          status="all"
        />,
      );
      fireEvent.mouseDown(tab('active'), { button: 0 });
      expect(replace).toHaveBeenLastCalledWith(
        '/en/dho/demo/core-contributors',
        {
          scroll: false,
        },
      );
    });
  });
});
