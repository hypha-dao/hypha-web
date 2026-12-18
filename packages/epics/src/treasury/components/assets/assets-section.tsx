'use client';
import { FC, useCallback, useEffect, useState } from 'react';
import { AssetsList } from './assets-list';
import { Text } from '@radix-ui/themes';
import { useAssetsSection } from '../../hooks/use-assets-section';
import { SectionLoadMore } from '@hypha-platform/ui/server';
import { Button } from '@hypha-platform/ui';
import { CopyIcon, RadiobuttonIcon } from '@radix-ui/react-icons';
import Link from 'next/link';
import { Empty } from '../../../common';
import { ExpandableToolbarSearch } from '../../../common/expandable-toolbar-search';
import { SpaceEmptyCard } from '../../../common/space-empty-card';
import { ActionGate } from '../../../common/action-capabilities';
import { useBootCovering, useBootHold } from '../../../common/use-boot-hold';
import { Input } from '@hypha-platform/ui';
import { useAuthentication } from '@hypha-platform/authentication';
import { useSpaceMember } from '../../../spaces';
import { useFundWallet } from '../../hooks';
import {
  useSpaceDetailsWeb3Rpc,
  useIsDelegate,
} from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';
import { Wallet } from 'lucide-react';
import { TreasuryFeedLayoutToggle } from './treasury-feed-layout-toggle';
import {
  readStoredTreasuryFeedLayout,
  writeStoredTreasuryFeedLayout,
  type TreasuryFeedLayout,
} from '../../utils/treasury-feed-layout';

/** First open must not uncover the splash onto the wallet skeleton. */
const TREASURY_ASSETS_HOLD_MS = 20_000;

type AssetSectionProps = {
  basePath: string;
  web3SpaceId?: number;
};

export const AssetsSection: FC<AssetSectionProps> = ({
  basePath,
  web3SpaceId,
}) => {
  const tCommon = useTranslations('Common');
  const tTreasury = useTranslations('TreasuryTab');
  const { spaceDetails } = useSpaceDetailsWeb3Rpc({
    spaceId: web3SpaceId as number,
  });
  const { fundWallet } = useFundWallet({
    address: spaceDetails?.executor as `0x${string}`,
  });
  const { isMember } = useSpaceMember({ spaceId: web3SpaceId as number });
  const { isDelegate } = useIsDelegate({ spaceId: web3SpaceId as number });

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
    visibleCount,
  } = useAssetsSection();

  const bootCovering = useBootCovering();
  const openingWallet = bootCovering && isLoading;
  useBootHold('treasury-assets', openingWallet, TREASURY_ASSETS_HOLD_MS);

  const { isAuthenticated, canLogin } = useAuthentication();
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

  const isDisabled = !(isAuthenticated && (isMember || isDelegate));
  const tooltipMessage = !isAuthenticated
    ? tCommon('signIn')
    : !isMember && !isDelegate
    ? tCommon('joinSpaceToUse')
    : '';

  // Splash is the only loader on first open. Soft tab switches still use the list mask.
  if (openingWallet) return null;

  const renderFilterAndButtons = () => (
    <div className="flex w-full min-w-0 flex-col gap-3">
      <div className="shrink-0 whitespace-nowrap text-4 text-foreground">
        {tTreasury('balance')} | {totalBalance}
      </div>
      <div className="relative flex w-full min-w-0 flex-nowrap items-center gap-2">
        <ExpandableToolbarSearch
          placeholder={tTreasury('searchTokens')}
          ariaLabel={tTreasury('searchTokens')}
          onChange={setSearchTerm}
          desktopClassName="hidden min-w-0 flex-1 sm:block"
          inputClassName="min-w-0"
        />
        <label className="hidden min-w-0 shrink-0 items-center gap-1.5 text-sm text-foreground sm:inline-flex">
          <Input
            type="checkbox"
            checked={hideSmallBalances}
            onChange={(e) => setHideSmallBalances(e.target.checked)}
            className="h-4 w-4 shrink-0 accent-accent-9"
          />
          <span className="truncate">{tTreasury('hideSmall')}</span>
        </label>
        <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-2 sm:ml-0">
          <TreasuryFeedLayoutToggle
            layout={layout}
            onChange={handleLayoutChange}
          />
          {canLogin ? (
            <>
              <div className="hidden sm:contents">
                <ActionGate
                  kind="create-flow"
                  fullAppPath={`${basePath}/create/issue-new-token?hideBack=true`}
                  label={tTreasury('newToken')}
                  className="shrink-0"
                >
                  {isDisabled ? (
                    <Button
                      className="shrink-0"
                      colorVariant="accent"
                      variant="outline"
                      disabled
                      title={tooltipMessage || ''}
                    >
                      <RadiobuttonIcon />
                      {tTreasury('newToken')}
                    </Button>
                  ) : (
                    <Button
                      asChild
                      className="shrink-0"
                      colorVariant="accent"
                      variant="outline"
                      title={tooltipMessage || ''}
                    >
                      <Link
                        href={`${basePath}/create/issue-new-token?hideBack=true`}
                        scroll={false}
                      >
                        <RadiobuttonIcon />
                        {tTreasury('newToken')}
                      </Link>
                    </Button>
                  )}
                </ActionGate>
              </div>

              <ActionGate
                kind="wallet-action"
                fullAppPath={basePath}
                label={tTreasury('depositFunds')}
                className="shrink-0"
              >
                <Button
                  className={cn('shrink-0', isDisabled && 'cursor-not-allowed')}
                  title={tooltipMessage || ''}
                  onClick={fundWallet}
                  disabled={isDisabled}
                >
                  <CopyIcon />
                  {tTreasury('depositFunds')}
                </Button>
              </ActionGate>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col w-full justify-center items-center gap-4">
      <div className="w-full">{renderFilterAndButtons()}</div>
      {filteredAssets.length === 0 && !isLoading ? (
        searchTerm.trim() || hideSmallBalances || activeFilter !== 'all' ? (
          <Empty>
            <p>
              {searchTerm.trim()
                ? tTreasury('emptyAssetsSearch')
                : tTreasury('emptyAssetsTreasury')}
            </p>
          </Empty>
        ) : (
          <SpaceEmptyCard
            icon={Wallet}
            title={tTreasury('emptyCard.assetsTitle')}
            description={tTreasury('emptyAssetsTreasury')}
          />
        )
      ) : (
        <AssetsList
          assets={filteredAssets}
          activeFilter={activeFilter}
          isLoading={isLoading}
          layout={layout}
        />
      )}
      {hasMore &&
        !searchTerm.trim() &&
        filteredAssets.length >= visibleCount && (
          <SectionLoadMore
            onClick={loadMore}
            disabled={!hasMore}
            isLoading={isLoading}
          >
            <Text>{tTreasury('loadMoreAssets')}</Text>
          </SectionLoadMore>
        )}
    </div>
  );
};
