import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const multicall = vi.fn();
vi.mock('../../common/server/web3-rpc/client', () => ({
  web3Client: { multicall: (...a: unknown[]) => multicall(...a) },
}));

import { ROSTER_DELEGATES_MAX, readSpaceRoster } from '../chain-reads';

const A = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const UPPER = (n: number) =>
  `0x${n.toString(16).padStart(40, '0').toUpperCase()}`;

/** `getSpaceDetails` result with the given members at index 4. */
const details = (members: string[]) => [1n, 1n, 1n, [], members, 0n, 0n];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('readSpaceRoster', () => {
  it('keeps members (lowercase, no repeats) and only delegates acting for a member', async () => {
    multicall
      .mockResolvedValueOnce([
        details([UPPER(1), A(2), A(1), 'not-an-address']),
        [A(2), A(3), A(4)],
      ])
      .mockResolvedValueOnce([
        [A(9)], // delegate 2: delegator is no member
        [UPPER(1)], // delegate 3: delegator 1 is a member
        [], // delegate 4: no delegators
      ]);
    const r = await readSpaceRoster(50);
    expect(r).toEqual({
      members: [A(1), A(2)],
      delegates: [A(3)],
      delegatesComplete: true,
    });
    // Both reads at `latest`, all-or-nothing.
    for (const [args] of multicall.mock.calls) {
      expect(args).toMatchObject({ allowFailure: false, blockTag: 'latest' });
    }
    expect(multicall.mock.calls[1]![0].contracts).toHaveLength(3);
  });

  it('reads no delegators when there are no delegates', async () => {
    multicall.mockResolvedValueOnce([details([A(1)]), []]);
    expect(await readSpaceRoster(50)).toEqual({
      members: [A(1)],
      delegates: [],
      delegatesComplete: true,
    });
    expect(multicall).toHaveBeenCalledTimes(1);
  });

  it('checks at most the first delegates and says the list was cut', async () => {
    const listed = Array.from({ length: ROSTER_DELEGATES_MAX + 3 }, (_, i) =>
      A(1000 + i),
    );
    multicall
      .mockResolvedValueOnce([details([A(1)]), listed])
      .mockImplementationOnce(async ({ contracts }: { contracts: unknown[] }) =>
        contracts.map(() => [A(1)]),
      );
    const r = await readSpaceRoster(50);
    expect(multicall.mock.calls[1]![0].contracts).toHaveLength(
      ROSTER_DELEGATES_MAX,
    );
    expect(r.delegates).toHaveLength(ROSTER_DELEGATES_MAX);
    expect(r.delegatesComplete).toBe(false);
  });

  it('throws when a read fails, so nobody mistakes it for an empty space', async () => {
    multicall.mockRejectedValueOnce(new Error('rpc down'));
    await expect(readSpaceRoster(50)).rejects.toThrow();
    multicall
      .mockResolvedValueOnce([details([A(1)]), [A(2)]])
      .mockRejectedValueOnce(new Error('rpc down'));
    await expect(readSpaceRoster(50)).rejects.toThrow();
  });
});
