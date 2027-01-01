'use client';

import { useCallback, useMemo } from 'react';
import useSWR from 'swr';
import type { MyDraftItem } from '@hypha-platform/core/client';
import { POLL } from '@hypha-platform/core/poll';

import { fetchWithToken, useHomeToken } from './use-home-feed';

export const HOME_DRAFTS_URL = '/api/v1/people/me/drafts';

/** The most the endpoint gives (`MY_DRAFTS_MAX`). */
const HOME_DRAFTS_LIMIT = 100;

/** A list, the question it answers, and the member whose drafts they are. */
type FetchedDrafts = {
  drafts: MyDraftItem[];
  asked: string;
  memberId: string | null;
};

type DraftsKey = readonly [url: string, memberId: string | null, asked: string];

/**
 * The signed-in person's own drafts, quest drafts and proposal drafts in one
 * list, most recently edited first. The server reads them for the person the
 * token belongs to and for nobody else. `lang` is the language of the address
 * each draft opens at.
 *
 * `spaces` are the slugs chosen in Home's space filter. The server does the
 * narrowing, so a chosen space lists its own most recent drafts, not the part
 * of the person's latest drafts that happens to be in it. None: every space.
 *
 * While a changed question is being answered the list of the question before
 * stays (`stale` is true), for the same member only. A list read for another
 * member is never given: after a switch of account, and until the new member
 * can be asked for, there is no list, whatever is still in the cache.
 *
 * Read again when the tab is looked at again: a draft opens in another tab,
 * and one that was published or deleted there is gone on the way back.
 */
export function useHomeDrafts(lang: string, spaces: readonly string[] = []) {
  const { memberId, ready, jwtRef } = useHomeToken();
  const asked = useMemo(
    () => {
      const params = new URLSearchParams({
        lang,
        limit: String(HOME_DRAFTS_LIMIT),
      });
      for (const slug of [...new Set(spaces)].sort()) {
        params.append('space', slug);
      }
      return params.toString();
    },
    // The slugs, not the array: a new array of the same spaces is the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, spaces.join('\n')],
  );
  const { data, error, mutate } = useSWR<FetchedDrafts, Error>(
    ready ? ([HOME_DRAFTS_URL, memberId, asked] as const) : null,
    async ([url, member, question]: DraftsKey) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const body = await fetchWithToken<{ drafts?: MyDraftItem[] }>(
        `${url}?${question}`,
        token,
      );
      return { drafts: body.drafts ?? [], asked: question, memberId: member };
    },
    {
      refreshInterval: POLL.BACKGROUND,
      revalidateOnFocus: true,
      keepPreviousData: true,
    },
  );
  const refresh = useCallback(async () => {
    await mutate();
  }, [mutate]);
  // `keepPreviousData` keeps the list of the key before, and the key before
  // can be another member's: only a list read for this member counts.
  const own =
    ready && data !== undefined && data.memberId === memberId
      ? data
      : undefined;
  const stale = own !== undefined && own.asked !== asked;
  return {
    drafts: own?.drafts,
    /** Nothing to show yet: the first read. */
    isLoading: own === undefined && !error,
    /** The list on hand answers the question before this one. */
    stale,
    /**
     * Set while there is no list that answers this question: none at all, or
     * only the one of the question before. A failed refresh of the list on
     * screen is not an error to show.
     */
    error: own === undefined || stale ? error ?? null : null,
    refresh,
  };
}
