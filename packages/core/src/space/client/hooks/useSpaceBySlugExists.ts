'use client';

import React from 'react';
import useSWR from 'swr';
import { useDebounce } from 'use-debounce';
import {
  asPerson,
  fetchSpaceSlugExists,
  spaceSlugExistsEndpoint,
} from './space-slug-exists';
import { useJwt } from '../../../people/client/hooks/useJwt';
import { isSlugHeldHere } from './space-slug-hold';

type UseSpaceBySlugExistsReturn = {
  exists?: boolean;
  spaceId?: number;
  isLoading: boolean;
  error?: Error;
};

export const useSpaceBySlugExists = (
  spaceSlug: string,
  /**
   * For a new Space only: the person's own left-over hold reads as free. A rename has no such
   * allowance, as saving it does not give the hold up.
   */
  { creating = false }: { creating?: boolean } = {},
): UseSpaceBySlugExistsReturn => {
  const { jwt } = useJwt();
  const token = creating ? jwt : undefined;
  const [debouncedSpaceSlug] = useDebounce(spaceSlug, 500);
  const endpoint = React.useMemo(
    () => spaceSlugExistsEndpoint(debouncedSpaceSlug),
    [debouncedSpaceSlug],
  );

  const { data, isLoading, error, mutate } = useSWR(
    debouncedSpaceSlug ? endpoint : null,
    (endpoint: string) => fetchSpaceSlugExists(endpoint, asPerson(token)),
  );
  // The first answer may have been asked before the token was there.
  const signedIn = Boolean(token);
  React.useEffect(() => {
    if (signedIn) void mutate();
  }, [signedIn, mutate]);
  const exists = isSlugHeldHere(debouncedSpaceSlug) ? false : data?.exists;
  const spaceId = data?.spaceId;
  return { exists, spaceId, isLoading, error };
};
