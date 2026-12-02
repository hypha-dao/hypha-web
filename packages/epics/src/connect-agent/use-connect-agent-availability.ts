'use client';

import useSWR from 'swr';
import { useJwt } from '@hypha-platform/core/client';

/**
 * TEMPORARY pilot gate (#2717). Mirrors the answer of `GET /api/v1/people/me/connect-agent`: the
 * server decides who may see "Connect your agent" and the browser only learns yes or no plus the
 * two public addresses. Anything unexpected (no sign-in, an error, an old answer shape) is "no".
 */
export type ConnectAgentAvailability =
  | { available: false }
  | { available: true; mcpUrl: string; authUrl: string };

const ENDPOINT = '/api/v1/people/me/connect-agent';
const UNAVAILABLE: ConnectAgentAvailability = { available: false };

const isAddress = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

export function parseAvailability(body: unknown): ConnectAgentAvailability {
  if (!body || typeof body !== 'object') return UNAVAILABLE;
  const { available, mcpUrl, authUrl } = body as Record<string, unknown>;
  if (available === true && isAddress(mcpUrl) && isAddress(authUrl)) {
    return { available: true, mcpUrl, authUrl };
  }
  return UNAVAILABLE;
}

export function useConnectAgentAvailability(): ConnectAgentAvailability {
  const { jwt } = useJwt();
  const { data } = useSWR<ConnectAgentAvailability>(
    jwt ? [ENDPOINT, jwt] : null,
    async ([endpoint, token]: [string, string]) => {
      try {
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        return res.ok ? parseAvailability(await res.json()) : UNAVAILABLE;
      } catch {
        return UNAVAILABLE;
      }
    },
    {
      // A token refresh changes the key: keep the last answer so the button does not blink.
      keepPreviousData: true,
      revalidateOnFocus: false,
      dedupingInterval: 5 * 60 * 1000,
    },
  );
  return jwt && data ? data : UNAVAILABLE;
}
