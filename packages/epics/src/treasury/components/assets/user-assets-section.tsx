'use client';

import { FC, useCallback, useEffect, useState } from 'react';
import { SectionLoadMore } from '@hypha-platform/ui/server';
import { Empty } from '../../../common';
import { ExpandableToolbarSearch } from '../../../common/expandable-toolbar-search';
import { useUserAssetsSection } from '../../hooks/use-user-assets-section';
import Link from 'next/link';
import { AssetsList } from './assets-list';
import { AssetCard } from './asset-card';
import { Button, Checkbox } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import { TreasuryFeedLayoutToggle } from './treasury-feed-layout-toggle';
import {
  readStoredTreasuryFeedLayout,
  writeStoredTreasuryFeedLayout,
  type TreasuryFeedLayout,
} from '../../utils/treasury-feed-layout';

type UserAssetsSectionProps = {
  personSlug: string;
  /** Puts this space's tokens ahead of the rest of the wallet. */
  spaceSlug?: string;
  basePath?: string;
  isMyProfile?: boolean;
  showActionButtons?: boolean;
};

export const UserAssetsSection: FC<UserAssetsSectionProps> = ({
  personSlug,
  spaceSlug,
  basePath,
  isMyProfile,
  showActionButtons = true,
}) => {
  const tTreasury = useTranslations('TreasuryTab');
  const tProfile = useTranslations('Profile');
  const {
    filteredAssets,
    activeFilter,
    isLoading,
    loadMore,
    hasMore,
    totalBalance,
    searchTerm,
    setSearchTerm,
    hideSmallBalances,
    setHideSmallBalances,
  } = useUserAssetsSection({ personSlug, spaceSlug });
  const [layout, setLayout] = useState<TreasuryFeedLayout>(
    readStoredTreasuryFeedLayout,
  );

  useEffect(() => {
    setLayout(readStoredTreasuryFeedLayout());
  }, []);

  const handleLayoutChange = useCallback((next: TreasuryFeedLayout) => {
    setLayout(next);
    writeStoredTreasuryFeedLayout(next);
  }, []);

  return (
    <div className="flex flex-col w-full justify-center items-center gap-4">
      <div className="flex w-full min-w-0 flex-col gap-4">
        <div className="shrink-0 whitespace-nowrap text-4 capitalize text-foreground">
          {tTreasury('balance')} | {totalBalance || 0}
        </div>
        <div className="flex w-full min-w-0 flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative flex w-full min-w-0 flex-1 flex-nowrap items-center gap-2 sm:gap-3">
            <ExpandableToolbarSearch
              placeholder={tTreasury('searchTokens')}
              ariaLabel={tTreasury('searchTokens')}
              onChange={setSearchTerm}
              desktopClassName="hidden min-w-0 flex-1 sm:block"
              inputClassName="min-w-0"
            />
            <label className="inline-flex min-w-0 items-center gap-1.5">
              <Checkbox
                checked={hideSmallBalances}
                onCheckedChange={(checked) =>
                  setHideSmallBalances(checked === true)
                }
                className="shrink-0"
              />
              <span className="truncate whitespace-nowrap font-sans text-2 font-normal text-neutral-11">
                {tTreasury('hideSmallBalances')}
              </span>
            </label>
            <div className="ml-auto shrink-0 sm:ml-0">
              <TreasuryFeedLayoutToggle
                layout={layout}
                onChange={handleLayoutChange}
              />
            </div>
          </div>
          {showActionButtons ? (
            <div className="flex flex-wrap items-center justify-end gap-2 lg:shrink-0">
              {isMyProfile ? (
                <Button asChild>
                  <Link
                    href={`${basePath}/actions/buy-space-tokens`}
                    scroll={false}
                  >
                    {tProfile('buySpaceTokens')}
                  </Link>
                </Button>
              ) : (
                <Button disabled>{tProfile('buySpaceTokens')}</Button>
              )}
              {isMyProfile ? (
                <Button asChild>
                  <Link
                    href={`${basePath}/actions/purchase-hypha-tokens`}
                    scroll={false}
                  >
                    {tProfile('buyHypha')}
                  </Link>
                </Button>
              ) : (
                <Button disabled>{tProfile('buyHypha')}</Button>
              )}
              {isMyProfile ? (
                <Button asChild>
                  <Link href={`${basePath}/actions`} scroll={false}>
                    {tProfile('actions')}
                  </Link>
                </Button>
              ) : (
                <Button disabled>{tProfile('actions')}</Button>
              )}
            </div>
          ) : null}
        </div>
      </div>
      {filteredAssets.length === 0 && !isLoading && !searchTerm.trim() ? (
        <div
          className={
            layout === 'list'
              ? 'flex w-full flex-col gap-2'
              : 'grid w-full grid-cols-1 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
          }
        >
          <AssetCard
            icon="/placeholder/hypha-token-icon.svg"
            name="Hypha"
            symbol="HYPHA"
            value={0}
            layout={layout === 'list' ? 'list' : 'cards'}
            href={
              basePath
                ? `${basePath.replace(/\/$/, '')}/actions/purchase-hypha-tokens`
                : undefined
            }
          />
        </div>
      ) : filteredAssets.length === 0 && !isLoading ? (
        <Empty>
          <p>{tProfile('noAssetsFoundForUser')}</p>
        </Empty>
      ) : (
        <AssetsList
          assets={filteredAssets}
          activeFilter={activeFilter}
          basePath={basePath}
          isLoading={isLoading}
          layout={layout}
        />
      )}
      {hasMore && filteredAssets.length >= 9 && !searchTerm.trim() && (
        <SectionLoadMore
          onClick={loadMore}
          disabled={!hasMore}
          isLoading={isLoading}
        >
          {tTreasury('loadMoreAssets')}
        </SectionLoadMore>
      )}
    </div>
  );
};
