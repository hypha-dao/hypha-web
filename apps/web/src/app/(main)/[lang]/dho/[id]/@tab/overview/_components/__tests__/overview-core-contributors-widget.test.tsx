// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreContributorRecord } from '@hypha-platform/core/client';
import {
  coreContributorDisplayName,
  groupActiveCoreContributorsByPerson,
} from '@hypha-platform/core/client';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { count?: number }) =>
    values?.count != null ? `${key}:${values.count}` : key,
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

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return {
    ...actual,
    useMe: () => ({ person: { id: 1 } }),
  };
});

const contributors: CoreContributorRecord[] = [];

vi.mock('@hypha-platform/epics', () => ({
  PersonAvatar: (props: { userName?: string }) => (
    <img alt={props.userName ?? ''} data-testid="contributor-avatar" />
  ),
  CoreContributorOverviewCard: ({
    card,
    href,
  }: {
    card: { person: { name: string; surname: string } };
    href: string;
  }) => <a href={href}>{`${card.person.name} ${card.person.surname}`}</a>,
  useSpaceCoreContributors: () => ({
    overview: { spaceSlug: 'demo', contributors },
    isLoading: false,
    error: null,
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

function person(
  id: number,
  slug: string,
  name: string,
): CoreContributorRecord['person'] {
  return {
    id,
    slug,
    name,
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
): CoreContributorRecord {
  return {
    id,
    spaceId: 1,
    spaceSlug: 'demo',
    documentId: id,
    documentSlug: `core-${id}`,
    person: person(personId, `person-${personId}`, `Person${personId}`),
    roleTitle: title,
    durationValue: 6,
    durationUnit: 'months',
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

afterEach(() => {
  contributors.splice(0, contributors.length);
  cleanup();
});

describe('OverviewCoreContributorsWidget', () => {
  it('renders two, three, and four contributor cards', () => {
    const sets = [
      [role(1, 1, 'Steward'), role(2, 2, 'Facilitator')],
      [
        role(1, 1, 'Steward'),
        role(2, 2, 'Facilitator'),
        role(3, 3, 'Treasurer'),
      ],
      [
        role(1, 1, 'Steward'),
        role(2, 2, 'Facilitator'),
        role(3, 3, 'Treasurer'),
        role(4, 4, 'Scribe'),
      ],
    ];

    for (const set of sets) {
      contributors.splice(0, contributors.length, ...set);
      const { unmount } = render(
        <OverviewCoreContributorsWidget
          spaceSlug="demo"
          home="/en/dho/demo"
          lang="en"
        />,
      );
      const cards = groupActiveCoreContributorsByPerson(set);
      expect(cards).toHaveLength(set.length);
      for (const card of cards) {
        expect(
          screen.getByText(coreContributorDisplayName(card.person)),
        ).toBeTruthy();
        const link = screen.getByRole('link', {
          name: new RegExp(coreContributorDisplayName(card.person)),
        });
        expect(link.getAttribute('href')).toBe(
          `/en/dho/demo/core-contributors/person/${card.person.slug}`,
        );
      }
      unmount();
    }
  });

  it('shows Past roles (N) linking to the Past filter only when N > 0', () => {
    contributors.splice(
      0,
      contributors.length,
      role(1, 1, 'Steward'),
      role(2, 2, 'Facilitator', 'expired'),
      role(3, 2, 'Earlier facilitator', 'expired'),
      role(4, 3, 'Proposed', 'proposed'),
    );
    const { unmount } = render(
      <OverviewCoreContributorsWidget
        spaceSlug="demo"
        home="/en/dho/demo"
        lang="en"
      />,
    );
    const link = screen.getByTestId('core-contributors-past-link');
    expect(link.textContent).toBe('coreContributorsPastRoles:2');
    expect(link.getAttribute('href')).toBe(
      '/en/dho/demo/core-contributors?status=past',
    );
    unmount();

    contributors.splice(0, contributors.length, role(1, 1, 'Steward'));
    render(
      <OverviewCoreContributorsWidget
        spaceSlug="demo"
        home="/en/dho/demo"
        lang="en"
      />,
    );
    expect(screen.queryByTestId('core-contributors-past-link')).toBeNull();
  });
});
