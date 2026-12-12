'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { ChevronRight, Wallet } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import { useDisplayCurrency } from '@hypha-platform/epics';
import { Button, Image } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import {
  LIQUID_TREASURY_LOGOS,
  liquidTreasuryRows,
} from './overview-ops-helpers';
import {
  OverviewEmptyState,
  OverviewRowsSkeleton,
  OverviewWidgetShell,
} from './overview-ops-chrome';
import {
  mapSpaceTreasuryAssets,
  type SpaceTreasuryAsset,
} from './space-treasury-assets';

type OverviewLiquidTreasuryWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
  placement?: 'main' | 'rail';
};

export function OverviewLiquidTreasuryWidget({
  spaceSlug,
  home,
  title,
  placement = 'main',
}: OverviewLiquidTreasuryWidgetProps) {
  const t = useTranslations('OverviewOps');
  const format = useFormatter();
  const { currency, formatFromUsd } = useDisplayCurrency();
  const { getAccessToken } = useAuthentication();
  const { data, isLoading, error } = useSWR(
    spaceSlug ? [`/api/v1/spaces/${spaceSlug}/assets?bestEffort=true`] : null,
    async ([endpoint]) => {
      const empty = { assets: [] as SpaceTreasuryAsset[], balance: 0 };
      const token = await getAccessToken();
      const headers: HeadersInit = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(endpoint, { headers });
      if (!response.ok) return empty;
      const body = (await response.json()) as {
        assets?: {
          symbol?: string;
          value?: number;
          usdEqual?: number;
          address?: string;
        }[];
        balance?: number;
      };
      const assets = mapSpaceTreasuryAssets(body.assets);
      const balance =
        typeof body.balance === 'number' && Number.isFinite(body.balance)
          ? body.balance
          : assets.reduce((sum, asset) => sum + asset.usdEqual, 0);
      return { assets, balance };
    },
    { revalidateOnFocus: false },
  );

  const assets = data?.assets ?? [];
  const balance = error ? 0 : data?.balance ?? 0;
  const rows = liquidTreasuryRows(error ? [] : assets);
  const tokenCount = rows.filter((row) => row.value > 0).length;
  const isEmpty =
    !isLoading &&
    !error &&
    rows.every((row) => row.value <= 0) &&
    Number(balance) <= 0;
  const sideBySide = placement === 'main';

  return (
    <OverviewWidgetShell
      className={cn(
        'flex min-w-0 flex-col gap-4',
        sideBySide && 'lg:flex-row lg:items-start lg:justify-between lg:gap-8',
      )}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className="text-[15px] font-medium text-foreground">
          {title ?? t('liquidTreasuryTitle')}
        </h2>
        {isLoading ? (
          <OverviewRowsSkeleton rows={2} />
        ) : (
          <>
            <p
              className="text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {formatFromUsd(balance)}
            </p>
            <p className="text-1 text-neutral-11">
              {t('liquidTreasuryFunds', { count: tokenCount, currency })}
            </p>
          </>
        )}
      </div>
      <div className={cn('min-w-0', sideBySide && 'lg:w-[min(20rem,50%)]')}>
        {isLoading ? (
          <OverviewRowsSkeleton rows={3} />
        ) : isEmpty ? (
          <OverviewEmptyState
            framed={false}
            layout="stack"
            icon={Wallet}
            title={t('liquidTreasuryEmptyTitle')}
            description={t('liquidTreasuryEmptyBody')}
          />
        ) : (
          <ul className="flex min-w-0 flex-col">
            {rows.map((row, index) => (
              <li
                key={row.symbol}
                className={cn(
                  'flex min-w-0 items-center gap-2.5 py-2.5 sm:py-3',
                  index > 0 && 'border-t border-border',
                )}
              >
                <Image
                  src={LIQUID_TREASURY_LOGOS[row.symbol]}
                  alt=""
                  width={24}
                  height={24}
                  className="size-6 shrink-0"
                  unoptimized
                />
                <span className="min-w-0 flex-1 text-2 text-foreground">
                  {row.symbol}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-2 tabular-nums text-foreground">
                    {format.number(row.value, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span className="block text-1 tabular-nums text-neutral-11">
                    {formatFromUsd(row.usdEqual)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <Button
          asChild
          variant="outline"
          size="sm"
          className="mt-3 h-7 min-h-7 w-full px-2.5"
        >
          <Link href={`${home}/treasury`}>
            {t('liquidTreasurySeeMore')}
            <ChevronRight className="size-3.5" strokeWidth={1.5} aria-hidden />
          </Link>
        </Button>
      </div>
    </OverviewWidgetShell>
  );
}
