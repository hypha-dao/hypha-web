import { cache } from 'react';

import {
  connectionFor,
  findSpaceShellBySlug,
} from '@hypha-platform/core/server';

/**
 * One space-row read per request. The layout and the screen share it, and
 * it does not load members or documents.
 */
export const getSpaceShell = cache((slug: string) =>
  findSpaceShellBySlug(
    { slug },
    {
      db: connectionFor({
        actor: { kind: 'service', name: 'space-shell' },
      }),
    },
  ),
);

/**
 * The space's on-chain id for a screen that reads nothing else from the row.
 * Handing it to the access check lets that start at once, instead of after
 * the client's own space request. `undefined` when the row cannot be read: the
 * client then resolves it as before.
 */
export async function getSpaceShellWeb3Id(
  slug: string,
): Promise<number | undefined> {
  try {
    return (await getSpaceShell(slug))?.web3SpaceId ?? undefined;
  } catch (error) {
    console.error('Failed to read the space shell:', error);
    return undefined;
  }
}
