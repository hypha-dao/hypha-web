'use server';

import { db } from '@hypha-platform/storage-postgres';
import { findAllOrganizationSpacesForNodeById } from '@hypha-platform/core/server';
import type { Space } from '../../types';
import { fetchSpaceDetails } from '../../shared/web3/fetch-space-details';
import { fetchSpaceProposalsIds } from '../../client/web3/fetch/fetchSpaceProposalsIds';
import { formMap } from './internal';
import { mapDbSpaceToSpace } from '../map-db-space';
import { isAddress } from 'ethers';

interface GetAllOrganizationSpacesForNodeByIdProps {
  id?: number | null;
}

export async function getAllOrganizationSpacesForNodeById(
  props: GetAllOrganizationSpacesForNodeByIdProps = {},
): Promise<Space[]> {
  try {
    const spaces = await findAllOrganizationSpacesForNodeById(props, { db });

    const spacesWithWeb3Id = spaces.filter(
      ({ web3SpaceId }) =>
        typeof web3SpaceId === 'number' &&
        Number.isSafeInteger(web3SpaceId) &&
        web3SpaceId > 0,
    );
    const web3SpaceIds = spacesWithWeb3Id.map(({ web3SpaceId }) =>
      BigInt(web3SpaceId!),
    );
    const [web3details, web3proposalsIds] = await Promise.all([
      fetchSpaceDetails({ spaceIds: web3SpaceIds }),
      fetchSpaceProposalsIds({ spaceIds: web3SpaceIds }),
    ]);

    const details = formMap(web3details);
    const proposalsIds = formMap(web3proposalsIds);

    return spaces.map((space) => {
      const mappedSpace = mapDbSpaceToSpace(space);

      if (!Number.isSafeInteger(space.web3SpaceId)) {
        return mappedSpace;
      }

      const spaceDetails = details.get(BigInt(space.web3SpaceId as number));
      const spaceProposals = proposalsIds.get(
        BigInt(space.web3SpaceId as number),
      );

      return {
        ...mappedSpace,
        memberCount: spaceDetails?.members?.length ?? 0,
        memberAddresses: Array.isArray(spaceDetails?.members)
          ? spaceDetails!.members
              .filter((m): m is string => typeof m === 'string')
              .map((m) => m.toLowerCase())
              .filter((m): m is `0x${string}` => isAddress(m))
          : [],
        documentCount: spaceProposals?.accepted.length ?? 0,
      };
    });
  } catch (error) {
    throw new Error('Failed to get spaces', {
      cause: error instanceof Error ? error : new Error(String(error)),
    });
  }
}
