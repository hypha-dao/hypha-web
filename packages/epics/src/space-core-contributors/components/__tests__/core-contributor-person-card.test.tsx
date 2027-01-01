// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreContributorPersonCard } from '@hypha-platform/core/client';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({
    dateTime: (date: Date) => date.toISOString().slice(0, 10),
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

vi.mock('../../../people/components/person-avatar', () => ({
  PersonAvatar: (props: { userName?: string }) => (
    <img alt={props.userName ?? ''} data-testid="contributor-avatar" />
  ),
}));

import { CoreContributorOverviewCard } from '../core-contributor-person-card';

const card: CoreContributorPersonCard = {
  person: {
    id: 7,
    slug: 'ada',
    name: 'Ada',
    surname: 'Member',
    nickname: null,
    avatarUrl: null,
    address: '0x0000000000000000000000000000000000000007',
  },
  roles: [
    {
      id: 1,
      spaceId: 1,
      spaceSlug: 'demo',
      documentId: 1,
      documentSlug: 'core-1',
      person: {
        id: 7,
        slug: 'ada',
        name: 'Ada',
        surname: 'Member',
        nickname: null,
        avatarUrl: null,
        address: '0x0000000000000000000000000000000000000007',
      },
      roleTitle: 'Community steward',
      durationValue: 6,
      durationUnit: 'months',
      frequency: 'monthly',
      compensationPeriod: 'month',
      payouts: [{ amount: '100', token: 'USDC' }],
      responsibilities: ['Host calls'],
      status: 'active',
      startsAt: '2026-01-01T00:00:00.000Z',
      endsAt: '2026-07-01T00:00:00.000Z',
      creatorPersonId: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      origin: { kind: 'app', clientLabel: null },
    },
  ],
};

const HREF = '/en/dho/demo/core-contributors/person/ada';

afterEach(cleanup);

describe('CoreContributorOverviewCard', () => {
  it('shows the last-update label it is given, inside the card link', () => {
    render(
      <CoreContributorOverviewCard
        card={card}
        href={HREF}
        lastUpdateLabel="Last update 2 hours ago"
      />,
    );

    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(HREF);
    expect(within(link).getByText('Ada Member')).toBeTruthy();
    expect(within(link).getByText('Community steward')).toBeTruthy();
    expect(
      within(link).getByTestId('core-contributor-last-update').textContent,
    ).toBe('Last update 2 hours ago');
    expect(within(link).getByText('coreContributorsOpen')).toBeTruthy();
  });

  it('renders no last-update element when there is no label', () => {
    for (const lastUpdateLabel of [undefined, null, '']) {
      const { unmount } = render(
        <CoreContributorOverviewCard
          card={card}
          href={HREF}
          lastUpdateLabel={lastUpdateLabel}
        />,
      );
      expect(screen.queryByTestId('core-contributor-last-update')).toBeNull();
      expect(screen.getByText('coreContributorsOpen')).toBeTruthy();
      unmount();
    }
  });

  it('shows a role that states no compensation the same way', () => {
    const { container } = render(
      <CoreContributorOverviewCard
        card={{
          ...card,
          roles: card.roles.map((role) => ({
            ...role,
            compensationPeriod: null,
            payouts: [],
          })),
        }}
        href={HREF}
      />,
    );

    const link = screen.getByRole('link');
    expect(within(link).getByText('Ada Member')).toBeTruthy();
    expect(within(link).getByText('Community steward')).toBeTruthy();
    expect(container.textContent).not.toMatch(/undefined|null/);
  });
});
