import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type VoteRead =
  | { status: 'success'; result: boolean }
  | { status: 'failure'; error: Error };

const chain = vi.hoisted(() => ({
  /** Proposal id to its `hasVoted` read. An id not here reads "not voted". */
  votes: new Map<number, unknown>(),
  asked: [] as number[][],
}));

vi.mock('../../../common/web3/governance-public-client', () => ({
  createGovernancePublicClient: () => ({
    multicall: async ({
      contracts,
    }: {
      contracts: Array<{ args: readonly [bigint, string] }>;
    }) => {
      const ids = contracts.map((contract) => Number(contract.args[0]));
      chain.asked.push(ids);
      return ids.map(
        (id) => chain.votes.get(id) ?? { status: 'success', result: false },
      );
    },
  }),
}));

import {
  proposalIdsAlreadyVoted,
  readProposalVotes,
} from '../member-intelligence';

const ADDRESS = '0x1111111111111111111111111111111111111111';
const voted: VoteRead = { status: 'success', result: true };
const failed: VoteRead = { status: 'failure', error: new Error('rpc') };

describe('readProposalVotes', () => {
  beforeEach(() => {
    chain.votes = new Map<number, unknown>([
      [1, voted],
      [3, failed],
    ]);
    chain.asked = [];
  });

  it('tells a vote that could not be read from one that was not cast', async () => {
    const votes = await readProposalVotes(ADDRESS, [1, 2, 3]);

    expect([...votes.voted]).toEqual([1]);
    expect([...votes.unread]).toEqual([3]);
    expect(chain.asked).toEqual([[1, 2, 3]]);
  });

  it('has nothing unread when every read answers', async () => {
    const votes = await readProposalVotes(ADDRESS, [1, 2]);

    expect([...votes.voted]).toEqual([1]);
    expect(votes.unread.size).toBe(0);
  });

  it('asks nothing for no wallet or no proposals', async () => {
    expect(await readProposalVotes(null, [1, 2])).toEqual({
      voted: new Set(),
      unread: new Set(),
    });
    expect(await readProposalVotes(ADDRESS, [])).toEqual({
      voted: new Set(),
      unread: new Set(),
    });
    expect(chain.asked).toEqual([]);
  });
});

describe('proposalIdsAlreadyVoted', () => {
  beforeEach(() => {
    chain.votes = new Map<number, unknown>([
      [1, voted],
      [3, failed],
    ]);
    chain.asked = [];
  });

  it('answers as before: the votes read as cast, a failed read left out', async () => {
    expect([...(await proposalIdsAlreadyVoted(ADDRESS, [1, 2, 3]))]).toEqual([
      1,
    ]);
    expect(chain.asked).toEqual([[1, 2, 3]]);
  });
});
