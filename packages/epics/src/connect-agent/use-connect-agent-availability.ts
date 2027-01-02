'use client';

import useSWR from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import { useJwt } from '@hypha-platform/core/use-jwt';
import { usePostLoginWorkHeld } from '../common/post-login-work';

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

/** Same rule as the server: https, or http on localhost for local development. */
const LOCAL_HOSTNAME = /(^|.)localhost$/;

const isAddress = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && LOCAL_HOSTNAME.test(url.hostname))
    );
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
  const { isAuthenticated, user } = useAuthentication();
  const { jwt } = useJwt();
  // `useJwt` keeps the last token after sign-out, so the answer is tied to the signed-in person.
  const personId = isAuthenticated ? user?.id : undefined;
  // Right after a sign-in this waits for the profile to answer (a bounded
  // wait): the button it decides on is not what the person is waiting for.
  // Until then the answer is "no", as it is while the request is on its way.
  const held = usePostLoginWorkHeld();
  const { data } = useSWR<ConnectAgentAvailability>(
    personId && jwt && !held ? [ENDPOINT, personId] : null,
    async ([endpoint]: [string, string]) => {
      try {
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${jwt}` },
          cache: 'no-store',
        });
        return res.ok ? parseAvailability(await res.json()) : UNAVAILABLE;
      } catch {
        return UNAVAILABLE;
      }
    },
    {
      // Never keep another person's answer while this one loads.
      keepPreviousData: false,
      revalidateOnFocus: false,
      dedupingInterval: 5 * 60 * 1000,
    },
  );
  return personId && jwt && data ? data : UNAVAILABLE;
}
