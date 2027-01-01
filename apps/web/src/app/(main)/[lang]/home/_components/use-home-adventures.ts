'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import type { MemberHomeAdventureDirectory } from '@hypha-platform/core/member-home-feed';
import { POLL } from '@hypha-platform/core/poll';

import { fetchWithToken, useHomeToken } from './use-home-feed';

export const HOME_ADVENTURES_URL = '/api/v1/people/me/home/adventures';

type AdventuresKey = readonly [url: string, memberId: string | null];

/**
 * My adventures in full: every quest, milestone and task of the signed-in
 * member, where the Home feed gives the first of each only. The server reads
 * them for the person the token belongs to and for nobody else.
 *
 * Asked for only while `enabled`: the SEE ALL page needs it when the feed cut
 * a list short, which for most members it never does.
 *
 * Keyed by member, with nothing kept from the key before: another account
 * signing in here is never given these lists.
 */
export function useHomeAdventureDirectory({ enabled }: { enabled: boolean }) {
  const { memberId, ready, jwtRef } = useHomeToken();
  const { data, error, mutate } = useSWR<MemberHomeAdventureDirectory, Error>(
    enabled && ready ? ([HOME_ADVENTURES_URL, memberId] as const) : null,
    async ([url]: AdventuresKey) => {
      const token = jwtRef.current;
      if (!token) throw new Error('Access token not ready');
      return fetchWithToken<MemberHomeAdventureDirectory>(url, token);
    },
    { revalidateOnFocus: false, refreshInterval: POLL.BACKGROUND },
  );
  const retry = useCallback(() => {
    void mutate();
  }, [mutate]);
  return {
    directory: data,
    // A refresh that fails leaves the lists read before it on the page.
    error: data ? undefined : error,
    retry,
  };
}
