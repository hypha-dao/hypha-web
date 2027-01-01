'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import type { MyDraftItem } from '@hypha-platform/core/client';
import { POLL } from '@hypha-platform/core/poll';

import { fetchWithToken, useHomeToken } from './use-home-feed';

export const HOME_DRAFTS_URL = '/api/v1/people/me/drafts';

/** The most the endpoint gives (`MY_DRAFTS_MAX`). */
const HOME_DRAFTS_LIMIT = 100;

type DraftsKey = readonly [url: string, memberId: string | null, lang: string];

/**
 * The signed-in person's own drafts, quest drafts and proposal drafts in one
 * list, most recently edited first. The server reads them for the person the
 * token belongs to and for nobody else. `lang` is the language of the address
 * each draft opens at.
 *
 * Read again when the tab is looked at again: a draft opens in another tab,
 * and one that was published or deleted there is gone on the way back.
 */
export function useHomeDrafts(lang: string) {
  const { memberId, ready, jwtRef } = useHomeToken();
  const { data, error, mutate } = useSWR<MyDraftItem[], Error>(
    ready ? ([HOME_DRAFTS_URL, memberId, lang] as const) : null,
    async ([url, , locale]: DraftsKey) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      const params = new URLSearchParams({
        lang: locale,
        limit: String(HOME_DRAFTS_LIMIT),
      });
      const body = await fetchWithToken<{ drafts?: MyDraftItem[] }>(
        `${url}?${params.toString()}`,
        token,
      );
      return body.drafts ?? [];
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
  return {
    drafts: data,
    /** Nothing to show yet: the first read. */
    isLoading: data === undefined && !error,
    /** Set only while there is no list to show. */
    error: data === undefined ? error ?? null : null,
    refresh,
  };
}
