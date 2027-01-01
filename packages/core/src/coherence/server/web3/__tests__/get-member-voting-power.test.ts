import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const multicall = vi.fn();
vi.mock('../../../../common/server/web3-rpc/client', () => ({
  web3Client: { multicall: (...a: unknown[]) => multicall(...a) },
}));

import { readMemberVotingPowerBySpace } from '../get-member-voting-power';

const MEMBER = '0x00000000000000000000000000000000000000a1' as const;
const TOKEN_SOURCE = '0x00000000000000000000000000000000000000b2';
const SPACE_SOURCE = '0x00000000000000000000000000000000000000c3';

type Call = {
  functionName: string;
  address?: string;
  args: readonly unknown[];
};

function ok(result: unknown) {
  return { status: 'success' as const, result };
}

describe('readMemberVotingPowerBySpace', () => {
  beforeEach(() => multicall.mockReset());

  it('reads each space through its own voting power source, as vote() does', async () => {
    multicall
      .mockResolvedValueOnce([
        ok([0n, 0n, 2n]),
        ok([0n, 0n, 1n]),
        ok([0n, 0n, 2n]),
      ])
      .mockResolvedValueOnce([ok(TOKEN_SOURCE), ok(SPACE_SOURCE)])
      .mockResolvedValueOnce([ok(0n), ok(1n), ok(5n)]);

    const powers = await readMemberVotingPowerBySpace({
      memberAddress: MEMBER,
      web3SpaceIds: [901, 902, 903, 903],
    });

    expect([...powers]).toEqual([
      [901, 0n],
      [902, 1n],
      [903, 5n],
    ]);
    const [details, directory, votingPower] = multicall.mock.calls.map(
      ([input]) => (input as { contracts: Call[] }).contracts,
    );
    expect(details!.map((call) => call.args)).toEqual([[901n], [902n], [903n]]);
    expect(directory!.map((call) => call.args)).toEqual([[2n], [1n]]);
    expect(
      votingPower!.map((call) => [call.address, call.functionName, call.args]),
    ).toEqual([
      [TOKEN_SOURCE, 'getVotingPower', [MEMBER, 901n]],
      [SPACE_SOURCE, 'getVotingPower', [MEMBER, 902n]],
      [TOKEN_SOURCE, 'getVotingPower', [MEMBER, 903n]],
    ]);
  });

  it('reports a space it could not read as null', async () => {
    multicall
      .mockResolvedValueOnce([
        { status: 'failure', error: new Error('details') },
        ok([0n, 0n, 7n]),
        ok([0n, 0n, 2n]),
      ])
      .mockResolvedValueOnce([
        ok('0x0000000000000000000000000000000000000000'),
        ok(TOKEN_SOURCE),
      ])
      .mockResolvedValueOnce([
        { status: 'failure', error: new Error('power') },
      ]);

    const powers = await readMemberVotingPowerBySpace({
      memberAddress: MEMBER,
      web3SpaceIds: [911, 912, 913],
    });

    expect(powers.get(911)).toBeNull();
    expect(powers.get(912)).toBeNull();
    expect(powers.get(913)).toBeNull();
  });

  it('reads nothing without spaces', async () => {
    const powers = await readMemberVotingPowerBySpace({
      memberAddress: MEMBER,
      web3SpaceIds: [],
    });
    expect(powers.size).toBe(0);
    expect(multicall).not.toHaveBeenCalled();
  });
});
