'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import {
  isMember as isMemberConfig,
  publicClient,
} from '@hypha-platform/core/space-chain';
import useSWR from 'swr';

export const useSpaceMember = ({
  spaceId,
  refreshInterval = 30000,
}: {
  spaceId?: number;
  refreshInterval?: number;
}) => {
  const { user } = useAuthentication();

  const {
    data: isMember,
    isLoading: isMemberLoading,
    error,
    mutate,
  } = useSWR(
    user?.wallet?.address && typeof spaceId === 'number'
      ? [user.wallet.address, spaceId, 'isMember']
      : null,
    async ([address, spaceId]) =>
      await publicClient.readContract(
        isMemberConfig({ spaceId: BigInt(spaceId), memberAddress: address }),
      ),
    {
      refreshInterval,
    },
  );

  return {
    isMember,
    isMemberLoading,
    error,
    revalidateIsMember: mutate,
  };
};
