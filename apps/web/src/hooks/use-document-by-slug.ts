'use client';

import { Document, fetchJson, POLL } from '@hypha-platform/core/client';
import React from 'react';
import useSWR, { mutate } from 'swr';

type UseDocumentBySlugReturn = {
  document?: Document;
  isLoading: boolean;
  mutate: () => void;
};

export const documentBySlugEndpoint = (documentSlug: string) =>
  `/api/v1/documents/${encodeURIComponent(documentSlug)}/`;

export const useDocumentBySlug = (
  documentSlug: string,
): UseDocumentBySlugReturn => {
  const endpoint = React.useMemo(
    () => documentBySlugEndpoint(documentSlug),
    [documentSlug],
  );
  const { data: document, isLoading: isRequesting } = useSWR(
    [endpoint],
    ([endpoint]) => fetchJson<Document>(endpoint, undefined, 'document'),
    {
      revalidateOnFocus: true,
      refreshInterval: POLL.ACTIVE,
      refreshWhenHidden: false,
    },
  );
  // A document the page came with (an SWR fallback) is already on screen while
  // the request that refreshes it runs: that is not loading.
  const isLoading = isRequesting && document === undefined;
  const manualMutate = React.useCallback(() => {
    mutate([endpoint]);
  }, [endpoint]);

  return { document, isLoading, mutate: manualMutate };
};
