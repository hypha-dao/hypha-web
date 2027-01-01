'use client';

import { useCallback, useMemo } from 'react';
import useSWR from 'swr';
import type { MyDraftItem } from '@hypha-platform/core/client';
import { POLL } from '@hypha-platform/core/poll';

import { fetchWithToken, useHomeToken } from './use-home-feed';

export const HOME_DRAFTS_URL = '/api/v1/people/me/drafts';

/** The most the endpoint gives (`MY_DRAFTS_MAX`). */
const HOME_DRAFTS_LIMIT = 100;

/** A list, and the question it answers. */
type FetchedDrafts = { drafts: MyDraftItem[]; asked: string };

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
 * stays (`stale` is true).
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
    async ([url, , question]: DraftsKey) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const body = await fetchWithToken<{ drafts?: MyDraftItem[] }>(
        `${url}?${question}`,
        token,
      );
      return { drafts: body.drafts ?? [], asked: question };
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
  const stale = data !== undefined && data.asked !== asked;
  return {
    drafts: data?.drafts,
    /** Nothing to show yet: the first read. */
    isLoading: data === undefined && !error,
    /** The list on hand answers the question before this one. */
    stale,
    /**
     * Set while there is no list that answers this question: none at all, or
     * only the one of the question before. A failed refresh of the list on
     * screen is not an error to show.
     */
    error: data === undefined || stale ? error ?? null : null,
    refresh,
  };
}
