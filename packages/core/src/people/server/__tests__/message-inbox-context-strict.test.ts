import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { readContract } = vi.hoisted(() => ({
  readContract: vi.fn(),
}));
vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: { readContract },
}));
vi.mock('../../../governance/server/proposal-ids-withdrawn', () => ({
  proposalIdsWithdrawn: async () => new Set<number>(),
}));

import { getMessageInboxContext } from '../message-inbox-context';

const WALLET = '0x00000000000000000000000000000000000000aa';

function emptyQuery() {
  const query: {
    from: () => unknown;
    where: () => unknown;
    orderBy: () => unknown;
    limit: () => unknown;
    innerJoin: () => unknown;
    then: Promise<unknown[]>['then'];
  } = {
    from: () => query,
    where: () => query,
    orderBy: () => query,
    limit: () => query,
    innerJoin: () => query,
    then: (resolve, reject) => Promise.resolve([]).then(resolve, reject),
  };
  return query;
}

describe('getMessageInboxContext chain membership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    readContract.mockRejectedValue(new Error('member spaces timed out'));
  });

  it('returns no spaces when the chain lookup fails (Messages UI fallback)', async () => {
    const db = { select: vi.fn(() => emptyQuery()) };
    const context = await getMessageInboxContext(
      { memberId: 7, walletAddress: WALLET },
      { db: db as never },
    );
    expect(context.spaces).toEqual([]);
    expect(context.quests).toEqual([]);
    expect(context.proposals).toEqual([]);
    expect(context.contexts).toEqual([]);
    expect(readContract).toHaveBeenCalled();
  });

  it('throws when strictMemberSpaces is set and the chain lookup fails', async () => {
    const db = { select: vi.fn(() => emptyQuery()) };
    await expect(
      getMessageInboxContext(
        {
          memberId: 7,
          walletAddress: WALLET,
          strictMemberSpaces: true,
        },
        { db: db as never },
      ),
    ).rejects.toThrow(/timed out/);
  });
});
