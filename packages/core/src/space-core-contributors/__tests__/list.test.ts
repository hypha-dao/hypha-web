import { describe, expect, it } from 'vitest';
import { spaceCoreContributorsHref } from '../href';
import {
  countPastCoreContributorRoles,
  groupCoreContributorsForList,
  groupPastCoreContributorsByPerson,
  parseCoreContributorListStatus,
  roleMatchesCoreContributorListStatus,
  sortCoreContributorRolesForHistory,
} from '../list';
import type { CoreContributorRecord } from '../types';

function person(id: number, slug: string): CoreContributorRecord['person'] {
  return {
    id,
    slug,
    name: `Person${id}`,
    surname: 'Member',
    nickname: null,
    avatarUrl: null,
    address: `0x${id.toString().padStart(40, '0')}`,
  };
}

function role(input: {
  id: number;
  personId: number;
  title: string;
  status?: CoreContributorRecord['status'];
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt?: string;
}): CoreContributorRecord {
  return {
    id: input.id,
    spaceId: 1,
    spaceSlug: 'demo',
    documentId: input.id,
    documentSlug: `core-${input.id}`,
    person: person(input.personId, `person-${input.personId}`),
    roleTitle: input.title,
    durationValue: 6,
    durationUnit: 'months',
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '100', token: 'USDC' }],
    responsibilities: ['Host calls'],
    status: input.status ?? 'active',
    startsAt:
      input.startsAt === undefined
        ? '2026-01-01T00:00:00.000Z'
        : input.startsAt,
    endsAt:
      input.endsAt === undefined ? '2026-07-01T00:00:00.000Z' : input.endsAt,
    creatorPersonId: 1,
    createdAt: input.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

const mixed: CoreContributorRecord[] = [
  role({ id: 1, personId: 1, title: 'Steward' }),
  role({
    id: 2,
    personId: 2,
    title: 'Facilitator',
    status: 'expired',
    startsAt: '2025-01-01T00:00:00.000Z',
    endsAt: '2025-07-01T00:00:00.000Z',
  }),
  role({
    id: 3,
    personId: 3,
    title: 'Proposed steward',
    status: 'proposed',
  }),
  role({
    id: 4,
    personId: 2,
    title: 'Earlier facilitator',
    status: 'expired',
    startsAt: '2024-01-01T00:00:00.000Z',
    endsAt: '2024-06-01T00:00:00.000Z',
  }),
  role({
    id: 5,
    personId: 4,
    title: 'Rejected steward',
    status: 'rejected',
  }),
];

describe('parseCoreContributorListStatus', () => {
  it('defaults unknown and missing values to active', () => {
    expect(parseCoreContributorListStatus(undefined)).toBe('active');
    expect(parseCoreContributorListStatus(null)).toBe('active');
    expect(parseCoreContributorListStatus('')).toBe('active');
    expect(parseCoreContributorListStatus('proposed')).toBe('active');
    expect(parseCoreContributorListStatus('expired')).toBe('active');
    expect(parseCoreContributorListStatus('past')).toBe('past');
    expect(parseCoreContributorListStatus('all')).toBe('all');
  });
});

describe('countPastCoreContributorRoles', () => {
  it('counts expired roles only, not proposed or rejected', () => {
    expect(countPastCoreContributorRoles(mixed)).toBe(2);
    expect(countPastCoreContributorRoles([])).toBe(0);
  });
});

describe('groupPastCoreContributorsByPerson', () => {
  it('omits proposed and rejected, groups people, and sorts newest-ended first', () => {
    const cards = groupPastCoreContributorsByPerson(mixed);
    expect(cards.map((card) => card.person.slug)).toEqual(['person-2']);
    expect(cards[0]?.roles.map((row) => row.roleTitle)).toEqual([
      'Facilitator',
      'Earlier facilitator',
    ]);
  });

  it('orders people by the newest ended role, not by first appearance', () => {
    const cards = groupPastCoreContributorsByPerson([
      role({
        id: 10,
        personId: 10,
        title: 'Old steward',
        status: 'expired',
        endsAt: '2024-01-01T00:00:00.000Z',
      }),
      role({
        id: 11,
        personId: 11,
        title: 'Recent steward',
        status: 'expired',
        endsAt: '2026-06-01T00:00:00.000Z',
      }),
    ]);
    expect(cards.map((card) => card.person.slug)).toEqual([
      'person-11',
      'person-10',
    ]);
  });
});

describe('groupCoreContributorsForList', () => {
  it('active tab is active-only; past tab is expired-only; all is active then past', () => {
    expect(groupCoreContributorsForList(mixed, 'active').active).toHaveLength(
      1,
    );
    expect(groupCoreContributorsForList(mixed, 'active').past).toHaveLength(0);

    const past = groupCoreContributorsForList(mixed, 'past');
    expect(past.active).toHaveLength(0);
    expect(past.past).toHaveLength(1);

    const all = groupCoreContributorsForList(mixed, 'all');
    expect(all.active.map((card) => card.person.slug)).toEqual(['person-1']);
    expect(all.past.map((card) => card.person.slug)).toEqual(['person-2']);
  });
});

describe('sortCoreContributorRolesForHistory', () => {
  it('sorts every status newest-start first, falling back to createdAt', () => {
    const sorted = sortCoreContributorRolesForHistory([
      role({
        id: 1,
        personId: 1,
        title: 'Oldest',
        status: 'expired',
        startsAt: '2024-01-01T00:00:00.000Z',
      }),
      role({
        id: 2,
        personId: 1,
        title: 'No start',
        status: 'proposed',
        startsAt: null,
        createdAt: '2025-06-01T00:00:00.000Z',
      }),
      role({
        id: 3,
        personId: 1,
        title: 'Newest',
        status: 'active',
        startsAt: '2026-03-01T00:00:00.000Z',
      }),
    ]);
    expect(sorted.map((row) => row.roleTitle)).toEqual([
      'Newest',
      'No start',
      'Oldest',
    ]);
  });
});

describe('roleMatchesCoreContributorListStatus', () => {
  it('omitted and all keep every status; past is expired only', () => {
    const expired = role({
      id: 1,
      personId: 1,
      title: 'Past',
      status: 'expired',
    });
    const proposed = role({
      id: 2,
      personId: 1,
      title: 'Proposed',
      status: 'proposed',
    });
    expect(roleMatchesCoreContributorListStatus(expired, undefined)).toBe(true);
    expect(roleMatchesCoreContributorListStatus(proposed, 'all')).toBe(true);
    expect(roleMatchesCoreContributorListStatus(expired, 'past')).toBe(true);
    expect(roleMatchesCoreContributorListStatus(proposed, 'past')).toBe(false);
    expect(roleMatchesCoreContributorListStatus(expired, 'active')).toBe(false);
  });
});

describe('spaceCoreContributorsHref', () => {
  it('omits the status query for Active and sets it for Past and All', () => {
    expect(spaceCoreContributorsHref('en', 'vault-test')).toBe(
      '/en/dho/vault-test/core-contributors',
    );
    expect(spaceCoreContributorsHref('en', 'vault-test', 'past')).toBe(
      '/en/dho/vault-test/core-contributors?status=past',
    );
    expect(spaceCoreContributorsHref('en', 'vault-test', 'all')).toBe(
      '/en/dho/vault-test/core-contributors?status=all',
    );
  });
});
