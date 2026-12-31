import 'server-only';

import { eq, or, sql } from 'drizzle-orm';
import { spaces } from '@hypha-platform/storage-postgres';
import type { DatabaseInstance } from '../../common/server/types';
import { SignedInPersonRequiredError } from '../../people/server/require-signed-in-person';
import { verifyPrivyAuthToken } from '../../common/server/verify-privy-auth-token';
import { findPrivySmartWalletAddress } from '../../common/server/privy-smart-wallet';
import { web3Client } from '../../common/server/web3-rpc/client';
import {
  daoSpaceFactoryImplementationAbi,
  daoSpaceFactoryImplementationAddress,
} from '../../generated';
import type { CreateSpaceInput } from '../types';
import { createSpace } from './mutations';
import {
  SpaceIdentityConflictError,
  SpaceIdentityRefusedError,
  SpaceIdentityUnavailableError,
} from './space-identity-errors';

const FACTORY_CHAIN_ID = 8453;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export type VerifiedSpaceIdentity = {
  web3SpaceId: number;
  address: string;
};

const sameAddress = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

async function readFactory<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.error('[spaces/create] chain read failed', error);
    throw new SpaceIdentityUnavailableError();
  }
}

/**
 * Checks, in order, that the executor of the on-chain id is the address, that the
 * signed-in person's smart wallet created that id, and that no Space row uses either
 * value yet. Throws a typed error and writes nothing when a check does not pass.
 */
export async function verifySpaceIdentityOnCreate(
  { web3SpaceId, address }: VerifiedSpaceIdentity,
  { db, authToken }: { db: DatabaseInstance; authToken: string },
): Promise<{ sub: string }> {
  const factory = daoSpaceFactoryImplementationAddress[FACTORY_CHAIN_ID];

  const executor = await readFactory(
    () =>
      web3Client.readContract({
        address: factory,
        abi: daoSpaceFactoryImplementationAbi,
        functionName: 'getSpaceExecutor',
        args: [BigInt(web3SpaceId)],
        blockTag: 'latest',
      }) as Promise<string>,
  );
  // The zero address: the id is unknown to this node, either not created or not seen
  // by it yet. Retryable: nothing is written, and an id that never exists keeps failing.
  if (!executor || sameAddress(executor, ZERO_ADDRESS)) {
    throw new SpaceIdentityUnavailableError();
  }
  if (!sameAddress(executor, address)) {
    throw new SpaceIdentityRefusedError('executor_mismatch');
  }

  // `person.sub` is not set on the signed-in person: the verified token carries the account id.
  // The token was verified a moment ago, so a failure here is a session problem, not a retry.
  const verified = await verifyPrivyAuthToken(authToken.trim());
  if (!verified.ok) {
    throw new SignedInPersonRequiredError('no_session');
  }
  const wallet = await findPrivySmartWalletAddress(verified.userId);
  if (!wallet.ok) {
    throw new SpaceIdentityUnavailableError();
  }
  if (!wallet.address) {
    throw new SpaceIdentityRefusedError('no_caller_wallet');
  }
  const isCreator = await readFactory(
    () =>
      web3Client.readContract({
        address: factory,
        abi: daoSpaceFactoryImplementationAbi,
        functionName: 'isSpaceCreator',
        args: [BigInt(web3SpaceId), wallet.address as `0x${string}`],
        blockTag: 'latest',
      }) as Promise<boolean>,
  );
  if (!isCreator) {
    throw new SpaceIdentityRefusedError('not_creator');
  }

  const [existing] = await db
    .select({ id: spaces.id })
    .from(spaces)
    .where(
      or(
        eq(spaces.web3SpaceId, web3SpaceId),
        sql`lower(${spaces.address}) = ${address.toLowerCase()}`,
      ),
    )
    .limit(1);
  if (existing) {
    throw new SpaceIdentityConflictError();
  }
  return { sub: verified.userId };
}

/** A duplicate-key error on the id or address column, should such an index exist. */
function isIdentityDuplicateKey(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string; cause?: unknown };
  if (!e || typeof e !== 'object') return false;
  if (e.code === '23505') {
    return /web3_(space_id|address)/.test(e.constraint ?? '');
  }
  return e.cause ? isIdentityDuplicateKey(e.cause) : false;
}

/** The one create path for the action and the route: verify, then write. */
export async function createVerifiedSpace(
  input: CreateSpaceInput & VerifiedSpaceIdentity,
  { db, authToken }: { db: DatabaseInstance; authToken: string },
) {
  const { sub } = await verifySpaceIdentityOnCreate(input, { db, authToken });
  try {
    return await createSpace(input, { db, formHoldOf: sub });
  } catch (error) {
    if (isIdentityDuplicateKey(error)) {
      throw new SpaceIdentityConflictError();
    }
    throw error;
  }
}
