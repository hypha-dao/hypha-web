'use client';

import useSWR from 'swr';
import type { Address } from '@hypha-platform/core/network-directory';
import {
  getDelegators,
  getMemberSpaces,
  getSpaceDetails,
  getSpacesForDelegate,
  publicClient,
} from '@hypha-platform/core/space-chain';

export function useMemberWeb3SpaceIds({
  personAddress,
}: {
  personAddress: Address | undefined;
}) {
  const {
    data: web3SpaceIds,
    isLoading,
    error,
    mutate,
  } = useSWR(
    personAddress ? [personAddress, 'getMemberAndDelegatedSpaces'] : null,
    async ([address]) => {
      let memberSpaces;
      let delegatedSpaces;
      try {
        [memberSpaces, delegatedSpaces] = await Promise.all([
          publicClient.readContract(
            getMemberSpaces({ memberAddress: address }),
          ),
          publicClient.readContract(
            getSpacesForDelegate({ user: address as `0x${string}` }),
          ),
        ]);
      } catch (fetchError) {
        throw fetchError;
      }

      const filteredDelegated = (
        await Promise.all(
          (delegatedSpaces ?? []).map(async (spaceId) => {
            let delegators;
            try {
              delegators = await publicClient.readContract(
                getDelegators({
                  user: address as `0x${string}`,
                  spaceId,
                }),
              );
            } catch (delegatorsError) {
              return null;
            }

            let spaceDetailsRaw;
            try {
              spaceDetailsRaw = await publicClient.readContract(
                getSpaceDetails({ spaceId }),
              );
            } catch (detailsError) {
              return null;
            }

            const [
              unity,
              quorum,
              votingPowerSource,
              tokenAdresses,
              members,
              exitMethod,
              joinMethod,
              createdAt,
              creator,
              executor,
            ] = spaceDetailsRaw;

            const membersLower = members.map((member: string) =>
              member?.toLowerCase(),
            );
            const isValid = delegators.some((delegator: Address) =>
              membersLower.includes(delegator?.toLowerCase()),
            );

            return isValid ? spaceId : null;
          }),
        )
      ).filter((id): id is bigint => id !== null);

      const allSpaces = Array.from(
        new Set([...(memberSpaces ?? []), ...filteredDelegated]),
      );

      return allSpaces;
    },
    { revalidateOnFocus: true },
  );

  return {
    web3SpaceIds,
    isLoading,
    error,
    mutate,
  };
}
