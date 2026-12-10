'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import { useSpaceMember } from './use-space-member';
import { useMemberWeb3SpaceIds } from './use-member-web3-space-ids';
import { useIsDelegate } from '@hypha-platform/core/use-is-delegate';
import { useSpaceDetailsWeb3Rpc } from '@hypha-platform/core/use-space-details';
import { useSpaceBySlug } from '@hypha-platform/core/space-by-slug';
import type { Space } from '@hypha-platform/core/space-types';
import { useOrganisationSpacesBySingleSlug } from '@hypha-platform/core/organisation-spaces';
import {
  getDelegatesForSpace,
  getDelegators,
  getSpaceDetails,
  isMember as isMemberConfig,
  publicClient,
} from '@hypha-platform/core/space-chain';
import { UserSpaceState } from '../user-space-state';
import { useMemo } from 'react';
import useSWR from 'swr';

export { UserSpaceState };

export function useUserSpaceState({
  spaceId,
  spaceSlug,
  space,
}: {
  spaceId?: number;
  spaceSlug?: string;
  space?: Space | null;
}): {
  userState: UserSpaceState;
  isLoading: boolean;
  isDirectAccessPending: boolean;
} {
  const { isAuthenticated, user } = useAuthentication();
  const spaceFromHook = useSpaceBySlug(spaceSlug || '');
  const effectiveSpace = space || spaceFromHook.space;
  const effectiveSpaceId = spaceId || effectiveSpace?.web3SpaceId;

  const { isMember, isMemberLoading } = useSpaceMember({
    spaceId: effectiveSpaceId as number,
  });

  const { isDelegate, isLoading: isDelegateLoading } = useIsDelegate({
    spaceId: effectiveSpaceId as number,
    userAddress: user?.wallet?.address,
  });

  const shouldCheckMemberSpaceParticipant =
    isAuthenticated &&
    !!user?.wallet?.address &&
    !!effectiveSpaceId &&
    !isMemberLoading &&
    !isDelegateLoading &&
    !isMember &&
    !isDelegate;

  const {
    web3SpaceIds: userMemberWeb3SpaceIds,
    isLoading: isUserMemberWeb3SpaceIdsLoading,
  } = useMemberWeb3SpaceIds({
    personAddress: shouldCheckMemberSpaceParticipant
      ? user?.wallet?.address
      : undefined,
  });

  const {
    spaceDetails: hostSpaceDetails,
    isLoading: isHostSpaceDetailsLoading,
  } = useSpaceDetailsWeb3Rpc({
    spaceId: shouldCheckMemberSpaceParticipant ? effectiveSpaceId : undefined,
  });

  const hostMemberAddressesKey = useMemo(() => {
    const members = hostSpaceDetails?.members;
    if (!members?.length) return '';
    return members
      .map((member: string) => member.toLowerCase())
      .sort()
      .join(',');
  }, [hostSpaceDetails?.members]);

  const userMemberSpaceIdsKey = useMemo(() => {
    if (!userMemberWeb3SpaceIds?.length) return '';
    return userMemberWeb3SpaceIds
      .map((id) => id.toString())
      .sort()
      .join(',');
  }, [userMemberWeb3SpaceIds]);

  const {
    data: isMemberSpaceParticipant,
    isLoading: isMemberSpaceParticipantLoading,
  } = useSWR(
    shouldCheckMemberSpaceParticipant &&
      hostMemberAddressesKey &&
      userMemberSpaceIdsKey
      ? [
          'memberSpaceParticipant',
          effectiveSpaceId,
          hostMemberAddressesKey,
          userMemberSpaceIdsKey,
        ]
      : null,
    async () => {
      const hostMembersLower = new Set(
        hostSpaceDetails!.members.map((member: string) => member.toLowerCase()),
      );

      for (const spaceId of userMemberWeb3SpaceIds!) {
        try {
          const details = await publicClient.readContract(
            getSpaceDetails({ spaceId }),
          );
          const executor = details[9] as string | undefined;
          if (
            typeof executor === 'string' &&
            hostMembersLower.has(executor.toLowerCase())
          ) {
            return true;
          }
        } catch (error) {
          console.error(
            `Error checking member-space access for space ${spaceId}:`,
            error,
          );
        }
      }

      return false;
    },
  );

  const effectiveSpaceSlug = spaceSlug || effectiveSpace?.slug || '';
  const { spaces: organisationSpaces, isLoading: isOrganisationSpacesLoading } =
    useOrganisationSpacesBySingleSlug(effectiveSpaceSlug);

  const organisationSpaceIds = useMemo(() => {
    if (!organisationSpaces || !effectiveSpaceId) return [];
    return organisationSpaces
      .filter(
        (s) =>
          s.web3SpaceId &&
          s.web3SpaceId !== effectiveSpaceId &&
          typeof s.web3SpaceId === 'number',
      )
      .map((s) => s.web3SpaceId as number);
  }, [organisationSpaces, effectiveSpaceId]);

  const orgMembershipResults = useSWR(
    user?.wallet?.address && organisationSpaceIds.length > 0 && isAuthenticated
      ? ['orgMembership', user.wallet.address, ...organisationSpaceIds.sort()]
      : null,
    async () => {
      if (!user?.wallet?.address || organisationSpaceIds.length === 0) {
        return { isOrgMember: false, isOrgDelegate: false };
      }

      const userAddress = user.wallet.address as `0x${string}`;

      const membershipChecks = await Promise.all(
        organisationSpaceIds.map(async (spaceId) => {
          try {
            const [isMemberResult, delegates, spaceDetails] = await Promise.all(
              [
                publicClient.readContract(
                  isMemberConfig({
                    spaceId: BigInt(spaceId),
                    memberAddress: userAddress,
                  }),
                ),
                publicClient.readContract(
                  getDelegatesForSpace({ spaceId: BigInt(spaceId) }),
                ),
                publicClient.readContract(
                  getSpaceDetails({ spaceId: BigInt(spaceId) }),
                ),
              ],
            );

            const isInDelegates = delegates.some(
              (delegate) =>
                delegate.toLowerCase() === userAddress.toLowerCase(),
            );

            let isDelegate = false;
            if (isInDelegates) {
              const [, , , , members] = spaceDetails;
              const delegators = await publicClient.readContract(
                getDelegators({
                  user: userAddress,
                  spaceId: BigInt(spaceId),
                }),
              );

              const membersLower = members.map((member: string) =>
                member?.toLowerCase(),
              );
              isDelegate = delegators.some((delegator: `0x${string}`) =>
                membersLower.includes(delegator?.toLowerCase()),
              );
            }

            return {
              isMember: isMemberResult,
              isDelegate,
            };
          } catch (error) {
            console.error(
              `Error checking membership for space ${spaceId}:`,
              error,
            );
            return { isMember: false, isDelegate: false };
          }
        }),
      );

      const isOrgMember = membershipChecks.some((check) => check.isMember);
      const isOrgDelegate = membershipChecks.some((check) => check.isDelegate);

      return { isOrgMember, isOrgDelegate };
    },
  );

  const { data: orgMembershipData, isLoading: isOrgMembershipLoading } =
    orgMembershipResults;
  const isOrgMember = orgMembershipData?.isOrgMember ?? false;
  const isOrgDelegate = orgMembershipData?.isOrgDelegate ?? false;

  const userState = useMemo(() => {
    if (!isAuthenticated || !user) {
      return UserSpaceState.NOT_LOGGED_IN;
    }

    if (isMember || isDelegate || isMemberSpaceParticipant) {
      return UserSpaceState.LOGGED_IN_SPACE;
    }

    if (isOrgMember || isOrgDelegate) {
      return UserSpaceState.LOGGED_IN_ORG;
    }

    return UserSpaceState.LOGGED_IN;
  }, [
    isAuthenticated,
    user,
    isMember,
    isDelegate,
    isMemberSpaceParticipant,
    isOrgMember,
    isOrgDelegate,
  ]);

  const isMemberSpaceParticipantPathLoading =
    shouldCheckMemberSpaceParticipant &&
    (isUserMemberWeb3SpaceIdsLoading ||
      isHostSpaceDetailsLoading ||
      isMemberSpaceParticipantLoading);

  const isLoading =
    isMemberLoading ||
    isDelegateLoading ||
    isMemberSpaceParticipantPathLoading ||
    isOrganisationSpacesLoading ||
    isOrgMembershipLoading ||
    spaceFromHook.isLoading;

  // Direct membership only. The org/sibling scan stays out of this flag so a
  // non-member still gets the invite instead of an empty tab.
  const isDirectAccessPending =
    Boolean(isAuthenticated && user) &&
    !isMember &&
    !isDelegate &&
    (isMemberLoading || isDelegateLoading);

  return {
    userState,
    isLoading,
    isDirectAccessPending,
  };
}
