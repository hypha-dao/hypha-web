// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreContributorRecord } from '@hypha-platform/core/client';
import messages from '../../../../../i18n/src/messages/en.json';
import fr from '../../../../../i18n/src/messages/fr.json';

const current: { role: CoreContributorRecord | undefined } = {
  role: undefined,
};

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
  PersonAvatar: () => null,
}));

vi.mock('../../../treasury/hooks/use-tokens', () => ({
  useTokens: () => ({ tokens: [], isLoading: false }),
}));

vi.mock('../../hooks/use-space-core-contributors', () => ({
  useSpaceCoreContributorByDocumentId: () => ({
    role: current.role,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

import { ProposalCoreContributorData } from '../proposal-core-contributor-data';

const LABEL = messages.CoreContributor.timeCommitment;

/** A proposed role; `timeCommitmentPercent` is set only when given. */
function role(
  timeCommitment: { percent: number | null } | 'never-saved',
): CoreContributorRecord {
  return {
    id: 1,
    spaceId: 1,
    spaceSlug: 'vault-test',
    documentId: 10,
    documentSlug: 'role-proposal',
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
    ...(timeCommitment === 'never-saved'
      ? {}
      : { timeCommitmentPercent: timeCommitment.percent }),
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '900', token: 'USDC' }],
    responsibilities: ['Lead weekly calls'],
    status: 'proposed',
    startsAt: null,
    endsAt: null,
    creatorPersonId: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

function renderProposal(
  locale: { code: string; messages: typeof messages } = {
    code: 'en',
    messages,
  },
) {
  return render(
    <NextIntlClientProvider
      locale={locale.code}
      messages={locale.messages}
      timeZone="UTC"
    >
      <ProposalCoreContributorData spaceSlug="vault-test" documentId={10} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  current.role = undefined;
  cleanup();
});

describe('proposal view: core contributor time commitment', () => {
  it.each([
    [1, '1%'],
    [65, '65%'],
    [100, '100%'],
  ])('shows a role of %s as %s, under its label', (percent, shown) => {
    current.role = role({ percent });
    renderProposal();

    const field = screen.getByTestId('core-contributor-time-commitment');
    expect(within(field).getByText(LABEL)).toBeTruthy();
    expect(within(field).getByText(shown)).toBeTruthy();
    expect(screen.getAllByText(LABEL)).toHaveLength(1);
  });

  it('shows it with the other role parameters, between the term and the compensation period', () => {
    current.role = role({ percent: 65 });
    renderProposal();

    const field = screen.getByTestId('core-contributor-time-commitment');
    const term = screen.getByText(messages.CoreContributor.term);
    const period = screen.getByText(
      messages.CoreContributor.compensationPeriod,
    );
    // Same grid, same cell shape as its neighbours.
    expect(field.parentElement).toBe(period.parentElement?.parentElement);
    expect(field.className).toBe(period.parentElement?.className);
    expect(
      term.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      field.compareDocumentPosition(period) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ['saved before the field existed', 'never-saved' as const],
    ['with no value', { percent: null }],
    ['with 0', { percent: 0 }],
    ['with 101', { percent: 101 }],
    ['with a fraction', { percent: 12.5 }],
  ])(
    'leaves the field out for a role %s, and still shows the rest',
    (_name, timeCommitment) => {
      current.role = role(timeCommitment);
      const { container } = renderProposal();

      expect(
        screen.queryAllByTestId('core-contributor-time-commitment'),
      ).toHaveLength(0);
      expect(screen.queryByText(LABEL)).toBeNull();
      // No "0%" and no placeholder either: nothing on the page is a percent.
      expect(container.textContent).not.toContain('%');
      expect(screen.getByText('Community steward')).toBeTruthy();
      expect(screen.getByText('900 USDC')).toBeTruthy();
      expect(screen.getByText('Lead weekly calls')).toBeTruthy();
      expect(
        screen.getByText(messages.CoreContributor.compensationPeriod),
      ).toBeTruthy();
    },
  );

  it('writes the percent the way the page language does', () => {
    current.role = role({ percent: 65 });
    renderProposal({
      code: 'fr',
      messages: fr as unknown as typeof messages,
    });

    const field = screen.getByTestId('core-contributor-time-commitment');
    expect(
      within(field).getByText(fr.CoreContributor.timeCommitment),
    ).toBeTruthy();
    expect(within(field).getByText('65 %')).toBeTruthy();
  });
});

describe('proposal view: optional core contributor compensation', () => {
  const PERIOD = 'core-contributor-compensation-period';
  const COMPENSATION = 'core-contributor-compensation';
  const PERIOD_LABEL = messages.CoreContributor.compensationPeriod;
  const COMPENSATION_LABEL = messages.CoreContributor.compensation;

  it('shows no row for either when the role states neither, and still shows the rest', () => {
    current.role = {
      ...role({ percent: 65 }),
      compensationPeriod: null,
      payouts: [],
    };
    const { container } = renderProposal();

    expect(screen.queryAllByTestId(PERIOD)).toHaveLength(0);
    expect(screen.queryAllByTestId(COMPENSATION)).toHaveLength(0);
    expect(screen.queryByText(PERIOD_LABEL)).toBeNull();
    expect(screen.queryByText(COMPENSATION_LABEL)).toBeNull();
    // No leftover value either: no period text, no empty list, no "undefined".
    for (const period of Object.values(messages.CoreContributor.periods)) {
      expect(screen.queryByText(period)).toBeNull();
    }
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
    expect(container.querySelectorAll('ul:empty')).toHaveLength(0);

    expect(screen.getByText('Community steward')).toBeTruthy();
    expect(screen.getByText('65%')).toBeTruthy();
    expect(screen.getByText('Lead weekly calls')).toBeTruthy();
    expect(
      screen.getByText(messages.CoreContributor.responsibilities),
    ).toBeTruthy();
  });

  it('shows the expected compensation alone when no period is stated', () => {
    current.role = { ...role({ percent: 65 }), compensationPeriod: null };
    renderProposal();

    expect(screen.queryAllByTestId(PERIOD)).toHaveLength(0);
    expect(screen.queryByText(PERIOD_LABEL)).toBeNull();
    const compensation = screen.getByTestId(COMPENSATION);
    expect(within(compensation).getByText(COMPENSATION_LABEL)).toBeTruthy();
    expect(within(compensation).getByText('900 USDC')).toBeTruthy();
  });

  it('shows the period alone when no expected compensation is stated', () => {
    current.role = { ...role({ percent: 65 }), payouts: [] };
    renderProposal();

    expect(screen.queryAllByTestId(COMPENSATION)).toHaveLength(0);
    expect(screen.queryByText(COMPENSATION_LABEL)).toBeNull();
    const period = screen.getByTestId(PERIOD);
    expect(within(period).getByText(PERIOD_LABEL)).toBeTruthy();
    expect(
      within(period).getByText(messages.CoreContributor.periods.month),
    ).toBeTruthy();
  });

  it('shows both, as before, for a role that states both', () => {
    current.role = role({ percent: 65 });
    renderProposal();

    expect(
      within(screen.getByTestId(PERIOD)).getByText(
        messages.CoreContributor.periods.month,
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId(COMPENSATION)).getByText('900 USDC'),
    ).toBeTruthy();
  });
});
