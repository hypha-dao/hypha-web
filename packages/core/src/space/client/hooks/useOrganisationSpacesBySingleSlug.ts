'use client';

import React from 'react';
import { useJwt } from '../../../people/client/hooks/useJwt';
import type { Space } from '../../types';
import useSWR from 'swr';
import { spaceOrganisationKey } from '../../../common/swr-keys';

type UseOrganisationSpacesBySingleSlugReturn = {
  spaces?: Space[];
  isLoading: boolean;
};

/** Stable fallback. `data ?? []` was a new array each render and retriggered the diagram. */
const EMPTY_SPACES: Space[] = [];

export const useOrganisationSpacesBySingleSlug = (
  spaceSlug: string,
): UseOrganisationSpacesBySingleSlugReturn => {
  const endpoint = React.useMemo(
    () => spaceOrganisationKey(spaceSlug),
    [spaceSlug],
  );

  const { jwt } = useJwt();

  const { data: spaces, isLoading } = useSWR(
    // Still only read once the session has a token, as before. The tree is
    // public (the route reads no `Authorization` header), so the key does not
    // carry the token and the request does not send it: one entry, shared
    // with the other readers of this URL (`spaceOrganisationKey`), and not
    // requested again when the token is renewed.
    spaceSlug && jwt ? endpoint : null,
    async (url: string) => {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(
          `GET ${url} failed: ${res.status} ${res.statusText} ${text}`,
        );
      }
      return res.json();
    },
  );
  return {
    spaces: spaces ?? EMPTY_SPACES,
    isLoading,
  };
};
