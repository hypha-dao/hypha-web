'use client';

import type { Space } from '../../types';
import React from 'react';
import useSWR from 'swr';
import { fetchJson } from '../../../common/fetch-json';
import { spaceBySlugKey } from '../../../common/swr-keys';

type UseSpaceBySlugReturn = {
  space?: Space;
  isLoading: boolean;
};

export const useSpaceBySlug = (spaceSlug: string): UseSpaceBySlugReturn => {
  const endpoint = React.useMemo(() => spaceBySlugKey(spaceSlug), [spaceSlug]);
  const { data: space, isLoading } = useSWR(
    spaceSlug ? endpoint : null,
    (endpoint) => fetchJson<Space>(endpoint, undefined, 'space'),
  );
  return { space, isLoading };
};
