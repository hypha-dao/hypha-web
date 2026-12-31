// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreContributorRecord } from '@hypha-platform/core/client';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

const state = vi.hoisted(() => ({
  contributors: [] as unknown[],
  latestUpdateAtByPersonId: undefined as Record<number, string> | undefined,
  isLoading: false,
  error: null as Error | null,
  relativeTime: [] as { date: Date; now: Date }[],
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { when?: string }) =>
    values?.when != null ? `${key}:${values.when}` : key,
  useNow: () => NOW,
  useFormatter: () => ({
    relativeTime: (date: Date, now: Date) => {
      state.relativeTime.push({ date, now });
      const hours = Math.round((now.getTime() - date.getTime()) / HOUR_MS);
      return `${hours}h ago`;
    },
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

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return {
    ...actual,
    useMe: () => ({ person: { id: 1 } }),
  };
});

vi.mock('@hypha-platform/epics', () => ({
  CoreContributorOverviewCard: ({
    card,
    href,
    lastUpdateLabel,
  }: {
    card: {
      person: { name: string; surname: string; avatarUrl: string | null };
      roles: { roleTitle: string; timeCommitmentPercent?: number | null }[];
    };
    href: string;
    lastUpdateLabel?: string | null;
  }) => (
    <a href={href} data-testid="contributor-card">
      {card.person.avatarUrl ? (
        <img
          src={card.person.avatarUrl}
          alt={`${card.person.name} ${card.person.surname}`}
        />
      ) : null}
      <span>{`${card.person.name} ${card.person.surname}`}</span>
      <span>{card.roles.map((role) => role.roleTitle).join(', ')}</span>
      {card.roles.map((role) =>
        role.timeCommitmentPercent == null ? null : (
          <span
            key={`${role.roleTitle}-${role.timeCommitmentPercent}`}
          >{`${role.timeCommitmentPercent}%`}</span>
        ),
      )}
      {lastUpdateLabel ? (
        <span data-testid="last-update">{lastUpdateLabel}</span>
      ) : null}
    </a>
  ),
  useSpaceCoreContributors: () => ({
    overview: state.isLoading
      ? undefined
      : {
          spaceSlug: 'demo',
          contributors: state.contributors,
          latestUpdateAtByPersonId: state.latestUpdateAtByPersonId,
        },
    isLoading: state.isLoading,
    error: state.error,
  }),
}));

vi.mock('@web/hooks/use-members', () => ({
  useMembers: () => ({
    persons: { data: [{ id: 1 }] },
    isLoading: false,
  }),
}));

vi.mock('../overview-opening-hold', () => ({
  useOverviewOpeningHold: () => undefined,
}));

import { OverviewCoreContributorsWidget } from '../overview-core-contributors-widget';

const ACTIVE_HREF = '/en/dho/demo/core-contributors';
const PAST_HREF = '/en/dho/demo/core-contributors?status=past';

function person(
  id: number,
  slug: string,
  name: string,
  extras?: { surname?: string; avatarUrl?: string | null },
): CoreContributorRecord['person'] {
  return {
    id,
    slug,
    name,
    surname: extras?.surname ?? 'Member',
    nickname: null,
    avatarUrl: extras?.avatarUrl ?? null,
    address: `0x${id.toString().padStart(40, '0')}`,
  };
}

function role(
  id: number,
  personId: number,
  title: string,
  status: CoreContributorRecord['status'] = 'active',
  extras?: {
    name?: string;
    surname?: string;
    slug?: string;
    avatarUrl?: string | null;
    timeCommitmentPercent?: number;
  },
): CoreContributorRecord {
  const name = extras?.name ?? `Person${personId}`;
  const slug = extras?.slug ?? `person-${personId}`;
  return {
    id,
    spaceId: 1,
    spaceSlug: 'demo',
    documentId: id,
    documentSlug: `core-${id}`,
    person: person(personId, slug, name, {
      surname: extras?.surname,
      avatarUrl: extras?.avatarUrl,
    }),
    roleTitle: title,
    durationValue: 6,
    durationUnit: 'months',
    timeCommitmentPercent: extras?.timeCommitmentPercent,
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '100', token: 'USDC' }],
    responsibilities: ['Host calls'],
    status,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-07-01T00:00:00.000Z',
    creatorPersonId: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

const fourActive = [
  role(1, 1, 'Steward'),
  role(2, 2, 'Facilitator'),
  role(3, 3, 'Treasurer'),
  role(4, 4, 'Scribe'),
];

function renderWidget(input: {
  contributors?: CoreContributorRecord[];
  latestUpdateAtByPersonId?: Record<number, string>;
  isLoading?: boolean;
  error?: Error | null;
}) {
  state.contributors = input.contributors ?? [];
  state.latestUpdateAtByPersonId = input.latestUpdateAtByPersonId;
  state.isLoading = input.isLoading ?? false;
  state.error = input.error ?? null;
  return render(
    <OverviewCoreContributorsWidget
      spaceSlug="demo"
      home="/en/dho/demo"
      lang="en"
    />,
  );
}

function cardNames() {
  return screen
    .queryAllByTestId('contributor-card')
    .map((card) => within(card).getByText(/Member$/).textContent);
}

function seeMoreLink() {
  return screen.getByRole('link', { name: 'coreContributorsSeeMore' });
}

afterEach(() => {
  state.contributors = [];
  state.latestUpdateAtByPersonId = undefined;
  state.isLoading = false;
  state.error = null;
  state.relativeTime = [];
  cleanup();
});

describe('OverviewCoreContributorsWidget populated state', () => {
  const vladAvatar = 'https://cdn.example.test/avatar-vlad-qa-sentinel.png';
  const alexAvatar = 'https://cdn.example.test/avatar-alex-qa-sentinel.png';

  it('shows avatars, names, roles, time commitment, and See more', () => {
    renderWidget({
      contributors: [
        role(11, 11, 'QA sentinel steward', 'active', {
          name: 'Vlad-qa-sentinel',
          surname: 'Hramtsov-sentinel',
          slug: 'vlad-qa-sentinel',
          avatarUrl: vladAvatar,
          timeCommitmentPercent: 80,
        }),
        role(12, 12, 'QA sentinel facilitator', 'active', {
          name: 'Alex-qa-sentinel',
          surname: 'Prate-sentinel',
          slug: 'alex-qa-sentinel',
          avatarUrl: alexAvatar,
          timeCommitmentPercent: 50,
        }),
      ],
    });

    expect(screen.queryByText('emptyAll')).toBeNull();
    const cards = screen.getAllByTestId('contributor-card');
    expect(cards).toHaveLength(2);
    expect(
      screen
        .getByRole('img', { name: 'Vlad-qa-sentinel Hramtsov-sentinel' })
        .getAttribute('src'),
    ).toBe(vladAvatar);
    expect(
      screen
        .getByRole('img', { name: 'Alex-qa-sentinel Prate-sentinel' })
        .getAttribute('src'),
    ).toBe(alexAvatar);
    expect(screen.getByText('Vlad-qa-sentinel Hramtsov-sentinel')).toBeTruthy();
    expect(screen.getByText('Alex-qa-sentinel Prate-sentinel')).toBeTruthy();
    expect(screen.getByText('QA sentinel steward')).toBeTruthy();
    expect(screen.getByText('QA sentinel facilitator')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(seeMoreLink().getAttribute('href')).toBe(ACTIVE_HREF);
    expect(cards[0]!.getAttribute('href')).toBe(
      '/en/dho/demo/core-contributors/person/vlad-qa-sentinel',
    );
    expect(cards[1]!.getAttribute('href')).toBe(
      '/en/dho/demo/core-contributors/person/alex-qa-sentinel',
    );
  });
});

describe('OverviewCoreContributorsWidget empty state', () => {
  it('keeps the title and propose button and omits the helper sentence', () => {
    renderWidget({});
    expect(screen.getByText('emptyAll')).toBeTruthy();
    expect(screen.queryByText('coreContributorsEmpty')).toBeNull();
    expect(screen.queryByText('coreContributorsEmptyBody')).toBeNull();
    expect(document.querySelector('p')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'coreContributorsCreate' }),
    ).toBeTruthy();
  });
});

describe('OverviewCoreContributorsWidget cards', () => {
  it('shows at most two cards, however many active contributors there are', () => {
    for (const [count, shown] of [
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 2],
    ] as const) {
      const { unmount } = renderWidget({
        contributors: fourActive.slice(0, count),
      });
      expect(screen.queryAllByTestId('contributor-card')).toHaveLength(shown);
      unmount();
    }
  });

  it('shows the two contributors who posted an update most recently, newest first', () => {
    renderWidget({
      contributors: fourActive,
      latestUpdateAtByPersonId: {
        1: '2026-06-10T09:00:00.000Z',
        2: '2026-06-15T09:00:00.000Z',
        3: '2026-06-15T11:00:00.000Z',
        4: '2026-06-01T00:00:00.000Z',
      },
    });

    expect(cardNames()).toEqual(['Person3 Member', 'Person2 Member']);
    expect(
      screen
        .getAllByTestId('contributor-card')
        .map((card) => card.getAttribute('href')),
    ).toEqual([
      // No `from`: a person opened from the overview leads back to it.
      '/en/dho/demo/core-contributors/person/person-3',
      '/en/dho/demo/core-contributors/person/person-2',
    ]);
  });

  it('puts contributors with no update after those with one', () => {
    renderWidget({
      contributors: fourActive,
      latestUpdateAtByPersonId: { 4: '2025-01-01T00:00:00.000Z' },
    });

    expect(cardNames()).toEqual(['Person4 Member', 'Person1 Member']);
  });

  it('breaks equal update times, and the no-update group, by person id', () => {
    const shuffled = [
      role(4, 4, 'Scribe'),
      role(2, 2, 'Facilitator'),
      role(3, 3, 'Treasurer'),
      role(1, 1, 'Steward'),
    ];
    const { unmount } = renderWidget({
      contributors: shuffled,
      latestUpdateAtByPersonId: {
        2: '2026-06-15T09:00:00.000Z',
        3: '2026-06-15T09:00:00.000Z',
        4: '2026-06-15T09:00:00.000Z',
      },
    });
    expect(cardNames()).toEqual(['Person2 Member', 'Person3 Member']);
    unmount();

    renderWidget({ contributors: shuffled });
    expect(cardNames()).toEqual(['Person1 Member', 'Person2 Member']);
  });

  it('leaves past, proposed and rejected roles out of the cards', () => {
    renderWidget({
      contributors: [
        role(1, 1, 'Steward'),
        role(2, 2, 'Facilitator', 'expired'),
        role(3, 3, 'Proposed', 'proposed'),
        role(4, 4, 'Rejected', 'rejected'),
      ],
      latestUpdateAtByPersonId: {
        2: '2026-06-15T11:00:00.000Z',
        3: '2026-06-15T11:30:00.000Z',
        4: '2026-06-15T11:45:00.000Z',
      },
    });

    expect(cardNames()).toEqual(['Person1 Member']);
  });
});

describe('OverviewCoreContributorsWidget last update', () => {
  it('labels a card with how long ago its contributor last posted an update', () => {
    renderWidget({
      contributors: fourActive,
      latestUpdateAtByPersonId: {
        1: '2026-06-15T10:00:00.000Z',
        2: '2026-06-15T07:00:00.000Z',
      },
    });

    const [first, second] = screen.getAllByTestId('contributor-card');
    expect(within(first!).getByTestId('last-update').textContent).toBe(
      'coreContributorsLastUpdate:2h ago',
    );
    expect(within(second!).getByTestId('last-update').textContent).toBe(
      'coreContributorsLastUpdate:5h ago',
    );
    expect(state.relativeTime.map((call) => call.now)).toEqual([NOW, NOW]);
  });

  it('leaves the label out for a contributor with no update', () => {
    renderWidget({
      contributors: fourActive,
      latestUpdateAtByPersonId: { 3: '2026-06-15T11:00:00.000Z' },
    });

    const [withUpdate, withoutUpdate] =
      screen.getAllByTestId('contributor-card');
    expect(within(withUpdate!).getByTestId('last-update').textContent).toBe(
      'coreContributorsLastUpdate:1h ago',
    );
    expect(within(withoutUpdate!).queryByTestId('last-update')).toBeNull();
    expect(state.relativeTime).toHaveLength(1);
  });

  it('shows no label at all when the response carries no update times', () => {
    renderWidget({ contributors: fourActive });

    expect(screen.getAllByTestId('contributor-card')).toHaveLength(2);
    expect(screen.queryByTestId('last-update')).toBeNull();
    expect(state.relativeTime).toEqual([]);
  });

  it('never reads an update stamped ahead of this clock as a future time', () => {
    renderWidget({
      contributors: [role(1, 1, 'Steward')],
      latestUpdateAtByPersonId: { 1: '2026-06-15T12:00:30.000Z' },
    });

    expect(screen.getByTestId('last-update').textContent).toBe(
      'coreContributorsLastUpdate:0h ago',
    );
    expect(state.relativeTime).toEqual([{ date: NOW, now: NOW }]);
  });
});

describe('OverviewCoreContributorsWidget See more', () => {
  it('opens the Core contributors page on the Active tab, as a button in the header', () => {
    renderWidget({ contributors: fourActive });

    const link = seeMoreLink();
    // Active is the list's default, so the link carries no status.
    expect(link.getAttribute('href')).toBe(ACTIVE_HREF);
    expect(link.getAttribute('href')).not.toContain('status=');
    const heading = screen.getByRole('heading', {
      name: 'coreContributorsTitle',
    });
    expect(heading.parentElement?.parentElement?.contains(link)).toBe(true);
  });

  it('opens Active whenever someone holds a role now, whatever else the space has', () => {
    renderWidget({
      contributors: [
        role(1, 1, 'Steward'),
        role(2, 2, 'Facilitator', 'expired'),
        role(3, 1, 'Earlier steward', 'expired'),
        role(4, 3, 'Scribe', 'proposed'),
        role(5, 4, 'Treasurer', 'rejected'),
      ],
    });

    expect(cardNames()).toEqual(['Person1 Member']);
    expect(seeMoreLink().getAttribute('href')).toBe(ACTIVE_HREF);
  });

  it('opens Past when the space has only past roles, so the list is not empty', () => {
    renderWidget({
      contributors: [
        role(2, 2, 'Facilitator', 'expired'),
        role(3, 2, 'Earlier facilitator', 'expired'),
      ],
      latestUpdateAtByPersonId: { 2: '2026-06-15T11:00:00.000Z' },
    });

    expect(screen.getByText('emptyAll')).toBeTruthy();
    expect(screen.queryByText('coreContributorsEmptyBody')).toBeNull();
    expect(screen.queryAllByTestId('contributor-card')).toEqual([]);
    expect(seeMoreLink().getAttribute('href')).toBe(PAST_HREF);
    // The old "Past roles (N)" text link is gone, and nothing replaces it.
    expect(
      screen
        .getAllByRole('link')
        .map((link) => link.textContent)
        .sort(),
    ).toEqual(['coreContributorsCreate', 'coreContributorsSeeMore']);
  });

  it('still opens Past when the only other roles are proposed or rejected', () => {
    renderWidget({
      contributors: [
        role(2, 2, 'Facilitator', 'expired'),
        role(4, 3, 'Scribe', 'proposed'),
        role(5, 4, 'Treasurer', 'rejected'),
      ],
    });

    expect(seeMoreLink().getAttribute('href')).toBe(PAST_HREF);
  });

  it('opens Active when nothing would be listed under Past either', () => {
    const empty = renderWidget({});
    expect(screen.getByText('emptyAll')).toBeTruthy();
    expect(screen.queryByText('coreContributorsEmptyBody')).toBeNull();
    expect(seeMoreLink().getAttribute('href')).toBe(ACTIVE_HREF);
    empty.unmount();

    // Proposed and rejected roles are on no tab: Active stays the default.
    const pending = renderWidget({
      contributors: [
        role(4, 3, 'Scribe', 'proposed'),
        role(5, 4, 'Treasurer', 'rejected'),
      ],
    });
    expect(seeMoreLink().getAttribute('href')).toBe(ACTIVE_HREF);
    pending.unmount();

    const loading = renderWidget({ isLoading: true });
    expect(seeMoreLink().getAttribute('href')).toBe(ACTIVE_HREF);
    loading.unmount();

    renderWidget({ error: new Error('load failed') });
    expect(screen.getByText('coreContributorsError')).toBeTruthy();
    expect(seeMoreLink().getAttribute('href')).toBe(ACTIVE_HREF);
  });

  it('never opens the All tab', () => {
    for (const contributors of [
      fourActive,
      [role(2, 2, 'Facilitator', 'expired')],
      [role(1, 1, 'Steward'), role(2, 2, 'Facilitator', 'expired')],
      [],
    ]) {
      const { unmount } = renderWidget({ contributors });
      expect(seeMoreLink().getAttribute('href')).not.toContain('status=all');
      unmount();
    }
  });
});
