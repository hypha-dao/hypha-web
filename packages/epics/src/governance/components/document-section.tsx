'use client';
import { FC } from 'react';
import { Text } from '@radix-ui/themes';
import { useDocumentsSection } from '../hooks/use-documents-section';
import { SectionLoadMore } from '@hypha-platform/ui/server';
import { Document } from '@hypha-platform/core/client';
import { DocumentGridContainer } from './document-grid.container';
import { DirectionType } from '@hypha-platform/core/client';
import { Empty } from '../../common';
import { SpaceEmptyCard } from '../../common/space-empty-card';
import { useTranslations } from 'next-intl';
import { Input } from '@hypha-platform/ui';
import { Scale, SearchIcon } from 'lucide-react';
import { DocumentFeedLayoutToggle } from './document-feed-layout-toggle';
import type { DocumentFeedLayout } from '../utils/document-feed-layout';

type DocumentSectionProps = {
  basePath: string;
  web3SpaceId: number;
  spaceLeadImage?: string | null;
  documents: Document[];
  label?: string;
  headSectionButton?: React.ReactNode;
  hasSearch?: boolean;
  isLoading: boolean;
  error?: Error | unknown;
  firstPageSize?: number;
  pageSize?: number;
  layout: DocumentFeedLayout;
  onLayoutChange: (layout: DocumentFeedLayout) => void;
};

export const DocumentSection: FC<DocumentSectionProps> = ({
  basePath,
  web3SpaceId,
  spaceLeadImage,
  documents,
  label,
  headSectionButton,
  hasSearch = false,
  isLoading,
  error,
  firstPageSize = 3,
  pageSize = 3,
  layout,
  onLayoutChange,
}) => {
  const tAgreements = useTranslations('AgreementsTab');
  const tCommon = useTranslations('Common');
  const {
    pages,
    loadMore,
    pagination,
    onUpdateSearch,
    searchTerm,
    filteredDocuments,
  } = useDocumentsSection({
    documents,
    firstPageSize,
    pageSize,
  });
  const showRecordEmpty =
    !isLoading && !error && pagination?.totalPages === 0 && !searchTerm?.trim();

  return (
    <div className="flex flex-col justify-around items-center gap-4">
      <div className="flex w-full items-center gap-3">
        {hasSearch ? (
          <Input
            type="search"
            placeholder={tAgreements('searchDocuments')}
            onChange={(event) => onUpdateSearch(event.target.value)}
            leftIcon={<SearchIcon className="text-accent-9" size="16px" />}
            rootClassName="min-w-0 flex-1"
            className="min-w-0"
          />
        ) : (
          <div className="min-w-0 flex-1" />
        )}
        <DocumentFeedLayoutToggle layout={layout} onChange={onLayoutChange} />
        {showRecordEmpty ? null : headSectionButton}
      </div>

      {isLoading && pagination?.totalPages === 0 ? (
        <div className="w-full space-y-2">
          <DocumentGridContainer
            basePath={basePath}
            web3SpaceId={web3SpaceId}
            spaceLeadImage={spaceLeadImage}
            pagination={{
              page: 1,
              firstPageSize,
              pageSize,
              searchTerm,
              order: [
                {
                  dir: DirectionType.DESC,
                  name: 'createdAt',
                },
              ],
            }}
            documents={[]}
            isLoading
            layout={layout}
          />
        </div>
      ) : pagination?.totalPages === 0 ? (
        error ? (
          <Empty>
            <p>{tAgreements('listFailedToLoad')}</p>
          </Empty>
        ) : searchTerm?.trim() ? (
          <Empty>
            <p>{tAgreements('listIsEmpty')}</p>
          </Empty>
        ) : (
          <SpaceEmptyCard
            icon={Scale}
            title={tAgreements('emptyCard.title')}
            description={tAgreements('emptyCard.description')}
            action={headSectionButton}
          />
        )
      ) : (
        <div className="w-full space-y-2">
          {Array.from({ length: pages }).map((_, index) => (
            <DocumentGridContainer
              key={index}
              basePath={basePath}
              web3SpaceId={web3SpaceId}
              spaceLeadImage={spaceLeadImage}
              pagination={{
                page: index + 1,
                firstPageSize,
                pageSize,
                searchTerm,
                order: [
                  {
                    dir: DirectionType.DESC,
                    name: 'createdAt',
                  },
                ],
              }}
              documents={filteredDocuments}
              layout={layout}
            />
          ))}
        </div>
      )}
      {pagination?.totalPages === 0 ? null : (
        <SectionLoadMore
          onClick={loadMore}
          disabled={pagination?.totalPages === pages}
          isLoading={isLoading}
        >
          <Text>
            {pagination?.totalPages === pages
              ? tCommon('noMore')
              : tCommon('loadMore')}
          </Text>
        </SectionLoadMore>
      )}
    </div>
  );
};
