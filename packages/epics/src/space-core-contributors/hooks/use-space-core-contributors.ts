'use client';

import {
  coreContributorRefreshIntervalMs,
  type CoreContributorRecord,
  type CoreContributorUpdateRecord,
  type SpaceCoreContributorsOverview,
} from '@hypha-platform/core/client';
import {
  useAccessTokenReady,
  useAuthentication,
} from '@hypha-platform/authentication';
import useSWR from 'swr';

export const SPACE_CORE_CONTRIBUTORS_SWR_KEY =
  'space-core-contributors' as const;

async function authHeaders(
  getAccessToken?: () => Promise<string | null | undefined>,
): Promise<HeadersInit> {
  try {
    const token = await getAccessToken?.();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function useSpaceCoreContributors(spaceSlug: string | undefined) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const { accessTokenReady } = useAccessTokenReady();
  const fetchReady = !authLoading && accessTokenReady;
  const viewerKey = fetchReady ? user?.id ?? 'anonymous' : null;

  const {
    data,
    error,
    isLoading,
    mutate: refresh,
  } = useSWR(
    spaceSlug && viewerKey
      ? [SPACE_CORE_CONTRIBUTORS_SWR_KEY, spaceSlug, 'overview', viewerKey]
      : null,
    async ([, slug]) => {
      const headers = await authHeaders(getAccessToken);
      const response = await fetch(
        `/api/v1/spaces/${encodeURIComponent(slug)}/core-contributors`,
        { headers },
      );
      if (!response.ok) {
        throw new Error('Failed to load core contributors');
      }
      return (await response.json()) as SpaceCoreContributorsOverview;
    },
    {
      revalidateOnFocus: true,
      refreshInterval: (latest) =>
        coreContributorRefreshIntervalMs(
          latest?.contributors ?? [],
          Date.now(),
        ),
    },
  );

  return {
    overview: data,
    error,
    isLoading: !fetchReady || isLoading,
    refresh,
  };
}

export function useSpaceCoreContributorDetail({
  spaceSlug,
  personSlug,
}: {
  spaceSlug: string | undefined;
  personSlug: string | undefined;
}) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const { accessTokenReady } = useAccessTokenReady();
  const fetchReady = !authLoading && accessTokenReady;
  const viewerKey = fetchReady ? user?.id ?? 'anonymous' : null;

  const {
    data,
    error,
    isLoading,
    mutate: refresh,
  } = useSWR(
    spaceSlug && personSlug && viewerKey
      ? [
          SPACE_CORE_CONTRIBUTORS_SWR_KEY,
          spaceSlug,
          'person',
          personSlug,
          viewerKey,
        ]
      : null,
    async ([, slug, , person]) => {
      const headers = await authHeaders(getAccessToken);
      const response = await fetch(
        `/api/v1/spaces/${encodeURIComponent(
          slug,
        )}/core-contributors/${encodeURIComponent(person)}`,
        { headers },
      );
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error('Failed to load core contributor');
      }
      return (await response.json()) as {
        spaceSlug: string;
        person: CoreContributorRecord['person'];
        roles: CoreContributorRecord[];
        updates: CoreContributorUpdateRecord[];
      };
    },
    {
      revalidateOnFocus: true,
      refreshInterval: (latest) =>
        coreContributorRefreshIntervalMs(latest?.roles ?? [], Date.now()),
    },
  );

  return {
    detail: data,
    error,
    isLoading: !fetchReady || isLoading,
    refresh,
  };
}

export function useSpaceCoreContributorByDocumentId({
  spaceSlug,
  documentId,
}: {
  spaceSlug: string | undefined;
  documentId: number | undefined;
}) {
  const { overview, isLoading, error, refresh } =
    useSpaceCoreContributors(spaceSlug);
  const role =
    documentId == null
      ? null
      : overview?.contributors.find((row) => row.documentId === documentId) ??
        null;
  return { role, isLoading, error, refresh };
}
