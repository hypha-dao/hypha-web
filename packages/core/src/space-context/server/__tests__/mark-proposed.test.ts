import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const findSpaceShellBySlug = vi.hoisted(() => vi.fn());

vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug,
}));

import { markSpaceContextSectionsProposed } from '../mutations';

describe('markSpaceContextSectionsProposed', () => {
  beforeEach(() => {
    findSpaceShellBySlug.mockReset();
    findSpaceShellBySlug.mockResolvedValue({ id: 95, slug: 'hypha-platform' });
  });

  it('does not mark Compass On voting when the document has no web3ProposalId', async () => {
    const updates: unknown[] = [];
    const query = (rows: unknown[]) => {
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: () => chain,
        then: (
          resolve: (value: unknown[]) => unknown,
          reject?: (error: unknown) => unknown,
        ) => Promise.resolve(rows).then(resolve, reject),
      };
      return chain;
    };
    const db = {
      select: () => query([{ id: 6120, spaceId: 95, web3ProposalId: null }]),
      update: () => ({
        set: (values: unknown) => {
          updates.push(values);
          return { where: () => Promise.resolve([]), returning: () => [] };
        },
      }),
    } as unknown as Parameters<
      typeof markSpaceContextSectionsProposed
    >[1]['db'];

    const sections = await markSpaceContextSectionsProposed(
      {
        spaceSlug: 'hypha-platform',
        sectionKeys: ['objectives'],
        documentId: 6120,
      },
      { db },
    );

    expect(sections).toEqual([]);
    expect(updates).toEqual([]);
  });
});
