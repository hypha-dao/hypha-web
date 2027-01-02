import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const chain = vi.hoisted(() => ({
  multicall: vi.fn(),
}));

vi.mock('@hypha-platform/core/space-chain', () => ({
  getSpaceVisibility: ({ spaceId }: { spaceId: bigint }) => ({ spaceId }),
  publicClient: { multicall: chain.multicall },
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({}),
}));
vi.mock('../use-user-space-state.web3.rpc', () => ({
  useUserSpaceState: () => ({}),
  UserSpaceState: {},
}));
vi.mock('../use-filter-spaces-by-discoverability', () => ({
  shouldShowSpace: () => true,
}));
vi.mock('../use-member-web3-space-ids', () => ({
  useMemberWeb3SpaceIds: () => ({}),
}));
vi.mock('../../components/transparency-level', () => ({
  TransparencyLevel: { PUBLIC: 0, NETWORK: 1, ORGANISATION: 2, SPACE: 3 },
}));

import {
  fetchDiscoverabilityBatch,
  resetDiscoverabilityReadsForTests,
} from '../use-spaces-discoverability-batch';

type Call = { contracts: { spaceId: bigint }[]; batchSize?: number };

/** Every space answers with a level derived from its id. */
const answer = ({ contracts }: Call) =>
  Promise.resolve(
    contracts.map(({ spaceId }) => ({
      status: 'success',
      result: [Number(spaceId) % 4, 0],
    })),
  );

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => from + index);

describe('fetchDiscoverabilityBatch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    resetDiscoverabilityReadsForTests();
    chain.multicall.mockReset();
    chain.multicall.mockImplementation(answer);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads 80 spaces per request and answers in the order asked', async () => {
    const ids = range(1000, 170);
    const result = await fetchDiscoverabilityBatch(ids);

    expect(chain.multicall).toHaveBeenCalledTimes(3);
    expect(
      chain.multicall.mock.calls.map(
        ([call]) => (call as Call).contracts.length,
      ),
    ).toEqual([80, 80, 10]);
    // Room for the whole chunk in one request.
    expect(
      (chain.multicall.mock.calls[0]![0] as Call).batchSize,
    ).toBeGreaterThan(80 * 36);
    expect(result).toEqual(
      ids.map((spaceId) => ({ spaceId, discoverability: spaceId % 4 })),
    );
  });

  it('a scan of fewer spaces takes the answers of a scan still running', async () => {
    let release: (() => void) | undefined;
    chain.multicall.mockImplementation(
      (call: Call) =>
        new Promise((resolve) => {
          release = () => resolve(answer(call));
        }),
    );
    const first = fetchDiscoverabilityBatch([11, 12, 13]);
    const second = fetchDiscoverabilityBatch([11, 13]);

    expect(chain.multicall).toHaveBeenCalledTimes(1);
    release?.();
    await expect(second).resolves.toEqual([
      { spaceId: 11, discoverability: 3 },
      { spaceId: 13, discoverability: 1 },
    ]);
    await expect(first).resolves.toHaveLength(3);
  });

  it('asks only for spaces it has no recent answer for', async () => {
    await fetchDiscoverabilityBatch([21, 22]);
    await fetchDiscoverabilityBatch([21, 22, 23]);

    expect(chain.multicall).toHaveBeenCalledTimes(2);
    expect(
      (chain.multicall.mock.calls[1]![0] as Call).contracts.map((c) =>
        Number(c.spaceId),
      ),
    ).toEqual([23]);
  });

  it('reads again once an answer is no longer recent', async () => {
    await fetchDiscoverabilityBatch([31]);
    vi.setSystemTime(new Date('2026-01-01T00:00:16Z'));
    await fetchDiscoverabilityBatch([31]);

    expect(chain.multicall).toHaveBeenCalledTimes(2);
  });

  it('a read that failed gives no level and is not kept', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    chain.multicall.mockRejectedValueOnce(new Error('rpc down'));
    await expect(fetchDiscoverabilityBatch([41, 42])).resolves.toEqual([
      { spaceId: 41, discoverability: undefined },
      { spaceId: 42, discoverability: undefined },
    ]);
    log.mockRestore();

    await expect(fetchDiscoverabilityBatch([41])).resolves.toEqual([
      { spaceId: 41, discoverability: 1 },
    ]);
    expect(chain.multicall).toHaveBeenCalledTimes(2);
  });

  it('a space whose call failed gives no level and is asked again', async () => {
    chain.multicall.mockResolvedValueOnce([
      { status: 'failure', error: new Error('reverted') },
      { status: 'success', result: [2, 0] },
    ]);
    await expect(fetchDiscoverabilityBatch([51, 52])).resolves.toEqual([
      { spaceId: 51, discoverability: undefined },
      { spaceId: 52, discoverability: 2 },
    ]);

    await fetchDiscoverabilityBatch([51, 52]);
    expect(
      (chain.multicall.mock.calls[1]![0] as Call).contracts.map((c) =>
        Number(c.spaceId),
      ),
    ).toEqual([51]);
  });
});
