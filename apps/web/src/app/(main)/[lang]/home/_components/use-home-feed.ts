'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import type {
  HomeLayout,
  HomeLayoutInput,
} from '@hypha-platform/core/home-layout';
import {
  memberHomeCallsWindow,
  rollMemberHomeCallsWindow,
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

export async function fetchWithToken<T>(
  url: string,
  token: string,
): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(HOME_FEED_TIMEOUT_MS),
  });
  if (!response.ok) throw new HomeFeedHttpError(response.status);
  return (await response.json()) as T;
}

/**
 * Proposals each member voted on in this tab. The chain read behind the feed
 * can lag a just-mined vote; this keeps the voted row off Home and the SEE ALL
 * list. Keyed by member, so another account signing in here sees its own list.
 */
const votedByMember = new Map<string, ReadonlySet<number>>();
const votedListeners = new Set<() => void>();
const NO_VOTES: ReadonlySet<number> = new Set();

export function markProposalVoted(memberId: string, id: number) {
  const current = votedByMember.get(memberId) ?? NO_VOTES;
  if (current.has(id)) return;
  votedByMember.set(memberId, new Set([...current, id]));
  for (const listener of votedListeners) listener();
}

export function readVotedProposalIds(
  memberId: string | null,
): ReadonlySet<number> {
  return (memberId && votedByMember.get(memberId)) || NO_VOTES;
}

function subscribeVoted(listener: () => void) {
  votedListeners.add(listener);
  return () => {
    votedListeners.delete(listener);
  };
}

export function useVotedProposalIds(
  memberId: string | null,
): ReadonlySet<number> {
  return useSyncExternalStore(
    subscribeVoted,
    () => readVotedProposalIds(memberId),
    () => NO_VOTES,
  );
}

/** Today plus the coming week, moved forward when the local day rolls over. */
export function useHomeCallsWindow(): { from: Date; to: Date } {
  const [callsWindow, setCallsWindow] = useState(() =>
    memberHomeCallsWindow(new Date()),
  );
  useEffect(() => {
    const roll = () =>
      setCallsWindow((current) =>
        rollMemberHomeCallsWindow(current, new Date()),
      );
    const id = window.setInterval(roll, 60_000);
    document.addEventListener('visibilitychange', roll);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', roll);
    };
  }, []);
  return callsWindow;
}

/** The routes Home reads for a member. Every SWR key of Home starts with one. */
const HOME_DATA_PATHS = ['/api/v1/people/me/home', '/api/v1/people/me/drafts'];

/** A key of Home, `[path, memberId, ...]`, read for this member. */
function isHomeDataKeyOf(key: unknown, memberId: string): boolean {
  if (!Array.isArray(key) || key[1] !== memberId) return false;
  const path: unknown = key[0];
  return (
    typeof path === 'string' &&
    HOME_DATA_PATHS.some((home) => path.startsWith(home))
  );
}

/**
 * Drops from the cache what Home read for a member, when that member stops
 * being the one Home reads for: a sign-out starts, the session ends, or
 * another member signs in. `memberId` is the member Home reads for now.
 *
 * Only the keys of the member who left are touched, so the first read of the
 * member who arrives is not thrown away with them. A read of the member who
 * left that is still on its way is not written back either.
 */
function useDropHomeDataOfMemberWhoLeft(memberId: string | null) {
  const { cache, mutate } = useSWRConfig();
  const before = useRef(memberId);
  useEffect(() => {
    const left = before.current;
    before.current = memberId;
    if (!left || left === memberId) return;
    void mutate((key) => isHomeDataKeyOf(key, left), undefined, {
      revalidate: false,
    });
    // The pages of a paged list (signals) are keys as above. The list itself
    // is kept under a key of its own, which the filter above is not given.
    const member = JSON.stringify(left);
    for (const key of [...cache.keys()]) {
      if (
        key.startsWith('$inf$') &&
        key.includes(member) &&
        HOME_DATA_PATHS.some((home) => key.includes(home))
      ) {
        void mutate(key, undefined, { revalidate: false });
      }
    }
  }, [cache, memberId, mutate]);
}

/**
 * The signed-in member and their access token, for the Home requests.
 *
 * `ready` is false from the moment a sign-out starts: the session takes a
 * moment to end, and Home must not go on showing, or reading, what belongs to
 * the member who is leaving.
 */
export function useHomeToken() {
  const { isAuthenticated, isLoading, isLoggingOut, user } =
    useAuthentication();
  const { jwt, isLoadingJwt } = useJwt();
  const jwtRef = useRef(jwt);
  jwtRef.current = jwt;
  const memberId = user?.id ?? null;
  const ready = Boolean(isAuthenticated && !isLoggingOut && memberId && jwt);
  useDropHomeDataOfMemberWhoLeft(ready ? memberId : null);
  return {
    memberId,
    ready,
    authLoading: isLoading || isLoadingJwt,
    authenticated: isAuthenticated,
    jwtRef,
  };
}

/**
 * A feed and the member it was read for. `feed` is null when that member has
 * no profile yet.
 */
type FetchedFeed = { feed: MemberHomeFeed | null; memberId: string | null };

/**
 * The Home feed for the signed-in member. Shared by Home and the SEE ALL pages
 * so moving between them does not refetch. Voted proposals are filtered out.
 * `saveLayout` stores the member's Home layout and puts it in the feed.
 *
 * A feed read for another member is never given: after a switch of account,
 * and until the new member can be asked for, there is no feed, whatever is
 * still in the cache.
 */
export function useHomeFeed() {
  const { memberId, ready, authLoading, authenticated, jwtRef } =
    useHomeToken();
  const callsWindow = useHomeCallsWindow();
  const key = ready
    ? ([
        '/api/v1/people/me/home',
        memberId,
        callsWindow.from.toISOString(),
        callsWindow.to.toISOString(),
      ] as const)
    : null;
  const { data, error, isLoading, mutate } = useSWR<FetchedFeed>(
    key,
    async ([, member, from, to]: readonly [
      string,
      string | null,
      string,
      string,
    ]) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const params = new URLSearchParams({ from, to });
      try {
        const feed = await fetchWithToken<MemberHomeFeed>(
          `/api/v1/people/me/home?${params.toString()}`,
          token,
        );
        return { feed, memberId: member };
      } catch (cause) {
        if (cause instanceof HomeFeedHttpError && cause.status === 404) {
          return { feed: null, memberId: member };
        }
        throw cause;
      }
    },
    {
      refreshInterval: POLL.BACKGROUND,
      revalidateOnFocus: false,
      keepPreviousData: true,
      // First open of Home / SEE ALL can hit the 20s server deadline on a cold
      // function; retry transient failures so Try Again is rarely needed.
      errorRetryCount: 2,
      errorRetryInterval: 1_500,
      shouldRetryOnError: (err) => {
        if (err instanceof HomeFeedHttpError) {
          return err.status === 503 || err.status >= 500;
        }
        if (!(err instanceof Error)) return false;
        return (
          err.name === 'TimeoutError' ||
          err.name === 'AbortError' ||
          /timeout|aborted|taking too long/i.test(err.message)
        );
      },
    },
  );
  // `keepPreviousData` keeps the feed of the key before, and the key before
  // can be another member's: only a feed read for this member counts.
  const own =
    ready && data !== undefined && data.memberId === memberId
      ? data.feed
      : undefined;
  const voted = useVotedProposalIds(memberId);
  const feed = useMemo(() => {
    if (!own) return own;
    if (voted.size === 0) return own;
    return {
      ...own,
      proposals: own.proposals.filter((proposal) => !voted.has(proposal.id)),
    };
  }, [own, voted]);
  const retry = useCallback(() => {
    void mutate();
  }, [mutate]);
  const markVoted = useCallback(
    (proposalId: number) => {
      if (memberId) markProposalVoted(memberId, proposalId);
    },
    [memberId],
  );
  const saveLayout = useCallback(
    async (layout: HomeLayout | null) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      await mutate(
        async (current) => {
          const response = await fetch('/api/v1/people/me/home/layout', {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ layout }),
            signal: AbortSignal.timeout(HOME_FEED_TIMEOUT_MS),
          });
          if (!response.ok) throw new HomeFeedHttpError(response.status);
          const saved = (await response.json()) as {
            layout: HomeLayoutInput | null;
          };
          return current?.feed
            ? {
                ...current,
                feed: { ...current.feed, homeLayout: saved.layout },
              }
            : current;
        },
        {
          // Home takes the new layout at once and goes back if the save fails.
          optimisticData: (current) =>
            current?.feed
              ? { ...current, feed: { ...current.feed, homeLayout: layout } }
              : current ?? { feed: null, memberId },
          rollbackOnError: true,
          populateCache: true,
          revalidate: false,
        },
      );
    },
    [jwtRef, memberId, mutate],
  );
  return {
    feed,
    error,
    // No feed of this member's yet, and it is being read or about to be.
    isLoading:
      authLoading || (ready && own === undefined && (isLoading || !error)),
    authenticated,
    authLoading,
    retry,
    markVoted,
    saveLayout,
  };
}

/** Spaces outside the viewer's spaces, for the new-member Home. */
export function useHomeRecommendations({
  enabled,
  spaces = 3,
}: {
  enabled: boolean;
  spaces?: number;
}) {
  const { memberId, ready, jwtRef } = useHomeToken();
  const key =
    enabled && ready
      ? (['/api/v1/people/me/home/recommendations', memberId, spaces] as const)
      : null;
  const { data, error, isLoading, mutate } = useSWR<MemberHomeRecommendations>(
    key,
    async () => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const params = new URLSearchParams({ spaces: String(spaces) });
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
