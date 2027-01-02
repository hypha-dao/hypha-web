import 'server-only';

import { getSpaceVisibility } from '@hypha-platform/core/client';
import { web3Client } from '@hypha-platform/core/server';
import { within } from './within';

/** How long the page waits for the chain before it leaves the read to the browser. */
const ACCESS_WAIT_MS = 1200;

type ReadVisibility = (web3SpaceId: number) => Promise<unknown>;

const readVisibility: ReadVisibility = (web3SpaceId) =>
  web3Client.readContract(getSpaceVisibility({ spaceId: BigInt(web3SpaceId) }));

/**
 * The space's on-chain access level (0 PUBLIC .. 3 SPACE) for the page that
 * is being rendered, read fresh each time. `undefined` when the chain did not
 * answer in time: the browser reads it as it always did.
 */
export async function readSpaceAccessForPage(
  web3SpaceId: number,
  read: ReadVisibility = readVisibility,
  waitMs: number = ACCESS_WAIT_MS,
): Promise<number | undefined> {
  const visibility = (await within(read(web3SpaceId), waitMs)) as
    | { access?: unknown }
    | readonly unknown[]
    | null
    | undefined;
  if (!visibility) return undefined;
  const raw =
    'access' in visibility
      ? visibility.access
      : (visibility as readonly unknown[])[1];
  if (typeof raw !== 'bigint' && typeof raw !== 'number') return undefined;
  const level = Number(raw);
  return Number.isInteger(level) && level >= 0 && level <= 3
    ? level
    : undefined;
}
