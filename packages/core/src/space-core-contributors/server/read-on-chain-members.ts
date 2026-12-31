import 'server-only';

import { web3Client } from '../../common/server/web3-rpc/client';
import { getSpaceDetails } from '../../space/shared/web3/get-space-details';

/**
 * On-chain member addresses for a space, the same `getSpaceDetails` members
 * list the members roster uses (`tuple[4]`). Throws when the chain read fails
 * so callers can fail closed instead of treating an unread roster as empty.
 */
export async function readOnChainMemberAddresses(
  web3SpaceId: number,
): Promise<readonly string[]> {
  const spaceDetails = await web3Client.readContract(
    getSpaceDetails({ spaceId: BigInt(web3SpaceId) }),
  );
  const tuple = spaceDetails as readonly unknown[];
  return (tuple[4] ?? []) as readonly string[];
}
