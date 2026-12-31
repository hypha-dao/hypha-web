export const EXECUTED_LOG_PAGE_SIZE = 50_000n;

export type ExecutedLogRange = {
  fromBlock: bigint;
  toBlock: bigint;
};

/**
 * Inclusive getLogs windows, newest first, from `latest` down to `floor`.
 */
/**
 * Start of the ProposalExecuted lookback. Prefer the later of the deployment
 * block and the proposal creation block. `null` means that lookup failed —
 * never treat a missing floor as block 0.
 */
export function resolveExecutedSearchFloor(
  deploymentBlock: bigint | null,
  creationBlock: bigint | null,
): bigint | null {
  if (deploymentBlock == null && creationBlock == null) return null;
  if (deploymentBlock == null) return creationBlock;
  if (creationBlock == null) return deploymentBlock;
  return creationBlock > deploymentBlock ? creationBlock : deploymentBlock;
}

/**
 * Newest-first page scan. A failed page must stop the search so callers can
 * fail closed instead of treating the rest of the chain as empty.
 */
export async function firstExecutedLogPage<T>(
  ranges: ExecutedLogRange[],
  readPage: (range: ExecutedLogRange) => Promise<T[]>,
): Promise<{ logs: T[] } | { failed: true } | { empty: true }> {
  for (const range of ranges) {
    try {
      const logs = await readPage(range);
      if (logs.length > 0) return { logs };
    } catch {
      return { failed: true };
    }
  }
  return { empty: true };
}

export function executedLogSearchRanges(
  latest: bigint,
  floor: bigint,
  pageSize: bigint = EXECUTED_LOG_PAGE_SIZE,
): ExecutedLogRange[] {
  if (pageSize <= 0n || latest < floor) return [];
  const ranges: ExecutedLogRange[] = [];
  let toBlock = latest;
  while (toBlock >= floor) {
    const span = pageSize - 1n;
    let fromBlock = toBlock > span ? toBlock - span : 0n;
    if (fromBlock < floor) fromBlock = floor;
    ranges.push({ fromBlock, toBlock });
    if (fromBlock === floor) break;
    toBlock = fromBlock - 1n;
  }
  return ranges;
}

export type ContractCodeClient = {
  getBlockNumber: () => Promise<bigint>;
  getCode: (args: {
    address: `0x${string}`;
    blockNumber: bigint;
  }) => Promise<string | undefined>;
};

export type BlockTimestampClient = {
  getBlockNumber: () => Promise<bigint>;
  getBlock: (args: { blockNumber: bigint }) => Promise<{ timestamp: bigint }>;
};

/** First block whose timestamp is at or after `timestampSec`. */
export async function findBlockAtOrAfterTimestamp(
  timestampSec: number,
  client: BlockTimestampClient,
): Promise<bigint> {
  const latest = await client.getBlockNumber();
  if (!Number.isFinite(timestampSec) || timestampSec <= 0) return 0n;
  const latestBlock = await client.getBlock({ blockNumber: latest });
  if (Number(latestBlock.timestamp) < timestampSec) return latest;

  let lo = 0n;
  let hi = latest;
  while (lo < hi) {
    const mid = lo + (hi - lo) / 2n;
    const block = await client.getBlock({ blockNumber: mid });
    if (Number(block.timestamp) < timestampSec) {
      lo = mid + 1n;
    } else {
      hi = mid;
    }
  }
  return lo;
}

const creationBlockByAddress = new Map<string, bigint>();

/** First block where `address` has bytecode, cached per process. */
export async function findContractCreationBlock(
  address: `0x${string}`,
  client: ContractCodeClient,
): Promise<bigint> {
  const cached = creationBlockByAddress.get(address.toLowerCase());
  if (cached != null) return cached;

  const latest = await client.getBlockNumber();
  let lo = 0n;
  let hi = latest;
  while (lo < hi) {
    const mid = lo + (hi - lo) / 2n;
    const code = await client.getCode({ address, blockNumber: mid });
    if (code && code !== '0x') {
      hi = mid;
    } else {
      lo = mid + 1n;
    }
  }

  creationBlockByAddress.set(address.toLowerCase(), lo);
  return lo;
}

export function clearContractCreationBlockCache() {
  creationBlockByAddress.clear();
}
