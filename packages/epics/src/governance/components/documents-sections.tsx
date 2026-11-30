'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { DocumentSection } from './document-section';
import { useSpaceDocumentsWithStatuses } from '../hooks/use-space-documents-with-statuses';
import { Document, Order, useSpaceBySlug } from '@hypha-platform/core/client';
import { useFormatter, useTranslations } from 'next-intl';
import { ActionGate } from '../../common/action-capabilities';
import {
  Tabs,
  TabsContent,
  ScrollableTabsList,
  TabsTrigger,
} from '@hypha-platform/ui';
import Link from 'next/link';
import { Button } from '@hypha-platform/ui';
import {
  UserSpaceState,
  useUserSpaceState,
} from '../../spaces/hooks/use-user-space-state.web3.rpc';
import {
  DEFAULT_DOCUMENT_FEED_LAYOUT,
  readStoredDocumentFeedLayout,
  writeStoredDocumentFeedLayout,
  type DocumentFeedLayout,
} from '../utils/document-feed-layout';

type DocumentsSectionsProps = {
  lang: string;
  spaceSlug: string;
  web3SpaceId: number;
  order?: Order<Document>;
};

export function DocumentsSections({
  lang,
  spaceSlug,
  web3SpaceId,
  order,
}: DocumentsSectionsProps) {
  const t = useTranslations('AgreementsTab');
  const format = useFormatter();
  const [activeTab, setActiveTab] = useState('on-voting');
  const [hasUserSelectedTab, setHasUserSelectedTab] = useState(false);
  const [layout, setLayout] = useState<DocumentFeedLayout>(
    DEFAULT_DOCUMENT_FEED_LAYOUT,
  );
  useLayoutEffect(() => {
    setLayout(readStoredDocumentFeedLayout());
  }, []);
  const handleLayoutChange = useCallback((next: DocumentFeedLayout) => {
    setLayout(next);
    writeStoredDocumentFeedLayout(next);
  }, []);
  const { documents, isLoading, error } = useSpaceDocumentsWithStatuses({
    spaceId: web3SpaceId,
    spaceSlug,
    order,
  });
  const { space } = useSpaceBySlug(spaceSlug);
  const spaceLeadImage = space?.leadImage ?? null;
  const { userState, isLoading: isUserStateLoading } = useUserSpaceState({
    spaceId: web3SpaceId,
    spaceSlug,
  });
  const onVotingCount = documents.onVoting.length;
  const acceptedCount = documents.accepted.length;
  const rejectedCount = documents.rejected.length;

  // Header "Agreements | N" counts accepted on-chain proposals. Prefer the
  // Accepted tab when On Voting is empty so that count isn't paired with an
  // empty default list.
  useEffect(() => {
    if (isLoading || hasUserSelectedTab) return;
    if (onVotingCount === 0 && acceptedCount > 0) {
      setActiveTab('accepted');
    }
  }, [isLoading, hasUserSelectedTab, onVotingCount, acceptedCount]);

  const basePath = `/${lang}/dho/${spaceSlug}/agreements`;
  const createProposalPath = `${basePath}/select-create-action`;
  const canCreateProposal =
    !isUserStateLoading && userState === UserSpaceState.LOGGED_IN_SPACE;
  const renderCreateProposalButton = () => (
    <ActionGate
      kind="create-proposal"
      fullAppPath={createProposalPath}
      label={t('newProposal')}
    >
      {canCreateProposal ? (
        <Button asChild>
          <Link href={createProposalPath}>{t('newProposal')}</Link>
        </Button>
      ) : (
        <Button disabled>{t('newProposal')}</Button>
      )}
    </ActionGate>
  );

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => {
        setHasUserSelectedTab(true);
        setActiveTab(value);
      }}
      className="flex flex-col gap-4 py-0"
    >
      <div className="flex w-full min-w-0 items-center">
        <ScrollableTabsList triggerVariant="switch" viewportClassName="min-w-0">
          <TabsTrigger value="on-voting" variant="switch">
            <span className="inline-flex items-center gap-1">
              <span>{t('onVoting')}</span>
              <span className="text-xs text-muted-foreground">
                ({format.number(onVotingCount)})
              </span>
            </span>
          </TabsTrigger>
          <TabsTrigger value="accepted" variant="switch">
            <span className="inline-flex items-center gap-1">
              <span>{t('accepted')}</span>
              <span className="text-xs text-muted-foreground">
                ({format.number(acceptedCount)})
              </span>
            </span>
          </TabsTrigger>
          <TabsTrigger value="rejected" variant="switch">
            <span className="inline-flex items-center gap-1">
              <span>{t('rejected')}</span>
              <span className="text-xs text-muted-foreground">
                ({format.number(rejectedCount)})
              </span>
            </span>
          </TabsTrigger>
        </ScrollableTabsList>
      </div>

      <TabsContent value="on-voting" className="mt-0">
        <DocumentSection
          basePath={`${basePath}/proposal`}
          web3SpaceId={web3SpaceId}
          spaceLeadImage={spaceLeadImage}
          documents={documents.onVoting}
          headSectionButton={
            <div className="shrink-0">{renderCreateProposalButton()}</div>
          }
          hasSearch={true}
          isLoading={isLoading}
          error={error}
          firstPageSize={12}
          pageSize={12}
          layout={layout}
          onLayoutChange={handleLayoutChange}
        />
      </TabsContent>
      <TabsContent value="accepted" className="mt-0">
        <DocumentSection
          basePath={`${basePath}/proposal`}
          web3SpaceId={web3SpaceId}
          spaceLeadImage={spaceLeadImage}
          documents={documents.accepted}
          headSectionButton={
            <div className="shrink-0">{renderCreateProposalButton()}</div>
          }
          hasSearch={true}
          isLoading={isLoading}
          error={error}
          firstPageSize={12}
          pageSize={12}
          layout={layout}
          onLayoutChange={handleLayoutChange}
        />
      </TabsContent>
      <TabsContent value="rejected" className="mt-0">
        <DocumentSection
          basePath={`${basePath}/proposal`}
          web3SpaceId={web3SpaceId}
          spaceLeadImage={spaceLeadImage}
          documents={documents.rejected}
          headSectionButton={
            <div className="shrink-0">{renderCreateProposalButton()}</div>
          }
          hasSearch={true}
          isLoading={isLoading}
          error={error}
          firstPageSize={12}
          pageSize={12}
          layout={layout}
          onLayoutChange={handleLayoutChange}
        />
      </TabsContent>
    </Tabs>
  );
}
