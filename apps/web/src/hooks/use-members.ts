'use client';

import React from 'react';
import useSWR, { mutate as mutateCache, type Key } from 'swr';
import queryString from 'query-string';

import { type UseMembers, type UseMembersReturn } from '@hypha-platform/epics';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  FilterParams,
  PaginationMetadata,
  Person,
  Space,
} from '@hypha-platform/core/client';
import { forgetSharedGets, sharedGet } from '@hypha-platform/core/shared-get';
import { ROSTER_PAGE_REUSE_MS } from '@hypha-platform/core/swr-keys';

type MembersCollection<T> = {
  data?: T[];
  pagination?: PaginationMetadata;
};

type MembersResponse = {
  persons?: MembersCollection<Person>;
  spaces?: MembersCollection<Space>;
};

export const useMembers: UseMembers = ({
  page = 1,
  pageSize = 0,
  spaceSlug,
  searchTerm,
  refreshInterval,
  paginationDisabled = false,
  energySharingOnly = false,
}: {
  page?: number;
  pageSize?: number;
  filter?: FilterParams<Person>;
  spaceSlug?: string;
  searchTerm?: string;
  refreshInterval?: number;
  paginationDisabled?: boolean;
  energySharingOnly?: boolean;
}): UseMembersReturn => {
  const { getAccessToken } = useAuthentication();

  const queryParams = React.useMemo(() => {
    const energyFilter = energySharingOnly ? { energySharingOnly: 'true' } : {};
    const effectiveFilter = paginationDisabled
      ? { ...energyFilter, ...(searchTerm ? { searchTerm } : {}) }
      : {
          page,
          pageSize,
          ...energyFilter,
          ...(searchTerm ? { searchTerm } : {}),
        };
    return `?${queryString.stringify(effectiveFilter)}`;
  }, [page, pageSize, searchTerm, paginationDisabled, energySharingOnly]);

  const endpoint = React.useMemo(
    () => `/api/v1/spaces/${spaceSlug}/members${queryParams}`,
    [spaceSlug, queryParams],
  );

  const interval = refreshInterval ?? 0;
  // Keep the roster that is already on screen while a refetch or a new page
  // key is in flight. A skeleton is only for a list that has never arrived.

  const {
    data: response,
    isLoading,
    error,
    mutate,
  } = useSWR(
    spaceSlug ? [endpoint] : null,
    async ([endpoint]) => {
      const token = await getAccessToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      // The same roster page asked for at the same moment with the same
      // token (another roster on the page, the discussion thread's mention
      // list) is one request. A different token, or none, asks for itself.
      // The answer is kept a short while for the discussion thread, which
      // only needs a recent roster; this hook always asks.
      const fetchJson = async (url: string): Promise<MembersResponse> => {
        const outcome = await sharedGet(url, headers, {
          keepMs: ROSTER_PAGE_REUSE_MS,
        });
        if (outcome.kind === 'threw') throw outcome.error;
        if (outcome.kind === 'http-error') {
          throw new Error(
            `Failed to fetch members (${outcome.status})${
              outcome.errorText ? `: ${outcome.errorText}` : ''
            }`,
          );
        }
        return outcome.data as MembersResponse;
      };

      if (!paginationDisabled) {
        return fetchJson(endpoint);
      }

      const pageSize = 100;
      let page = 1;
      const allPersons: Person[] = [];
      const allSpaces: Space[] = [];
      let personsPagination: PaginationMetadata | undefined;
      let spacesPagination: PaginationMetadata | undefined;
      const MAX_PAGES = 200;

      while (true) {
        if (page > MAX_PAGES) {
          throw new Error('Members pagination exceeded safety limit');
        }
        const pagedEndpoint = `/api/v1/spaces/${spaceSlug}/members?${queryString.stringify(
          {
            page,
            pageSize,
            ...(energySharingOnly ? { energySharingOnly: 'true' } : {}),
            ...(searchTerm ? { searchTerm } : {}),
          },
        )}`;
        const pageResponse = await fetchJson(pagedEndpoint);

        const personsData = pageResponse?.persons?.data ?? [];
        const spacesData = pageResponse?.spaces?.data ?? [];
        allPersons.push(...personsData);
        allSpaces.push(...spacesData);
        personsPagination = pageResponse?.persons?.pagination;
        spacesPagination = pageResponse?.spaces?.pagination;

        const personsHasNext = Boolean(
          pageResponse?.persons?.pagination?.hasNextPage,
        );
        const spacesHasNext = Boolean(
          pageResponse?.spaces?.pagination?.hasNextPage,
        );

        if (!personsHasNext && !spacesHasNext) {
          break;
        }

        page += 1;
      }

      return {
        persons: {
          data: allPersons,
          pagination: personsPagination,
        },
        spaces: {
          data: allSpaces,
          pagination: spacesPagination,
        },
      };
    },
    {
      refreshInterval: interval,
      // A polling roster is refreshed by the poll; a focus refetch would double it.
      ...(interval ? { revalidateOnFocus: false } : {}),
      keepPreviousData: true,
    },
  );

  const updateMembers = React.useCallback(async () => {
    if (!spaceSlug) {
      await mutate();
      return;
    }

    // The roster changed: the reads below are requests of their own, never
    // the answer of one sent before the change.
    forgetSharedGets((url) =>
      url.startsWith(`/api/v1/spaces/${spaceSlug}/members`),
    );
    await mutateCache(
      (key: Key) => {
        if (!Array.isArray(key)) return false;
        const [url] = key;
        return (
          typeof url === 'string' &&
          url.startsWith(`/api/v1/spaces/${spaceSlug}/members`)
        );
      },
      undefined,
      { revalidate: true },
    );
  }, [mutate, spaceSlug]);

  return {
    persons: {
      data: response == null ? undefined : response.persons?.data ?? [],
      pagination: response?.persons?.pagination,
    },
    spaces: {
      data: response == null ? undefined : response.spaces?.data ?? [],
      pagination: response?.spaces?.pagination,
    },
    isLoading,
    error,
    updateMembers,
  };
};
