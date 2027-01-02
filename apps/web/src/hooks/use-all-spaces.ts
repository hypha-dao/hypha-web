'use client';

import useSWR from 'swr';
// TODO: #594 declare UI interface separately
import type { Space } from '@hypha-platform/core/client';
import { allSpacesKey } from '@hypha-platform/core/swr-keys';

type UseAllSpacesReturn = {
  spaces: Space[];
  isLoading: boolean;
  error?: Error;
};

export const useAllSpaces = (): UseAllSpacesReturn => {
  // `GET /api/v1/spaces` is public and does not read the caller's token. The
  // key used to carry the token, so the whole list (every space on the
  // platform) was requested once without it and once more when it arrived.
  // Same key as every other reader of the list (`allSpacesKey`): one request.
  const {
    data: spaces,
    isLoading,
    error,
  } = useSWR<Space[], Error>(allSpacesKey(), ([endpoint]) =>
    fetch(endpoint, {
      headers: {
        'Content-Type': 'application/json',
      },
    }).then(async (res) => {
      if (!res.ok) {
        throw new Error('Failed to fetch spaces');
      }

      return res.json();
    }),
  );

  return { spaces: spaces ?? [], isLoading, error };
};
