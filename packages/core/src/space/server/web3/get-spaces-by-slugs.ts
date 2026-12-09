'use server';

import { db } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../../common/server/types';
import { findAllSpacesBySlugs } from '@hypha-platform/core/server';
import type { Space } from '../../types';
import { fetchSpaceDetails } from '../../shared/web3/fetch-space-details';
import { fetchSpaceProposalsIds } from '../../client/web3/fetch/fetchSpaceProposalsIds';
import { formMap } from './internal';
import { attachEnergyEnabled } from '../attach-energy-enabled';
import { mapDbSpaceToSpace } from '../map-db-space';

export async function getSpacesBySlugs(
  slugs: string[],
  { parentOnly = true }: { parentOnly?: boolean } = {},
  // Optional, for the data-access boundary (#2745); existing callers keep the default.
  connection: DbConfig['db'] = db,
): Promise<Space[]> {
  if (slugs.length === 0) return [];

  try {
    const spaces = await findAllSpacesBySlugs(
      { slugs, parentOnly },
      { db: connection },
    );

    const spacesWithWeb3Id = spaces.filter(
      ({ web3SpaceId }) => web3SpaceId !== null,
    );
    const web3SpaceIds = spacesWithWeb3Id.map(({ web3SpaceId }) =>
      BigInt(web3SpaceId!),
    );
    const [web3details, web3proposalsIds] = await Promise.all([
      fetchSpaceDetails({ spaceIds: web3SpaceIds, allowFailure: true }),
      fetchSpaceProposalsIds({ spaceIds: web3SpaceIds, allowFailure: true }),
    ]);

    const details = formMap(web3details);
    const proposalsIds = formMap(web3proposalsIds);

    const mapped = spaces.map((space) => {
      const mappedSpace = mapDbSpaceToSpace(space);

      if (space.web3SpaceId === null) {
        return mappedSpace;
      }

      const spaceDetails = details.get(BigInt(space.web3SpaceId));
      const spaceProposals = proposalsIds.get(BigInt(space.web3SpaceId));
      const onChainDataMissing = !spaceDetails || !spaceProposals;

      return {
        ...mappedSpace,
        onChainDataMissing,
        memberCount: spaceDetails?.members?.length ?? 0,
        documentCount: spaceProposals?.accepted.length ?? 0,
      };
    });
    return attachEnergyEnabled(mapped, { db: connection });
  } catch (error) {
    throw new Error(`Failed to get spaces: ${error}`);
  }
}
