'use client';

import { publicClient } from '../../../common/web3/public-client';
import { getDelegatesForSpace } from '../web3/dao-space-factory/get-delegates-for-space';
import useSWR from 'swr';

export const useDelegatesForSpaces = ({ spaceId }: { spaceId?: bigint }) => {
  const { data, isLoading, error } = useSWR(
    spaceId ? [spaceId, 'delegates'] : null,
    async ([spaceId]) =>
      publicClient.readContract(getDelegatesForSpace({ spaceId })),
    { revalidateOnFocus: true },
  );

  return {
    data,
    isLoading,
    error,
  };
};
