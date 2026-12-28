import 'server-only';

import { parseAbiItem } from 'viem';
import { web3Client } from '../../common/server/web3-rpc/client';
import { daoProposalsImplementationAddress } from '../../generated';
import { getProposalCreatedEvent } from '../../governance/client/web3/get-proposal-created-event';
import { getProposalDetails } from '../../governance/client/web3/get-proposal-details';
import type { LinkedCreationReceipt } from './document-guards';

const PROPOSAL_EXECUTED = parseAbiItem(
  'event ProposalExecuted(uint256 indexed proposalId, bool passed, uint256 yesVotes, uint256 noVotes)',
);

const EXECUTED_LOOKBACK_BLOCKS = [50_000n, 216_000n, 1_000_000n] as const;

/**
 * Receipt for the first Core Contributor `web3ProposalId` write.
 * Missing receipts, missing events, or RPC failures return null so the
 * caller can fail closed.
 */
export async function readCreationReceiptForLink(
  hash: `0x${string}`,
): Promise<LinkedCreationReceipt | null> {
  try {
    const receipt = await web3Client.getTransactionReceipt({ hash });
    if (!receipt) return null;
    const created = getProposalCreatedEvent(receipt.logs);
    if (!created) return null;
    const proposalId = Number(created.args.proposalId);
    if (!Number.isSafeInteger(proposalId)) return null;
    const block = await web3Client.getBlock({
      blockNumber: receipt.blockNumber,
    });
    const core = await web3Client.readContract(
      getProposalDetails({ proposalId: BigInt(proposalId) }),
    );
    if (!core) return null;
    return {
      proposalId,
      creator: created.args.creator,
      blockTimestampSec: Number(block.timestamp),
      executed: Boolean(core[3]),
      expired: Boolean(core[4]),
    };
  } catch {
    return null;
  }
}

/**
 * Block time of the `ProposalExecuted` log that passed this proposal.
 * Returns null when the log cannot be read so activation can wait.
 */
export async function readProposalExecutedAt(
  web3ProposalId: number,
): Promise<Date | null> {
  try {
    const latest = await web3Client.getBlockNumber();
    const address = daoProposalsImplementationAddress[8453];
    for (const span of EXECUTED_LOOKBACK_BLOCKS) {
      const fromBlock = latest > span ? latest - span : 0n;
      try {
        const logs = await web3Client.getLogs({
          address,
          event: PROPOSAL_EXECUTED,
          args: { proposalId: BigInt(web3ProposalId) },
          fromBlock,
          toBlock: 'latest',
        });
        const executed = logs.find((log) => log.args.passed === true);
        if (executed?.blockNumber == null) continue;
        const block = await web3Client.getBlock({
          blockNumber: executed.blockNumber,
        });
        return new Date(Number(block.timestamp) * 1000);
      } catch {
        continue;
      }
    }
    return null;
  } catch {
    return null;
  }
}
