import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../queries', () => ({ findMatrixUserIdsByPersonIds: vi.fn() }));
vi.mock('../matrix-environment', () => ({
  preferredMatrixEnvironment: () => 'preview',
  matrixEnvironmentFallbackOrder: (first: string) => [first, 'production'],
}));

import { findMatrixUserIdsByPersonIds } from '../queries';
import { resolvePersonMatrixUserId } from '../person-matrix-user-id';
import type { DatabaseInstance } from '../../../server';

const find = vi.mocked(findMatrixUserIdsByPersonIds);
const db = {} as DatabaseInstance;
const PERSON = 6_283_185;

describe('resolvePersonMatrixUserId', () => {
  beforeEach(() => {
    find.mockReset();
  });

  it("takes the account of this app's environment first", async () => {
    find.mockResolvedValueOnce([
      { personId: PERSON, matrixUserId: '@prev:hs' },
    ]);
    expect(await resolvePersonMatrixUserId({ personId: PERSON }, { db })).toBe(
      '@prev:hs',
    );
    expect(find.mock.calls.map(([input]) => input)).toEqual([
      { personIds: [PERSON], environment: 'preview' },
    ]);
  });

  it('falls back to another environment, then to none', async () => {
    find.mockResolvedValueOnce([]);
    find.mockResolvedValueOnce([
      { personId: PERSON, matrixUserId: '@prod:hs' },
    ]);
    expect(await resolvePersonMatrixUserId({ personId: PERSON }, { db })).toBe(
      '@prod:hs',
    );
    find.mockResolvedValue([]);
    expect(
      await resolvePersonMatrixUserId({ personId: PERSON }, { db }),
    ).toBeNull();
  });

  it('throws when a lookup fails: an error is not "no account"', async () => {
    find.mockRejectedValueOnce(new Error('database down'));
    await expect(
      resolvePersonMatrixUserId({ personId: PERSON }, { db }),
    ).rejects.toThrow('database down');
  });
});
