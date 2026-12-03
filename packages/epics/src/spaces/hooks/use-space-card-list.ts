'use client';

import type { Space } from '@hypha-platform/core/space-types';
import React from 'react';

export const useSpaceCardList = ({
  spaces,
  pageSize = 3,
}: {
  spaces: Space[];
  pageSize?: number;
}) => {
  const [pages, setPages] = React.useState<number>(1);

  React.useEffect(() => {
    setPages(1);
  }, [spaces, pageSize]);

  const pagination = React.useMemo(() => {
    const total = spaces.length;
    const totalPages = Math.ceil(total / pageSize);
    const hasNextPage = pages < totalPages;

    return {
      page: pages,
      pageSize,
      total,
      totalPages,
      hasNextPage,
    };
  }, [spaces, pages, pageSize]);

  const loadMore = React.useCallback(() => {
    if (!pagination?.hasNextPage) return;
    setPages((prev) => prev + 1);
  }, [pagination?.hasNextPage]);

  return {
    isLoading: false,
    loadMore,
    pagination,
    pages,
    setPages,
  };
};
