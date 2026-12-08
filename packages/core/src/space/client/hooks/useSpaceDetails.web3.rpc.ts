'use client';

import { publicClient } from '../../../common/web3/public-client';
import useSWR from 'swr';
import { getSpaceDetails } from '../../shared/web3/get-space-details';
import React from 'react';

export const useSpaceDetailsWeb3Rpc = ({
  spaceId,
}: {
  spaceId?: number | null;
}) => {
  const { data, isLoading, error, mutate } = useSWR(
    spaceId != null ? [spaceId, 'spaceDetails'] : null,
    async ([spaceId]) =>
      publicClient.readContract(getSpaceDetails({ spaceId: BigInt(spaceId) })),
    { revalidateOnFocus: true },
  );

  const spaceDetails = React.useMemo(() => {
    if (data) {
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
      ] = data;
      return {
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
      };
    }
  }, [data]);
  return {
    spaceDetails,
    isLoading,
    error,
    refresh: mutate,
  };
};
