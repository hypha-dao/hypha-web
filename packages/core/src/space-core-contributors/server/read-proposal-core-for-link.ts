import 'server-only';

import { parseAbiItem } from 'viem';
import { web3Client } from '../../common/server/web3-rpc/client';
import { getProposalCreatedEvent } from '../../governance/client/web3/get-proposal-created-event';
import { getProposalDetails } from '../../governance/client/web3/get-proposal-details';
import {
  daoProposalsContractAddress,
  logsEmittedByDaoProposals,
} from '../dao-proposal-logs';
import {
  executedLogSearchRanges,
  findBlockAtOrAfterTimestamp,
  findContractCreationBlock,
  firstExecutedLogPage,
  resolveExecutedSearchFloor,
} from '../executed-log-search';
import type { LinkedCreationReceipt } from './document-guards';

const PROPOSAL_EXECUTED = parseAbiItem(
  'event ProposalExecuted(uint256 indexed proposalId, bool passed, uint256 yesVotes, uint256 noVotes)',
);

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
    const daoLogs = logsEmittedByDaoProposals(receipt.logs);
    if (daoLogs.length === 0) return null;
    const created = getProposalCreatedEvent(daoLogs);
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
    const spaceId = Number(core[0]);
    if (!Number.isSafeInteger(spaceId)) return null;
    return {
      proposalId,
      creator: created.args.creator,
      blockTimestampSec: Number(block.timestamp),
      spaceId,
      executed: Boolean(core[3]),
      expired: Boolean(core[4]),
    };
  } catch {
    return null;
  }
}

/**
 * Block time of the `ProposalExecuted` log that passed this proposal.
 * Pages backwards from latest to the proposal creation block, or the
 * DAOProposals deployment block when creation cannot be read.
 * Returns null when the log cannot be read so activation can wait.
 */
export async function readProposalExecutedAt(
  web3ProposalId: number,
): Promise<Date | null> {
  try {
    const latest = await web3Client.getBlockNumber();
    const address = daoProposalsContractAddress();
    let deploymentBlock: bigint | null = null;
    try {
      deploymentBlock = await findContractCreationBlock(address, web3Client);
    } catch {
      deploymentBlock = null;
    }
    let creationBlock: bigint | null = null;
    try {
      const core = await web3Client.readContract(
        getProposalDetails({ proposalId: BigInt(web3ProposalId) }),
      );
      const startTime = Number(core?.[1]);
      if (Number.isFinite(startTime) && startTime > 0) {
        creationBlock = await findBlockAtOrAfterTimestamp(
          startTime,
          web3Client,
        );
      }
    } catch {
      creationBlock = null;
    }
    const floor = resolveExecutedSearchFloor(deploymentBlock, creationBlock);
    if (floor == null) return null;
    const scanned = await firstExecutedLogPage(
      executedLogSearchRanges(latest, floor),
      async (range) => {
        const logs = await web3Client.getLogs({
          address,
          event: PROPOSAL_EXECUTED,
          args: { proposalId: BigInt(web3ProposalId) },
          fromBlock: range.fromBlock,
          toBlock: range.toBlock,
        });
        return logs.filter((log) => log.args.passed === true);
      },
    );
    if ('failed' in scanned || 'empty' in scanned) return null;
    const executed = scanned.logs[0];
    if (executed?.blockNumber == null) return null;
    const block = await web3Client.getBlock({
      blockNumber: executed.blockNumber,
    });
    return new Date(Number(block.timestamp) * 1000);
  } catch {
    return null;
  }
}
