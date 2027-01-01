'use client';

import { Document, fetchJson, POLL } from '@hypha-platform/core/client';
import React from 'react';
import useSWR, { mutate } from 'swr';

type UseDocumentBySlugReturn = {
  document?: Document;
  isLoading: boolean;
  mutate: () => void;
};

export const useDocumentBySlug = (
  documentSlug: string,
): UseDocumentBySlugReturn => {
  // No trailing slash: Next answers `/documents/<slug>/` with a 308 to the bare
  // path first, which put a second round trip in front of every proposal open.
  const endpoint = React.useMemo(
    () => `/api/v1/documents/${encodeURIComponent(documentSlug)}`,
    [documentSlug],
  );
  const { data: document, isLoading } = useSWR(
    [endpoint],
    ([endpoint]) => fetchJson<Document>(endpoint, undefined, 'document'),
    {
      revalidateOnFocus: true,
      refreshInterval: POLL.ACTIVE,
      refreshWhenHidden: false,
    },
  );
  const manualMutate = React.useCallback(() => {
    mutate([endpoint]);
  }, [endpoint]);

  return { document, isLoading, mutate: manualMutate };
};
