'use client';

import { useCallback, useMemo } from 'react';
import useSWRInfinite from 'swr/infinite';
import {
  MEMBER_HOME_SIGNAL_PAGE_SIZE,
  type MemberHomeSignal,
  type MemberHomeSignalFacets,
  type MemberHomeSignalSort,
  type MemberHomeSignalTimeFilter,
  type MemberHomeSignalsPage,
} from '@hypha-platform/core/member-home-feed';
import { POLL } from '@hypha-platform/core/poll';

import { fetchWithToken, useHomeToken } from './use-home-feed';

export const HOME_SIGNALS_URL = '/api/v1/people/me/home/signals';

export type HomeSignalsQuery = {
  sort: MemberHomeSignalSort;
  /** Slugs of the chosen spaces. None: every member space. */
  spaces?: readonly string[];
  time?: MemberHomeSignalTimeFilter;
  /** A signal type. Empty: every type. */
  type?: string;
  /** Search over the signal title and the space name. */
  query?: string;
};

/** A page, the question it answers, and the member it was read for. */
type FetchedPage = MemberHomeSignalsPage & {
  asked: string;
  memberId: string | null;
};

const NO_PAGES: readonly FetchedPage[] = [];

type PageKey = readonly [
  url: string,
  memberId: string | null,
  asked: string,
  cursor: string,
];

const NO_FACETS: MemberHomeSignalFacets = {
  spaces: [],
  time: { all: 0, week: 0, month: 0 },
  types: [],
};

function searchParams(query: Required<HomeSignalsQuery>): URLSearchParams {
  const params = new URLSearchParams({
    sort: query.sort,
    limit: String(MEMBER_HOME_SIGNAL_PAGE_SIZE),
  });
  for (const slug of query.spaces) params.append('space', slug);
  if (query.time !== 'all') params.set('time', query.time);
  if (query.type) params.set('type', query.type);
  if (query.query) params.set('q', query.query);
  return params;
}

/**
 * Latest signals for the signed-in member, read from the server a page at a
 * time in the order and with the filters asked for. `loadMore` reads the next
 * page, down to the last matching signal. `total` and `facets` count every
 * matching signal, not the pages read so far.
 *
 * While a changed question is being answered the list of the question before
 * stays (`stale` is true), so the page does not blank on every keystroke:
 * for the same member only. Pages read for another member are never given:
 * after a switch of account, and until the new member can be asked for, there
 * is no list, no count and no facets, whatever is still in the cache.
 */
export function useHomeSignals(
  { sort, spaces = [], time = 'all', type = '', query = '' }: HomeSignalsQuery,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { memberId, ready, jwtRef } = useHomeToken();
  const chosen = useMemo(
    () => [...new Set(spaces)].sort(),
    // The slugs, not the array: a new array of the same spaces is the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces.join('\n')],
  );
  const asked = useMemo(
    () =>
      searchParams({
        sort,
        spaces: chosen,
        time,
        type: type.trim(),
        query: query.trim(),
      }).toString(),
    [sort, chosen, time, type, query],
  );
  const active = ready && enabled;
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<
    FetchedPage,
    Error
  >(
    (_index: number, previous: FetchedPage | null): PageKey | null => {
      if (!active) return null;
      if (previous && !previous.nextCursor) return null;
      return [HOME_SIGNALS_URL, memberId, asked, previous?.nextCursor ?? ''];
    },
    async ([url, member, question, cursor]: PageKey) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const params = new URLSearchParams(question);
      if (cursor) params.set('cursor', cursor);
      const page = await fetchWithToken<MemberHomeSignalsPage>(
        `${url}?${params.toString()}`,
        token,
      );
      return { ...page, asked: question, memberId: member };
    },
    {
      refreshInterval: POLL.BACKGROUND,
      revalidateOnFocus: false,
      keepPreviousData: true,
    },
  );
  // `keepPreviousData` keeps the pages of the key before, and the key before
  // can be another member's: only pages read for this member count.
  const pages = useMemo(
    () =>
      ready && data && data.every((page) => page.memberId === memberId)
        ? data
        : NO_PAGES,
    [ready, data, memberId],
  );
  const first = pages[0];
  const last = pages.at(-1);
  const signals = useMemo(() => {
    // A signal that moved between two reads is listed once, where it was first.
    const seen = new Set<number>();
    const list: MemberHomeSignal[] = [];
    for (const page of pages) {
      for (const signal of page.items) {
        if (seen.has(signal.id)) continue;
        seen.add(signal.id);
        list.push(signal);
      }
    }
    return list;
  }, [pages]);
  const hasMore = Boolean(last?.nextCursor);
  // A page was asked for and has not arrived (or failed to).
  const pending = pages.length > 0 && size > pages.length;
  const isLoadingMore = pending && isValidating;
  const loadMore = useCallback(() => {
    if (!hasMore || isLoadingMore) return;
    // The page asked for before did not arrive: ask again, not for one more.
    if (pending) void mutate();
    else void setSize((current) => current + 1);
  }, [hasMore, isLoadingMore, pending, mutate, setSize]);
  const refresh = useCallback(async () => {
    await mutate();
  }, [mutate]);
  // Every matching signal as the first page counted them; once the last page
  // is in, the signals that were read, so the list never offers a page that
  // is not there (a signal closed between two reads).
  const total = hasMore
    ? Math.max(first?.total ?? 0, signals.length)
    : signals.length;
  return {
    signals,
    total,
    facets: first?.facets ?? NO_FACETS,
    hasMore,
    loadMore,
    isLoadingMore,
    /** Nothing to show yet: the first page of the first question. */
    isLoading: enabled && !first && !error,
    /** The list on screen answers the question before this one. */
    stale: Boolean(first) && first?.asked !== asked,
    /** Set only while there is no list to show. */
    error: first ? null : error ?? null,
    refresh,
  };
}
