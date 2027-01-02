import { describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/storage-postgres', () => ({
  memberships: {},
  spaces: {},
}));

import { findSpaceBySlug, findSpaceShellBySlug } from '../queries';

const SPACE_ROW = {
  id: 987_654_321,
  slug: 'garden',
  title: 'Garden',
  description: 'A place',
  parentId: null,
  web3SpaceId: 42,
  address: '0xabc',
  links: [],
  categories: [],
  flags: [],
  chatRoomId: '!room:server',
  pipelineEnabled: true,
  taskBoardEnabled: false,
  locationSource: 'not-a-known-source',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-02T00:00:00Z'),
};

const RELATIONS = {
  subspaces: [{ id: 2, slug: 'child', locationSource: null }],
  members: [{ id: 11 }, { id: 12 }],
  documents: [{ id: 21, title: 'doc-sentinel' }],
};

type FindFirstArgs = {
  where: (
    table: { slug: string },
    operators: { eq: (column: unknown, value: unknown) => unknown },
  ) => unknown;
  with?: Record<string, unknown>;
  columns?: Record<string, unknown>;
};

/** A `db` whose `spaces.findFirst` answers like Drizzle: relations only when asked for. */
function fakeDb(row: typeof SPACE_ROW | undefined) {
  const findFirst = vi.fn(async (args: FindFirstArgs) => {
    if (!row) return undefined;
    return args.with ? { ...row, ...RELATIONS } : { ...row };
  });
  return {
    findFirst,
    db: { query: { spaces: { findFirst } } } as never,
  };
}

/** What the query's `where` compares, read through a recording `eq`. */
function lookupOf(args: FindFirstArgs) {
  const eq = vi.fn((column: unknown, value: unknown) => ({ column, value }));
  return args.where({ slug: 'slug-column' }, { eq });
}

describe('findSpaceShellBySlug', () => {
  it('reads the space row only: no members, documents or subspaces are loaded', async () => {
    const { db, findFirst } = fakeDb(SPACE_ROW);

    await findSpaceShellBySlug({ slug: 'garden' }, { db });

    expect(findFirst).toHaveBeenCalledTimes(1);
    const args = findFirst.mock.calls[0]![0];
    expect(args).not.toHaveProperty('with');
    expect(args).not.toHaveProperty('columns');
  });

  it('looks the space up by the same exact slug match as findSpaceBySlug', async () => {
    const shell = fakeDb(SPACE_ROW);
    const full = fakeDb(SPACE_ROW);

    await findSpaceShellBySlug({ slug: 'garden' }, { db: shell.db });
    await findSpaceBySlug({ slug: 'garden' }, { db: full.db });

    const shellLookup = lookupOf(shell.findFirst.mock.calls[0]![0]);
    expect(shellLookup).toEqual({ column: 'slug-column', value: 'garden' });
    expect(shellLookup).toEqual(lookupOf(full.findFirst.mock.calls[0]![0]));
  });

  it('returns every space field with the same value findSpaceBySlug gives', async () => {
    const shell = await findSpaceShellBySlug(
      { slug: 'garden' },
      { db: fakeDb(SPACE_ROW).db },
    );
    const full = await findSpaceBySlug(
      { slug: 'garden' },
      { db: fakeDb(SPACE_ROW).db },
    );

    expect(full).toMatchObject(RELATIONS);
    const fullSpaceFields: Record<string, unknown> = { ...full };
    for (const relation of Object.keys(RELATIONS)) {
      delete fullSpaceFields[relation];
    }
    expect(shell).toEqual(fullSpaceFields);
    expect(shell).not.toHaveProperty('members');
    expect(shell).not.toHaveProperty('documents');
    expect(shell).not.toHaveProperty('subspaces');
    // The stored location source is mapped the same way (unknown becomes null).
    expect(shell?.locationSource).toBeNull();
    expect(shell?.id).toBe(987_654_321);
  });

  it('returns null for an unknown slug, as findSpaceBySlug does', async () => {
    await expect(
      findSpaceShellBySlug({ slug: 'missing' }, { db: fakeDb(undefined).db }),
    ).resolves.toBeNull();
    await expect(
      findSpaceBySlug({ slug: 'missing' }, { db: fakeDb(undefined).db }),
    ).resolves.toBeNull();
  });
});
