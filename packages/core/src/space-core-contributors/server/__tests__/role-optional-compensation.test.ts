import { describe, expect, it, vi } from 'vitest';
import {
  documents,
  people,
  spaceCoreContributors,
  spaces,
} from '@hypha-platform/storage-postgres';

vi.mock('server-only', () => ({}));

import { getSpaceCoreContributorByDocumentId } from '../queries';

/** A stored role row with whatever the two optional columns hold. */
function storedRole(compensationPeriod: unknown, payouts: unknown) {
  return {
    id: 1,
    spaceId: 8,
    personId: 7,
    documentId: 10,
    roleTitle: 'Community steward',
    durationValue: 6,
    durationUnit: 'months',
    timeCommitmentPercent: 40,
    frequency: 'monthly',
    compensationPeriod,
    payouts,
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

describe('core contributor role with optional compensation, as read', () => {
  it('returns a role that states neither a period nor expected compensation', async () => {
    const role = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole(null, [])) },
    );
    expect(role).not.toBeNull();
    expect(role?.compensationPeriod).toBeNull();
    expect(role?.payouts).toEqual([]);
    expect(role?.roleTitle).toBe('Community steward');
    expect(role?.timeCommitmentPercent).toBe(40);
    expect(role?.status).toBe('proposed');
  });

  it('returns each of the two without the other', async () => {
    const onlyPayouts = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole(null, [{ amount: '500', token: 'USDC' }])) },
    );
    expect(onlyPayouts?.compensationPeriod).toBeNull();
    expect(onlyPayouts?.payouts).toEqual([{ amount: '500', token: 'USDC' }]);

    const onlyPeriod = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole('quarter', [])) },
    );
    expect(onlyPeriod?.compensationPeriod).toBe('quarter');
    expect(onlyPeriod?.payouts).toEqual([]);
  });

  it('keeps the stored values of a role that states both', async () => {
    const role = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole('month', [{ amount: '500', token: 'USDC' }])) },
    );
    expect(role?.compensationPeriod).toBe('month');
    expect(role?.payouts).toEqual([{ amount: '500', token: 'USDC' }]);
  });

  it('still leaves out a role whose stored period is not a known one', async () => {
    const role = await getSpaceCoreContributorByDocumentId(
      { documentId: 10 },
      { db: dbWith(storedRole('fortnight', [])) },
    );
    expect(role).toBeNull();
  });
});
