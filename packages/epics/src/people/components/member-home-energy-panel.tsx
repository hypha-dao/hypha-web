'use client';

import useSWR from 'swr';
import {
  memberEnergyHomePath,
  type MemberEnergyHomeRequestOptions,
  type MemberEnergyHomeResponse,
} from '@hypha-platform/core/energy-home';
import { useJwt } from '@hypha-platform/core/use-jwt';

/** Above the 8s route deadline so a late but valid body is not aborted. */
const ENERGY_HOME_TIMEOUT_MS = 12_000;

export function useMemberEnergyCommunities(
  personSlug: string | null | undefined,
  options?: MemberEnergyHomeRequestOptions,
) {
  const { jwt } = useJwt();
  const includeTelemetry = options?.includeTelemetry !== false;
  const endpoint = personSlug
    ? memberEnergyHomePath(personSlug, { includeTelemetry })
    : null;
  const { data, error, isLoading, mutate } = useSWR(
    jwt && endpoint ? [endpoint, jwt] : null,
    async ([path, token]) => {
      const response = await fetch(path, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(ENERGY_HOME_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error('Failed to load energy home');
      }
      return (await response.json()) as MemberEnergyHomeResponse;
    },
    {
      refreshInterval: options?.refreshInterval ?? 0,
      revalidateOnFocus: options?.revalidateOnFocus ?? includeTelemetry,
      shouldRetryOnError: false,
    },
  );

  return {
    communities: data?.communities ?? [],
    isLoading: Boolean(endpoint && jwt && isLoading && data == null),
    error,
    refresh: () => mutate(),
  };
}
