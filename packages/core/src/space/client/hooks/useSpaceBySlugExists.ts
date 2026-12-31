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
  // The answer depends on who asks: asked again when the token arrives, or is another person's.
  React.useEffect(() => {
    if (token) void mutate();
  }, [token, mutate]);
  const exists =
    creating && isSlugHeldHere(debouncedSpaceSlug) ? false : data?.exists;
  const spaceId = data?.spaceId;
  return { exists, spaceId, isLoading, error };
};
