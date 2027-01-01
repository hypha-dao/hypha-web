import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The on-chain id a screen hands to its access check. A row that cannot be
 * read must not break the screen: the client resolves the space itself then.
 */

const findSpaceShellBySlug = vi.hoisted(() => vi.fn());
vi.mock('@hypha-platform/core/server', () => ({
  connectionFor: () => ({}),
  findSpaceShellBySlug,
}));

import { getSpaceShellWeb3Id } from '../space-shell';

beforeEach(() => {
  findSpaceShellBySlug.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('getSpaceShellWeb3Id', () => {
  it("gives the row's on-chain id", async () => {
    findSpaceShellBySlug.mockResolvedValue({ id: 7, web3SpaceId: 987_654_321 });

    expect(await getSpaceShellWeb3Id('with-id')).toBe(987_654_321);
    expect(findSpaceShellBySlug.mock.calls[0]?.[0]).toEqual({
      slug: 'with-id',
    });
  });

  it('gives nothing for a space that is not on chain yet', async () => {
    findSpaceShellBySlug.mockResolvedValue({ id: 7, web3SpaceId: null });

    expect(await getSpaceShellWeb3Id('not-on-chain')).toBeUndefined();
  });

  it('gives nothing for a space that does not exist', async () => {
    findSpaceShellBySlug.mockResolvedValue(null);

    expect(await getSpaceShellWeb3Id('missing')).toBeUndefined();
  });

  it('gives nothing, and does not throw, when the row cannot be read', async () => {
    findSpaceShellBySlug.mockRejectedValue(new Error('database unreachable'));

    expect(await getSpaceShellWeb3Id('unreachable')).toBeUndefined();
  });
});
