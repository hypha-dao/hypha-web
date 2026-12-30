import { describe, expect, it, vi } from 'vitest';
import {
  documents,
  people,
  spaceCoreContributors,
  spaces,
} from '@hypha-platform/storage-postgres';

vi.mock('server-only', () => ({}));

import { getSpaceCoreContributorByDocumentId } from '../queries';

/** A stored role row; `timeCommitmentPercent` is whatever the column holds. */
function storedRole(timeCommitmentPercent: unknown) {
  return {
    id: 1,
    spaceId: 8,
    personId: 7,
    documentId: 10,
    roleTitle: 'Community steward',
    durationValue: 6,
    durationUnit: 'months',
    timeCommitmentPercent,
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '500', token: 'USDC' }],
    responsibilities: ['Host weekly calls'],
    status: 'proposed',
    startsAt: null,
    endsAt: null,
    creatorPersonId: 7,
    originKind: 'app',
    originClientId: null,
    originClientLabel: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

/** Answers each read by the table it is made from. */
function dbWith(role: Record<string, unknown>) {
  const rowsFor = (table: unknown): unknown[] => {
    if (table === spaceCoreContributors) return [role];
    if (table === spaces) return [{ slug: 'vault-test' }];
    if (table === documents) return [{ slug: 'role-proposal' }];
    if (table === people) {
      return [
        {
          id: 7,
          slug: 'ada',
          name: 'Ada',
          surname: 'Member',
          nickname: null,
          avatarUrl: null,
          address: '0x0000000000000000000000000000000000000007',
        },
      ];
    }
    return [];
  };
  return {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({ limit: async () => rowsFor(table) }),
      }),
    }),
  } as never;
}

describe('core contributor role time commitment, as read', () => {
  it.each([1, 40, 100])('returns the stored %s%%', async (percent) => {
    const role = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole(percent)) },
    );
    expect(role?.timeCommitmentPercent).toBe(percent);
  });

  it('returns null for a role saved before the field existed, and still returns the role', async () => {
    const role = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole(null)) },
    );
    expect(role?.timeCommitmentPercent).toBeNull();
    expect(role?.roleTitle).toBe('Community steward');
    expect(role?.durationValue).toBe(6);
    expect(role?.payouts).toEqual([{ amount: '500', token: 'USDC' }]);
  });

  it.each([[undefined], [0], [101], [50.5], ['50']])(
    'never passes on %j as a time commitment',
    async (stored) => {
      const role = await getSpaceCoreContributorByDocumentId(
        { documentId: 10 },
        { db: dbWith(storedRole(stored)) },
      );
      expect(role?.timeCommitmentPercent).toBeNull();
      expect(role?.roleTitle).toBe('Community steward');
    },
  );
});
