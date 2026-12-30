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
import type { CoreContributorRecord } from '@hypha-platform/core/client';

type Detail = {
  spaceSlug: string;
  person: CoreContributorRecord['person'];
  roles: CoreContributorRecord[];
  updates: [];
};

const current: { detail: Detail | null } = { detail: null };

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useFormatter: () => ({
    dateTime: (date: Date) => date.toISOString().slice(0, 10),
  }),
  useTranslations: () => (key: string, values?: { name?: string }) => {
    if (key === 'detailIntro') {
      return `${values?.name} holds this core contributor role`;
    }
    if (key === 'viewProposal') return 'View proposal';
    if (key === 'payoutRow') {
      const row = values as { amount?: string; token?: string } | undefined;
      return `${row?.amount} ${row?.token}`;
    }
    if (key.startsWith('statuses.')) return key.slice('statuses.'.length);
    return key;
  },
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

vi.mock('@hypha-platform/ui', () => ({
  Button: ({
    children,
    asChild,
  }: {
    children: React.ReactNode;
    asChild?: boolean;
  }) => (asChild ? children : <button type="button">{children}</button>),
}));

vi.mock('../../../people/components/person-avatar', () => ({
  PersonAvatar: (props: { userName?: string }) => (
    <img alt={props.userName ?? ''} data-testid="contributor-avatar" />
  ),
}));

vi.mock('../../../treasury/hooks/use-tokens', () => ({
  useTokens: () => ({ tokens: [], isLoading: false }),
}));

vi.mock('../../hooks/use-space-core-contributors', () => ({
  useSpaceCoreContributorDetail: () => ({
    detail: current.detail,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

import { SpaceCoreContributorDetail } from '../space-core-contributor-detail';

function person(): CoreContributorRecord['person'] {
  return {
    id: 7,
    slug: 'ada',
    name: 'Ada',
    surname: 'Member',
    nickname: null,
    avatarUrl: null,
    address: '0x0000000000000000000000000000000000000007',
  };
}

function role(input: {
  id: number;
  title: string;
  status: CoreContributorRecord['status'];
  amount: string;
  responsibility: string;
  documentSlug?: string | null;
  startsAt?: string;
  endsAt?: string;
}): CoreContributorRecord {
  return {
    id: input.id,
    spaceId: 1,
    spaceSlug: 'vault-test',
    documentId: input.id,
    documentSlug: input.documentSlug ?? null,
    person: person(),
    roleTitle: input.title,
    durationValue: 6,
    durationUnit: 'months',
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: input.amount, token: 'USDC' }],
    responsibilities: [input.responsibility],
    status: input.status,
    startsAt: input.startsAt ?? '2026-01-01T00:00:00.000Z',
    endsAt: input.endsAt ?? '2026-07-01T00:00:00.000Z',
    creatorPersonId: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

const active = role({
  id: 1,
  title: 'Community steward',
  status: 'active',
  amount: '900',
  responsibility: 'Lead weekly calls',
  documentSlug: 'active-proposal',
});
const expired = role({
  id: 2,
  title: 'Facilitator',
  status: 'expired',
  amount: '200',
  responsibility: 'Write meeting notes',
  documentSlug: 'expired-proposal',
  startsAt: '2025-01-01T00:00:00.000Z',
  endsAt: '2025-07-01T00:00:00.000Z',
});
const proposed = role({
  id: 3,
  title: 'Scribe',
  status: 'proposed',
  amount: '50',
  responsibility: 'Draft the handbook',
});
const rejected = role({
  id: 4,
  title: 'Treasurer',
  status: 'rejected',
  amount: '10',
  responsibility: 'Pilot the treasury',
});

function detailWith(
  roles: CoreContributorRecord[],
): NonNullable<typeof current.detail> {
  return {
    spaceSlug: 'vault-test',
    person: person(),
    roles,
    updates: [],
  };
}

afterEach(() => {
  current.detail = null;
  cleanup();
});

describe('SpaceCoreContributorDetail role details toggle', () => {
  function historyDetails() {
    return within(
      screen.getByTestId('core-contributor-role-history'),
    ).getAllByTestId('core-contributor-role-details') as HTMLDetailsElement[];
  }

  it('gives every non-active role a labelled summary, and active roles none', () => {
    current.detail = detailWith([active, expired, proposed, rejected]);
    render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );

    const details = historyDetails();
    expect(details).toHaveLength(3);
    for (const item of details) {
      expect(item.tagName).toBe('DETAILS');
      // The summary has to be the first child for the browser to use it
      // instead of its own "Details" label.
      const summary = item.firstElementChild as HTMLElement;
      expect(summary.tagName).toBe('SUMMARY');
      expect(within(summary).getByText('showDetails')).toBeTruthy();
      expect(within(summary).getByText('hideDetails')).toBeTruthy();
      expect(item.querySelectorAll('summary')).toHaveLength(1);
    }

    const activeItem = within(
      screen.getByTestId('core-contributor-role-history'),
    )
      .getByText('Community steward')
      .closest('li');
    expect(activeItem?.querySelector('details')).toBeNull();
  });

  it('starts collapsed and expands and collapses from the summary', () => {
    current.detail = detailWith([active, expired]);
    render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );

    const [item] = historyDetails();
    const summary = item!.querySelector('summary')!;
    expect(item!.open).toBe(false);

    fireEvent.click(summary);
    expect(item!.open).toBe(true);

    fireEvent.click(summary);
    expect(item!.open).toBe(false);
  });

  it('keeps the summary reachable by keyboard: a native summary, not taken out of the tab order', () => {
    current.detail = detailWith([expired]);
    render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );

    const summary = historyDetails()[0]!.querySelector('summary')!;
    expect(summary.tagName).toBe('SUMMARY');
    expect(summary.hasAttribute('tabindex')).toBe(false);
    expect(summary.hasAttribute('aria-hidden')).toBe(false);
    expect(summary.hasAttribute('inert')).toBe(false);
  });

  it('holds the role fields and the proposal link in the expandable part, not in the summary', () => {
    current.detail = detailWith([active, expired]);
    render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );

    const [item] = historyDetails();
    const summary = item!.querySelector('summary')!;
    const responsibility = within(item!).getByText('Write meeting notes');
    const payout = within(item!).getByText('200 USDC');
    const proposal = within(item!).getByRole('link', {
      name: 'View proposal',
    });
    for (const node of [responsibility, payout, proposal]) {
      expect(summary.contains(node)).toBe(false);
    }
    expect(proposal.getAttribute('href')).toBe(
      '/en/dho/vault-test/agreements/proposal/expired-proposal',
    );
  });
});

describe('SpaceCoreContributorDetail role history', () => {
  it('lets non-active compensation and responsibilities be viewed, links the expired proposal, and shows active details once', () => {
    current.detail = detailWith([active, expired, proposed, rejected]);
    render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );

    const history = screen.getByTestId('core-contributor-role-history');
    expect(within(history).getByText('Write meeting notes')).toBeTruthy();
    expect(within(history).getByText('200 USDC')).toBeTruthy();
    expect(within(history).getByText('Draft the handbook')).toBeTruthy();
    expect(within(history).getByText('50 USDC')).toBeTruthy();
    expect(within(history).getByText('Pilot the treasury')).toBeTruthy();
    expect(within(history).getByText('10 USDC')).toBeTruthy();

    const expiredLink = within(history).getByRole('link', {
      name: 'View proposal',
    });
    expect(expiredLink.getAttribute('href')).toBe(
      '/en/dho/vault-test/agreements/proposal/expired-proposal',
    );

    expect(screen.getAllByText('Lead weekly calls')).toHaveLength(1);
    expect(screen.getAllByText('900 USDC')).toHaveLength(1);
    expect(within(history).queryByText('Lead weekly calls')).toBeNull();
  });

  it('shows the holds-this-role intro only when there is an active role', () => {
    current.detail = detailWith([active, expired]);
    const { unmount } = render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );
    expect(
      screen.getByText('Ada Member holds this core contributor role'),
    ).toBeTruthy();
    unmount();

    current.detail = detailWith([expired, proposed, rejected]);
    render(
      <SpaceCoreContributorDetail spaceSlug="vault-test" personSlug="ada" />,
    );
    expect(
      screen.queryByText('Ada Member holds this core contributor role'),
    ).toBeNull();
  });
});
