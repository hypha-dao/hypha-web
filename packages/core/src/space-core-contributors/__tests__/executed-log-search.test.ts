import { describe, expect, it } from 'vitest';
import {
  EXECUTED_LOG_PAGE_SIZE,
  executedLogSearchRanges,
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
