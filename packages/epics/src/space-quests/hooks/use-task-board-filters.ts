'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  parseSpaceTaskBoardFilters,
  spaceTaskBoardFilterSearch,
  type SpaceTaskBoardFilters,
} from '../utils/task-board-filters';

/**
 * Task Board filters, mirrored in the URL so that a link keeps them and Back
 * from a task returns to them. The state is the source of truth while typing:
 * `useSearchParams` lags behind the address bar and would drop characters.
 */
export function useTaskBoardFilters() {
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState(() =>
    parseSpaceTaskBoardFilters(searchParams.toString()),
  );
  const writtenSearch = useRef<string | null>(null);

  useEffect(() => {
    const { search } = window.location;
    if (search === writtenSearch.current) return;
    writtenSearch.current = search;
    setFilters(parseSpaceTaskBoardFilters(search));
  }, [searchParams]);

  const changeFilters = (patch: Partial<SpaceTaskBoardFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    const { pathname, search } = window.location;
    window.history.replaceState(
      null,
      '',
      `${pathname}${spaceTaskBoardFilterSearch(search, next)}`,
    );
    writtenSearch.current = window.location.search;
  };

  return { filters, changeFilters };
}
