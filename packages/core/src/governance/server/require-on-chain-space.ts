import { eq } from 'drizzle-orm';
import { spaces } from '@hypha-platform/storage-postgres';

import type { DatabaseInstance } from '../../common/server/types';
import {
  isOnChainSpaceId,
  SpaceNotOnChainError,
} from '../client/space-not-on-chain';

/**
 * Reads the Space by its database id and returns its stored on-chain id. Throws
 * `SpaceNotOnChainError` when the Space does not exist or has no on-chain id.
 * Call before writing an agreement for the Space.
 */
export async function requireOnChainSpace(
  spaceId: unknown,
  { db }: { db: DatabaseInstance },
): Promise<number> {
  if (
    typeof spaceId !== 'number' ||
    !Number.isInteger(spaceId) ||
    spaceId < 1
  ) {
    throw new SpaceNotOnChainError();
  }

  const [space] = await db
    .select({ web3SpaceId: spaces.web3SpaceId })
    .from(spaces)
    .where(eq(spaces.id, spaceId))
    .limit(1);

  if (!space || !isOnChainSpaceId(space.web3SpaceId)) {
    throw new SpaceNotOnChainError();
  }

  return space.web3SpaceId;
}
