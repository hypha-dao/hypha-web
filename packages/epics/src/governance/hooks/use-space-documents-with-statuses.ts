'use client';

import React from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useTranslations } from 'next-intl';

import {
  useSpaceProposalsWeb3Rpc,
  useWithdrawnProposalsWeb3Rpc,
  POLL,
} from '@hypha-platform/core/client';
import { Document } from '@hypha-platform/core/client';
import { DirectionType, Order, OrderField } from '@hypha-platform/core/client';
import queryString from 'query-string';
import { useAccessTokenReady } from '@hypha-platform/authentication';

import {
  DOCUMENT_LABEL_BADGE_KEYS,
  normalizeProposalDocumentLabel,
} from '@hypha-platform/core/client';

/**
 * Shared default ordering for the space documents list. Exported so every
 * consumer (proposal aside page, `ProposalDetail`, agreements tab) uses the
 * exact same SWR key and the `/documents/all` request is deduped instead of
 * fetched once per component instance.
 */
export const PROPOSAL_DOCUMENTS_DEFAULT_ORDER: Order<Document> = [
  { name: 'createdAt', dir: DirectionType.DESC },
];

const getDocumentBadges = (document: Document, t: (key: string) => string) => {
  const badges = [];
  const canonicalLabel = normalizeProposalDocumentLabel(document.label);
  const labelMessageKey =
    canonicalLabel !== ''
      ? DOCUMENT_LABEL_BADGE_KEYS[canonicalLabel]
      : undefined;
  if (labelMessageKey) {
    badges.push({
      label: t(labelMessageKey),
      className: 'capitalize',
      variant: 'outline',
      colorVariant: 'accent',
    });
  }
  switch (document.status) {
    case 'onVoting':
      badges.push({
        label: t('documentBadges.statusOnVoting'),
        className: 'capitalize',
        variant: 'outline',
        colorVariant: 'warn',
      });
      break;
    case 'accepted':
      badges.push({
        label: t('documentBadges.statusAccepted'),
        className: 'capitalize',
        variant: 'outline',
        colorVariant: 'success',
      });
      break;
    case 'rejected':
      badges.push({
        label: t('documentBadges.statusRejected'),
        className: 'capitalize',
        variant: 'outline',
        colorVariant: 'error',
      });
      break;
  }
  return badges;
};

const getDirection = (dir: DirectionType) => {
  return `${dir === DirectionType.DESC ? '-' : '+'}`;
};

const getOrder = (field: OrderField<Document>) => {
  return `${getDirection(field.dir)}${field.name}`;
};

/** Address of the full documents list of a space, in the given order. */
function spaceDocumentsEndpoint(spaceSlug: string, order?: Order<Document>) {
  const effectiveFilter = {
    order: order ? order.map((field) => getOrder(field)).join(',') : undefined,
  };
  return `/api/v1/spaces/${spaceSlug}/documents/all?${queryString.stringify(
    effectiveFilter,
  )}`;
}

/** SWR key of the documents list, for the session as it is now. */
const spaceDocumentsKey = (endpoint: string, isAuthenticated: boolean) =>
  [endpoint, isAuthenticated ? 'auth' : 'anon'] as const;

/**
 * Refreshes the documents list of a space wherever it is on screen, without
 * being a reader of it.
 *
 * A screen that only needs to say "the list changed" (after a vote, a
 * withdrawal, an expiry check) used to mount `useSpaceDocumentsWithStatuses`
 * for its `update`, and with it the whole list and two chain reads. This is
 * that same `update`: it revalidates the same SWR entry, and resolves when
 * the readers of the list have the new data. With no reader on screen there
 * is nothing to refresh; the next reader fetches the list itself.
 */
export const useSpaceDocumentsRefresh = ({
  spaceSlug,
  order,
}: {
  spaceSlug: string | undefined;
  order?: Order<Document>;
}) => {
  const { isAuthenticated, isAuthLoading, accessTokenReady } =
    useAccessTokenReady();
  const { mutate } = useSWRConfig();
  const endpoint = React.useMemo(
    () => spaceDocumentsEndpoint(spaceSlug as string, order),
    [spaceSlug, order],
  );
  // The list is only ever read under these conditions: see the hook below.
  const canRefresh =
    Boolean(spaceSlug?.trim()) && !isAuthLoading && accessTokenReady;

  const update = React.useCallback(async () => {
    if (!canRefresh) return undefined;
    return mutate(spaceDocumentsKey(endpoint, isAuthenticated));
  }, [canRefresh, endpoint, isAuthenticated, mutate]);

  return { update };
};

const emptyDocuments = {
  accepted: [] as Document[],
  rejected: [] as Document[],
  onVoting: [] as Document[],
};

export const useSpaceDocumentsWithStatuses = ({
  spaceSlug,
  spaceId,
  order,
  enabled = true,
}: {
  spaceSlug: string;
  spaceId: number | undefined | null;
  order?: Order<Document>;
  /** Skip the chain read and the full agreement dump until this screen needs them. */
  enabled?: boolean;
}) => {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { getAccessToken, isAuthenticated, isAuthLoading, accessTokenReady } =
    useAccessTokenReady();
  const activeSpaceId = enabled ? spaceId : null;
  const {
    spaceProposalsIds,
    isLoading: isProposalsLoading,
    error: proposalsError,
  } = useSpaceProposalsWeb3Rpc({ spaceId: activeSpaceId });
  const {
    withdrawnProposalsIds,
    isLoading: isWithdrawnLoading,
    error: withdrawnError,
  } = useWithdrawnProposalsWeb3Rpc({
    spaceId: activeSpaceId,
  });

  const endpoint = React.useMemo(
    () => spaceDocumentsEndpoint(spaceSlug, order),
    [spaceSlug, order],
  );

  // Network/Org/Space activity levels require a Bearer token. Wait for Privy
  // + an actual access token, and key SWR by auth state so we refetch when
  // the session becomes usable.
  const shouldFetchDocuments =
    enabled && Boolean(spaceSlug?.trim()) && !isAuthLoading && accessTokenReady;

  const {
    data: documentsFromDb,
    isLoading: isDocumentsLoading,
    mutate,
    error: documentsError,
  } = useSWR(
    shouldFetchDocuments ? spaceDocumentsKey(endpoint, isAuthenticated) : null,
    async ([endpoint]) => {
      const token = await getAccessToken();
      const headers: HeadersInit = {};

      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(endpoint, { headers });
      if (!res.ok) {
        throw new Error(
          `Failed to fetch documents: ${res.status} ${res.statusText}`,
        );
      }
      return res.json();
    },
    {
      revalidateOnFocus: true,
      // The `/documents/all` endpoint returns the full (unpaginated) document
      // set, so polling it every 10s is expensive. New documents are rare and
      // user-driven changes (create/vote/withdraw) call `update()` for instant
      // reflection, so a slower background poll is enough.
      refreshInterval: POLL.BACKGROUND,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
    },
  );

  const hasValidSpaceId =
    enabled && activeSpaceId != null && Number.isFinite(Number(activeSpaceId));
  const proposalsReady = !hasValidSpaceId || spaceProposalsIds != null;
  const documentsReady = Array.isArray(documentsFromDb);

  const response = React.useMemo(() => {
    if (!documentsReady || !spaceProposalsIds) {
      return emptyDocuments;
    }

    const withdrawnIdsSet = new Set(
      Array.from(withdrawnProposalsIds ?? []).map((id) => id.toString()),
    );
    const isNotWithdrawn = (doc: { web3ProposalId: number | null }) =>
      doc.web3ProposalId == null ||
      !withdrawnIdsSet.has(String(doc.web3ProposalId));

    const acceptedIdsSet = new Set(
      Array.from(spaceProposalsIds.accepted ?? []).map((id) => id.toString()),
    );
    const rejectedIdsSet = new Set(
      Array.from(spaceProposalsIds.rejected ?? []).map((id) => id.toString()),
    );

    const acceptedDocuments = (documentsFromDb as Document[])
      .filter(
        (doc: { web3ProposalId: number | null }) =>
          doc.web3ProposalId != null &&
          isNotWithdrawn(doc) &&
          acceptedIdsSet.has(String(doc.web3ProposalId)),
      )
      .map((doc) => {
        const documentWithStatus = { ...doc, status: 'accepted' } as Document;
        return {
          ...documentWithStatus,
          badges: getDocumentBadges(documentWithStatus, tAgreementFlow),
        };
      });

    const rejectedDocuments = (documentsFromDb as Document[])
      .filter(
        (doc: { web3ProposalId: number | null }) =>
          doc.web3ProposalId != null &&
          isNotWithdrawn(doc) &&
          rejectedIdsSet.has(String(doc.web3ProposalId)),
      )
      .map((doc) => {
        const documentWithStatus = { ...doc, status: 'rejected' } as Document;
        return {
          ...documentWithStatus,
          badges: getDocumentBadges(documentWithStatus, tAgreementFlow),
        };
      });

    const onVotingDocuments = (documentsFromDb as Document[])
      .filter(
        (doc: { web3ProposalId: number | null }) =>
          doc.web3ProposalId != null &&
          isNotWithdrawn(doc) &&
          !acceptedIdsSet.has(String(doc.web3ProposalId)) &&
          !rejectedIdsSet.has(String(doc.web3ProposalId)),
      )
      .map((doc) => {
        const documentWithStatus = { ...doc, status: 'onVoting' } as Document;
        return {
          ...documentWithStatus,
          badges: getDocumentBadges(documentWithStatus, tAgreementFlow),
        };
      });

    return {
      accepted: acceptedDocuments,
      rejected: rejectedDocuments,
      onVoting: onVotingDocuments,
    };
  }, [
    documentsFromDb,
    documentsReady,
    spaceProposalsIds,
    withdrawnProposalsIds,
    tAgreementFlow,
  ]);

  const isLoading =
    enabled &&
    (isAuthLoading ||
      !accessTokenReady ||
      (shouldFetchDocuments && isDocumentsLoading) ||
      (hasValidSpaceId && isProposalsLoading) ||
      isWithdrawnLoading ||
      // Still assembling the intersection — keep the UI in a loading state so we
      // never flash "List is empty" while chain proposal IDs are catching up.
      (shouldFetchDocuments &&
        !documentsError &&
        !proposalsError &&
        !withdrawnError &&
        (!documentsReady || !proposalsReady)));

  return {
    documents: response,
    isLoading,
    update: mutate,
    error: documentsError ?? proposalsError ?? withdrawnError,
  };
};
