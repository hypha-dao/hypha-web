import { describe, expect, it } from 'vitest';
import {
  EXECUTED_LOG_PAGE_SIZE,
  executedLogSearchRanges,
  firstExecutedLogPage,
  resolveExecutedSearchFloor,
} from '../executed-log-search';

describe('executedLogSearchRanges', () => {
  it('pages backwards from latest down to the floor in bounded ranges', () => {
    expect(executedLogSearchRanges(100_000n, 0n, 50_000n)).toEqual([
      { fromBlock: 50_001n, toBlock: 100_000n },
      { fromBlock: 1n, toBlock: 50_000n },
      { fromBlock: 0n, toBlock: 0n },
    ]);
  });

  it('continues past a 1_000_000-block lookback to the floor', () => {
    const ranges = executedLogSearchRanges(
      1_200_000n,
      0n,
      EXECUTED_LOG_PAGE_SIZE,
    );
    expect(ranges[0]).toEqual({
      fromBlock: 1_150_001n,
      toBlock: 1_200_000n,
    });
    expect(ranges.at(-1)?.fromBlock).toBe(0n);
    expect(ranges.some((range) => range.toBlock <= 200_000n)).toBe(true);
  });

  it('stops at the proposal creation or deployment floor', () => {
    expect(executedLogSearchRanges(80_000n, 70_000n, 50_000n)).toEqual([
      { fromBlock: 70_000n, toBlock: 80_000n },
    ]);
  });

  it('returns no ranges when latest is below the floor', () => {
    expect(executedLogSearchRanges(10n, 20n, 50_000n)).toEqual([]);
  });
});

describe('resolveExecutedSearchFloor', () => {
  it('returns null when neither lookup succeeded', () => {
    expect(resolveExecutedSearchFloor(null, null)).toBeNull();
  });

  it('uses the later of the two floors when both succeeded', () => {
    expect(resolveExecutedSearchFloor(10n, 40n)).toBe(40n);
    expect(resolveExecutedSearchFloor(50n, 12n)).toBe(50n);
  });

  it('keeps a successful floor when the other lookup failed', () => {
    expect(resolveExecutedSearchFloor(22n, null)).toBe(22n);
    expect(resolveExecutedSearchFloor(null, 9n)).toBe(9n);
  });

  it('keeps a successful genesis floor instead of treating 0 as missing', () => {
    expect(resolveExecutedSearchFloor(0n, null)).toBe(0n);
  });
});

describe('firstExecutedLogPage', () => {
  const ranges = [
    { fromBlock: 20n, toBlock: 30n },
    { fromBlock: 10n, toBlock: 19n },
  ];

  it('returns the first page that has logs', async () => {
    const result = await firstExecutedLogPage(ranges, async (range) =>
      range.fromBlock === 10n ? [{ id: 1 }] : [],
    );
    expect(result).toEqual({ logs: [{ id: 1 }] });
  });

  it('stops on a failed page instead of scanning the rest', async () => {
    const seen: bigint[] = [];
    const result = await firstExecutedLogPage(ranges, async (range) => {
      seen.push(range.fromBlock);
      throw new Error('rate limited');
    });
    expect(result).toEqual({ failed: true });
    expect(seen).toEqual([20n]);
  });

  it('reports an empty scan when every page succeeds with no logs', async () => {
    const result = await firstExecutedLogPage(ranges, async () => []);
    expect(result).toEqual({ empty: true });
  });
});
