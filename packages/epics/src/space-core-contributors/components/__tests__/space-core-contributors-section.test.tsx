// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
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

vi.mock('../../hooks/use-space-core-contributors', () => ({
  useSpaceCoreContributors: () => ({
    overview: { spaceSlug: 'demo', contributors },
    isLoading: false,
    error: null,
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

vi.mock('../../../network-map/lib/segmented-control-styles', () => ({
  segmentedListClass: '',
  segmentedTriggerClass: '',
}));

vi.mock('@hypha-platform/ui', () => ({
  Tabs: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <div data-testid="tabs" data-value={value}>
      {children}
    </div>
  ),
  TabsList: ({ children }: { children: React.ReactNode }) => (
    <div role="tablist">{children}</div>
  ),
  TabsTrigger: ({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
  }) => <button type="button">{`${value}:${children}`}</button>,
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

  it('uses the existing empty-state when there are no matching roles', () => {
    render(
      <SpaceCoreContributorsSection spaceSlug="demo" lang="en" status="past" />,
    );
    expect(screen.getByTestId('empty').textContent).toBe('emptyPast');
  });
});
