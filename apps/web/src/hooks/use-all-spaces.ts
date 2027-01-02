'use client';

import useSWR from 'swr';
// TODO: #594 declare UI interface separately
import type { Space } from '@hypha-platform/core/client';

type UseAllSpacesReturn = {
  spaces: Space[];
  isLoading: boolean;
  error?: Error;
};

export const useAllSpaces = (): UseAllSpacesReturn => {
  const endpoint = '/api/v1/spaces?parentOnly=false';

  // `GET /api/v1/spaces` is public and does not read the caller's token. The
  // key used to carry the token, so the whole list (every space on the
  // platform) was requested once without it and once more when it arrived.
  // Same key as `useDbSpaces({ parentOnly: false })`: one request for both.
  const {
    data: spaces,
    isLoading,
    error,
  } = useSWR<Space[], Error>([endpoint], ([endpoint]) =>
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
