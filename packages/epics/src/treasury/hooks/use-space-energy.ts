'use client';

import { POLL } from '@hypha-platform/core/poll';
import { forgetSharedGets, sharedGet } from '@hypha-platform/core/shared-get';
import { spaceEnergyEndpoint } from '@hypha-platform/core/swr-keys';
import React from 'react';
import useSWR from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';

export type SpaceEnergySource = {
  sourceId: `0x${string}`;
  sourceLabel: string;
  /** Human-readable name from ownership token contract, when available. */
  sourceDisplayName?: string;
  sourceType: string;
  ownershipToken: `0x${string}`;
  basePricePerKwh: string;
  active: boolean;
};

export type EnergyParticipantProfile = {
  displayName: string;
  avatarUrl?: string | null;
  subtitle?: string | null;
  profileSlug?: string | null;
  personId?: number | null;
  kind: 'person' | 'space' | 'institutional';
};

export type SpaceEnergyMemberDetail = {
  address: `0x${string}`;
  /** Signed internal energy-credit balance (positive = credit, negative = debt). */
  energyCreditBalance: string | null;
  /** Outstanding debt the member still needs to settle, in stablecoin micro-units (USDC 6dp). */
  debtInStablecoin: string | null;
  /** Credit the member can claim, in stablecoin micro-units (USDC 6dp). */
  creditInStablecoin: string | null;
  /** Consumption meter ids registered for this member on-chain (null if the read failed). */
  deviceIds: number[] | null;
  /** False when the ownership read failed (`ownerships` is then empty, not "owns nothing"). */
  ownershipsOk?: boolean;
  ownerships: {
    sourceId: `0x${string}`;
    sourceLabel: string;
    ownershipBps: number;
  }[];
};

export type SpaceEnergyResponse = {
  enabled: boolean;
  activation?: {
    spaceId: number;
    chainId: number;
    communityProxyAddress: `0x${string}`;
    energyTokenAddress: `0x${string}`;
    adminAddress: `0x${string}`;
    factoryCommunityId?: number | null;
    activatedAt: string;
  };
  /** False when the member roster could not be read on-chain (not the same as an empty roster). */
  memberAddressesOk?: boolean;
  /** False when the source list could not be read on-chain (not the same as no sources). */
  sourcesOk?: boolean;
  /** False when a fee, balance, source or member-detail read failed; those fields are `null`. */
  detailsOk?: boolean;
  overview?: {
    memberCount: number;
    sourceCount: number;
    // Per-field reads can fail (RPC throttling, individual revert from a
    // misconfigured proxy). The API exposes `null` so the UI can render a
    // partial overview instead of erroring out.
    communityFeeBps: number | null;
    aggregatorFeeBps: number | null;
    gridBalance: string | null;
    settledBalance: string | null;
    contractStablecoinBalance: string | null;
    zeroSumOk: boolean | null;
    zeroSumDelta: string | null;
  };
  sources?: SpaceEnergySource[];
  roles?: {
    communityAddress: `0x${string}` | null;
    aggregatorAddress: `0x${string}` | null;
    gridOperator: `0x${string}` | null;
    exportDeviceId: string | null;
  };
  members?: `0x${string}`[];
  memberDetails?: SpaceEnergyMemberDetail[];
  /** Server-resolved display info for people, spaces, and institutional wallets. */
  participantProfiles?: Record<string, EnergyParticipantProfile>;
  optimization?: {
    configured: boolean;
    purposeRanking: string[];
    socialMode: string;
    socialFixedKwh: string;
    socialVariableBps: number;
    socialWallets: { wallet: `0x${string}`; shareBps: number }[];
  } | null;
};

/**
 * Fetches energy data for the given Space. Pass `undefined` (or an empty
 * string) when the Space is not known yet; no request is made in that case.
 */
export const useSpaceEnergy = (spaceSlug: string | undefined) => {
  const { getAccessToken, isLoading: isAuthLoading } = useAuthentication();

  const endpoint = React.useMemo(
    () =>
      !isAuthLoading && spaceSlug?.trim()
        ? spaceEnergyEndpoint(spaceSlug)
        : null,
    [isAuthLoading, spaceSlug],
  );

  const { data, isLoading, mutate, error } = useSWR(
    // `spaceEnergyKey`: the entry the warm-up in `PrefetchMainTabs` writes.
    endpoint ? ([endpoint] as const) : null,
    async ([path]) => {
      const token = await getAccessToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      // A warm-up of this same URL with this same token may be on its way
      // (the person opened the space while it ran): its answer is taken
      // instead of asking again. If that request failed, this one asks for
      // itself: a failed warm-up must not become the screen's error.
      let outcome = await sharedGet(path, headers);
      if (outcome.joined && outcome.kind !== 'ok') {
        forgetSharedGets((url) => url === path);
        outcome = await sharedGet(path, headers);
      }
      if (outcome.kind === 'threw') throw outcome.error;
      if (outcome.kind === 'http-error') {
        throw new Error(`Failed to fetch space energy data: ${outcome.status}`);
      }
      return outcome.data as SpaceEnergyResponse;
    },
    {
      refreshInterval: POLL.BACKGROUND,
      shouldRetryOnError: false,
    },
  );

  // A refresh asked for by the screen (after a change) is a request of its
  // own: it never takes the answer of one sent before the change.
  const refresh = React.useCallback<typeof mutate>(
    (...args) => {
      if (endpoint) forgetSharedGets((url) => url === endpoint);
      return mutate(...args);
    },
    [mutate, endpoint],
  );

  return {
    data,
    isLoading,
    error,
    refresh,
  };
};
