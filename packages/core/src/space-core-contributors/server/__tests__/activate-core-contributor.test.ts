import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('drizzle-orm', () => ({
  eq: vi.fn(),
  and: vi.fn(),
  inArray: vi.fn(),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: { id: 'id' },
  spaceCoreContributors: {
    id: 'id',
    documentId: 'documentId',
    status: 'status',
  },
}));
vi.mock('../queries', () => ({
  getSpaceCoreContributorByDocumentId: vi.fn(),
  listSpaceCoreContributors: vi.fn(),
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonByWeb3Address: vi.fn(),
}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceById: vi.fn(),
}));

import { activateCoreContributorByDocumentId } from '../mutations';

describe('activateCoreContributorByDocumentId', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores expired when the execution-based term has already ended', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const executedAt = new Date('2026-01-01T00:00:00.000Z');
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: 1,
                status: 'proposed',
                durationValue: 6,
                durationUnit: 'months',
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => {
          patches.push(patch);
          return {
            where: () => ({
              returning: async () => [{ id: 1 }],
            }),
          };
        },
      }),
    };

    const updated = await activateCoreContributorByDocumentId(
      { documentId: 10, at: executedAt },
      { db: db as never },
    );

    expect(updated).toBe(1);
    expect(patches).toHaveLength(1);
    expect(patches[0]?.status).toBe('expired');
    expect(patches[0]?.startsAt).toEqual(executedAt);
    expect(patches[0]?.endsAt).toEqual(new Date('2026-07-01T00:00:00.000Z'));
  });

  it('stores active when the execution-based term is still running', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const executedAt = new Date('2026-12-01T00:00:00.000Z');
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: 1,
                status: 'proposed',
                durationValue: 6,
                durationUnit: 'months',
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => {
          patches.push(patch);
          return {
            where: () => ({
              returning: async () => [{ id: 1 }],
            }),
          };
        },
      }),
    };

    await activateCoreContributorByDocumentId(
      { documentId: 10, at: executedAt },
      { db: db as never },
    );

    expect(patches[0]?.status).toBe('active');
    expect(patches[0]?.startsAt).toEqual(executedAt);
  });

  it('activates an accepted role that states no compensation period and no expected compensation', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const executedAt = new Date('2026-12-01T00:00:00.000Z');
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: 1,
                status: 'proposed',
                durationValue: 6,
                durationUnit: 'months',
                compensationPeriod: null,
                payouts: [],
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => {
          patches.push(patch);
          return {
            where: () => ({
              returning: async () => [{ id: 1 }],
            }),
          };
        },
      }),
    };

    const updated = await activateCoreContributorByDocumentId(
      { documentId: 10, at: executedAt },
      { db: db as never },
    );

    expect(updated).toBe(1);
    expect(patches).toHaveLength(1);
    expect(patches[0]?.status).toBe('active');
    expect(patches[0]?.startsAt).toEqual(executedAt);
    expect(patches[0]?.endsAt).toEqual(new Date('2027-06-01T00:00:00.000Z'));
    // Activation only sets the term: it writes no compensation value.
    expect(Object.keys(patches[0]!).sort()).toEqual([
      'endsAt',
      'startsAt',
      'status',
      'updatedAt',
    ]);
  });
});
