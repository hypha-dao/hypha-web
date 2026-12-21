'use client';

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import useSWR from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  memberHomeCallsWindow,
  type MemberHomeFeed,
  type MemberHomeRecommendations,
} from '@hypha-platform/core/member-home-feed';
import { POLL } from '@hypha-platform/core/poll';
import { useJwt } from '@hypha-platform/core/use-jwt';

/** Past the server deadline, and before the ~40s function limit. */
const HOME_FEED_TIMEOUT_MS = 25_000;

export class HomeFeedHttpError extends Error {
  constructor(readonly status: number) {
    super(`Home request failed with ${status}`);
    this.name = 'HomeFeedHttpError';
  }
}

async function fetchWithToken<T>(url: string, token: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(HOME_FEED_TIMEOUT_MS),
  });
  if (!response.ok) throw new HomeFeedHttpError(response.status);
  return (await response.json()) as T;
}

/**
 * Proposals voted on in this session. The chain read behind the feed can lag a
 * just-mined vote; this keeps the voted row off Home and the SEE ALL list.
 */
const votedProposalIds = new Set<number>();
const votedListeners = new Set<() => void>();
let votedSnapshot: ReadonlySet<number> = new Set();

export function markProposalVoted(id: number) {
  if (votedProposalIds.has(id)) return;
  votedProposalIds.add(id);
  votedSnapshot = new Set(votedProposalIds);
  for (const listener of votedListeners) listener();
}

function subscribeVoted(listener: () => void) {
  votedListeners.add(listener);
  return () => {
    votedListeners.delete(listener);
  };
}

export function useVotedProposalIds(): ReadonlySet<number> {
  return useSyncExternalStore(
    subscribeVoted,
    () => votedSnapshot,
    () => votedSnapshot,
  );
}

function useHomeToken() {
  const { isAuthenticated, isLoading, user } = useAuthentication();
  const { jwt, isLoadingJwt } = useJwt();
  const jwtRef = useRef(jwt);
  jwtRef.current = jwt;
  const memberId = user?.id ?? null;
  return {
    memberId,
    ready: Boolean(isAuthenticated && memberId && jwt),
    authLoading: isLoading || isLoadingJwt,
    authenticated: isAuthenticated,
    jwtRef,
  };
}

/**
 * The Home feed for the signed-in member. Shared by Home and the SEE ALL pages
 * so moving between them does not refetch. Voted proposals are filtered out.
 */
export function useHomeFeed() {
  const { memberId, ready, authLoading, authenticated, jwtRef } =
    useHomeToken();
  const [callsWindow] = useState(() => memberHomeCallsWindow(new Date()));
  const key = ready
    ? ([
        '/api/v1/people/me/home',
        memberId,
        callsWindow.from.toISOString(),
        callsWindow.to.toISOString(),
      ] as const)
    : null;
  const { data, error, isLoading, mutate } = useSWR<MemberHomeFeed | null>(
    key,
    async () => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const params = new URLSearchParams({
        from: callsWindow.from.toISOString(),
        to: callsWindow.to.toISOString(),
      });
      try {
        return await fetchWithToken<MemberHomeFeed>(
          `/api/v1/people/me/home?${params.toString()}`,
          token,
        );
      } catch (cause) {
        if (cause instanceof HomeFeedHttpError && cause.status === 404) {
          return null;
        }
        throw cause;
      }
    },
    {
      refreshInterval: POLL.BACKGROUND,
      revalidateOnFocus: false,
      keepPreviousData: true,
    },
  );
  const voted = useVotedProposalIds();
  const feed = useMemo(() => {
    if (!data) return data;
    if (voted.size === 0) return data;
    return {
      ...data,
      proposals: data.proposals.filter((proposal) => !voted.has(proposal.id)),
    };
  }, [data, voted]);
  const retry = useCallback(() => {
    void mutate();
  }, [mutate]);
  return {
    feed,
    error,
    isLoading: authLoading || (ready && isLoading && data === undefined),
    authenticated,
    authLoading,
    retry,
  };
}

/** Spaces and open quests outside the viewer's spaces. */
export function useHomeRecommendations({
  enabled,
  spaces = 3,
  quests = 3,
  includeMemberSpaces = false,
}: {
  enabled: boolean;
  spaces?: number;
  quests?: number;
  includeMemberSpaces?: boolean;
}) {
  const { memberId, ready, jwtRef } = useHomeToken();
  const key =
    enabled && ready
      ? ([
          '/api/v1/people/me/home/recommendations',
          memberId,
          spaces,
          quests,
          includeMemberSpaces,
        ] as const)
      : null;
  const { data, error, isLoading, mutate } = useSWR<MemberHomeRecommendations>(
    key,
    async () => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const params = new URLSearchParams({
        spaces: String(spaces),
        quests: String(quests),
      });
      return fetchWithToken<MemberHomeRecommendations>(
        `/api/v1/people/me/home/recommendations?${params.toString()}`,
        token,
      );
    },
    { revalidateOnFocus: false, refreshInterval: POLL.SLOW },
  );
  const retry = useCallback(() => {
    void mutate();
  }, [mutate]);
  return {
    recommendations: data,
    error,
    isLoading: !data && !error && (isLoading || !ready),
    retry,
  };
}
