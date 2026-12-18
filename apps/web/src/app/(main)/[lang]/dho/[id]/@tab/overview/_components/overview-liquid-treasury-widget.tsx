'use client';

import useSWR from 'swr';
import { useFormatter, useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  SPACE_SECTION_NAV_ICONS,
  useDisplayCurrency,
} from '@hypha-platform/epics';
import { Image } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { useOverviewOpeningHold } from './overview-opening-hold';
import {
  LIQUID_TREASURY_LOGOS,
  liquidTreasuryRows,
  liquidTreasuryTotalUsd,
} from './overview-ops-helpers';
import {
  OVERVIEW_HEADER_ICON,
  OVERVIEW_SECTION_TITLE,
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSeeMoreButton,
  OverviewWidgetShell,
} from './overview-ops-chrome';
import {
  fetchOverviewLiquidTreasuryAssets,
  overviewLiquidTreasurySWRKey,
} from './overview-liquid-treasury';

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
  const { formatFromUsd } = useDisplayCurrency();
  const { getAccessToken } = useAuthentication();
  const { data, isLoading, error } = useSWR(
    spaceSlug ? overviewLiquidTreasurySWRKey(spaceSlug) : null,
    ([endpoint]) => fetchOverviewLiquidTreasuryAssets(endpoint, getAccessToken),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );

  useOverviewOpeningHold('overview-treasury', isLoading);
  const assets = data?.assets ?? [];
  const rows = liquidTreasuryRows(assets);
  const balance = liquidTreasuryTotalUsd(rows);
  const isEmpty =
    !isLoading &&
    !error &&
    rows.every((row) => row.value <= 0) &&
    Number(balance) <= 0;
  const sideBySide = placement === 'main';
  const TreasuryIcon = SPACE_SECTION_NAV_ICONS.treasury;

  return (
    <OverviewWidgetShell
      className={cn(
        'flex min-w-0 flex-col gap-5',
        sideBySide && 'lg:flex-row lg:items-start lg:justify-between lg:gap-8',
      )}
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <TreasuryIcon
            className={OVERVIEW_HEADER_ICON}
            strokeWidth={1.5}
            aria-hidden
          />
          <h2 className={OVERVIEW_SECTION_TITLE}>
            {title ?? t('liquidTreasuryTitle')}
          </h2>
        </div>
        {isLoading ? (
          <OverviewRowsSkeleton rows={2} />
        ) : error ? (
          <OverviewQuiet>{t('liquidTreasuryError')}</OverviewQuiet>
        ) : (
          <p
            className="text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
            style={{ fontFamily: 'var(--font-family-heading)' }}
          >
            {formatFromUsd(balance)}
          </p>
        )}
      </div>
      <div className={cn('min-w-0', sideBySide && 'lg:w-[min(20rem,50%)]')}>
        {isLoading ? (
          <OverviewRowsSkeleton rows={3} />
        ) : error ? null : isEmpty ? (
          <OverviewEmptyState
            framed={false}
            layout="stack"
            showIcon={false}
            title={t('liquidTreasuryEmptyTitle')}
            description={t('liquidTreasuryEmptyBody')}
          />
        ) : (
          <ul className="flex min-w-0 flex-col">
            {rows.map((row, index) => (
              <li
                key={row.symbol}
                className={cn(
                  'flex min-w-0 items-center gap-2.5 py-3 sm:py-3.5',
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
        <OverviewSeeMoreButton
          href={`${home}/treasury`}
          label={t('liquidTreasurySeeMore')}
          className="mt-4 w-full"
        />
      </div>
    </OverviewWidgetShell>
  );
}
