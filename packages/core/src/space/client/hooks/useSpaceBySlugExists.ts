'use client';

import React from 'react';
import useSWR from 'swr';
import { useDebounce } from 'use-debounce';
import {
  fetchSpaceSlugExists,
  spaceSlugExistsEndpoint,
} from './space-slug-exists';

type UseSpaceBySlugExistsReturn = {
  exists?: boolean;
  spaceId?: number;
  isLoading: boolean;
  error?: Error;
};

export const useSpaceBySlugExists = (
  spaceSlug: string,
): UseSpaceBySlugExistsReturn => {
  const [debouncedSpaceSlug] = useDebounce(spaceSlug, 500);
  const endpoint = React.useMemo(
    () => spaceSlugExistsEndpoint(debouncedSpaceSlug),
    [debouncedSpaceSlug],
  );

  const { data, isLoading, error } = useSWR(
    debouncedSpaceSlug ? endpoint : null,
    (endpoint: string) => fetchSpaceSlugExists(endpoint),
  );
  const exists = data?.exists;
  const spaceId = data?.spaceId;
  return { exists, spaceId, isLoading, error };
};
