'use client';

import { FC } from 'react';
import { AssetCard } from './asset-card';
import { useParams } from 'next/navigation';
import { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';
import type { AssetItem } from '../../hooks/use-user-assets';
import { walletAssetActionHref } from '../../../wallet/components/wallet-asset-action';
import type { TreasuryFeedLayout } from '../../utils/treasury-feed-layout';

export type { AssetItem };

const ASSETS_GRID_CLASS =
  'mt-2 grid w-full grid-cols-1 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4';
const ASSETS_LIST_CLASS = 'mt-2 flex w-full flex-col gap-2';

type AssetsListProps = {
  assets: AssetItem[];
  activeFilter: string;
  basePath?: string;
  isLoading?: boolean;
  layout?: TreasuryFeedLayout;
};

export const AssetsList: FC<AssetsListProps> = ({
  assets,
  basePath,
  isLoading,
  layout = 'cards',
}) => {
  const { lang } = useParams<{ lang: Locale }>();
  const listClassName =
    layout === 'list' ? ASSETS_LIST_CLASS : ASSETS_GRID_CLASS;
  const cardLayout = layout === 'list' ? 'list' : 'cards';

  return (
    <div className="w-full">
      <div
        className={listClassName}
        data-testid={layout === 'list' ? 'assets-list' : 'assets-list-grid'}
      >
        {assets.map((asset, index) => (
          <AssetCard
            key={`${asset.slug}_${index}`}
            {...asset}
            isLoading={isLoading}
            lang={lang}
            layout={cardLayout}
            href={basePath ? walletAssetActionHref(basePath, asset) : undefined}
          />
        ))}
      </div>

      {isLoading && (
        <div className={cn(listClassName, assets.length > 0 && 'mt-2')}>
          <AssetCard isLoading layout={cardLayout} />
          <AssetCard isLoading layout={cardLayout} />
          <AssetCard isLoading layout={cardLayout} />
        </div>
      )}
    </div>
  );
};
