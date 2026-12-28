import 'server-only';

import { web3Client } from '../../common/server/web3-rpc/client';
import { getProposalDetails } from '../../governance/client/web3/get-proposal-details';
import type { LinkedProposalCore } from './document-guards';

/**
 * Chain identity for the first Core Contributor `web3ProposalId` write.
 * Missing or zeroed cores are treated as unverified (caller must fail open).
 */
export async function readProposalCoreForLink(
  web3ProposalId: number,
): Promise<LinkedProposalCore | null> {
  try {
    const tuple = await web3Client.readContract(
      getProposalDetails({ proposalId: BigInt(web3ProposalId) }),
    );
    if (!tuple) return null;
    const spaceId = tuple[0];
    const startTime = tuple[1];
    if (spaceId === 0n && startTime === 0n) return null;
    return { spaceId, startTime };
  } catch {
    return null;
  }
}
