'use client';

import { FC } from 'react';
import { Text } from '@radix-ui/themes';
import { Combobox, SectionLoadMore } from '@hypha-platform/ui';
import { COHERENCE_ORDERS, CoherenceOrder } from '../types';
import { ConversationGridContainer } from './conversation-grid.container';
import { useConversationsSection } from '../hooks/use-conversations-section';
import { Empty } from '../../common';
import { Coherence, DirectionType } from '@hypha-platform/core/client';
import React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ExpandableToolbarSearch } from '../../common/expandable-toolbar-search';
import { ScreenToolbar } from '../../common/screen-toolbar';
import { useTranslations } from 'next-intl';

type ConversationSectionProps = {
  basePath: string;
  conversations: Coherence[];
  hasSearch?: boolean;
  isLoading: boolean;
  firstPageSize?: number;
  pageSize?: number;
  order?: CoherenceOrder;
  refresh: () => Promise<void>;
};

const orderOptions: {
  value: CoherenceOrder;
  label: string;
  searchText: string;
}[] = [
  {
    value: 'mostviews',
    label: 'Most Views',
    searchText: 'Most Views',
  },
  {
    value: 'mostmessages',
    label: 'Most Messages',
    searchText: 'Most Messages',
  },
  {
    value: 'mostrecent',
    label: 'Most Recent',
    searchText: 'Most Recent',
  },
];

export const ConversationSection: FC<ConversationSectionProps> = ({
  basePath,
  conversations,
  hasSearch = false,
  isLoading,
  firstPageSize = 3,
  pageSize = 3,
  order = 'mostrecent',
  refresh,
}) => {
  const t = useTranslations('CoherenceTab');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { replace } = useRouter();

  const {
    pages,
    loadMore,
    pagination,
    onUpdateSearch,
    searchTerm,
    filteredConversations,
  } = useConversationsSection({
    conversations,
    firstPageSize,
    pageSize,
  });

  const setOrder = React.useCallback(
    (rawOrder: string) => {
      const params = new URLSearchParams(searchParams);
      if (rawOrder) {
        const order = COHERENCE_ORDERS.includes(rawOrder as CoherenceOrder)
          ? (rawOrder as CoherenceOrder)
          : 'mostrecent';
        params.set('order_conv', order);
      } else {
        params.delete('order_conv');
      }
      replace(`${pathname}?${params.toString()}`);
    },
    [searchParams, pathname, replace],
  );

  return (
    <div className="flex flex-col justify-around items-center gap-4 w-full">
      <ScreenToolbar
        rowOnMobile
        center={
          hasSearch ? (
            <ExpandableToolbarSearch
              placeholder={t('searchConversation')}
              ariaLabel={t('searchConversation')}
              onChange={onUpdateSearch}
              desktopClassName="hidden min-w-0 sm:block"
            />
          ) : null
        }
        right={
          <div className="flex flex-wrap items-center gap-3">
            <Combobox
              options={orderOptions}
              initialValue={order}
              className="border-0 md:w-40"
              onChange={setOrder}
              allowEmptyChoice={false}
              disabled={isLoading}
            />
          </div>
        }
      />

      {pagination?.totalPages === 0 ? (
        <Empty>
          <p>List is empty</p>
        </Empty>
      ) : (
        <div className="w-full space-y-2">
          {Array.from({ length: pages }).map((_, index) => (
            <ConversationGridContainer
              key={index}
              basePath={basePath}
              conversations={filteredConversations}
              pagination={{
                page: index + 1,
                firstPageSize,
                pageSize,
                searchTerm,
                order: [
                  {
                    dir: DirectionType.DESC,
                    name: 'id',
                  },
                ],
              }}
              refresh={refresh}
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
            {pagination?.totalPages === pages ? 'No more' : 'Load more'}
          </Text>
        </SectionLoadMore>
      )}
    </div>
  );
};
