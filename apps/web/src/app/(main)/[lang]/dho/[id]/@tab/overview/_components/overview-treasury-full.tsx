'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { isCatalogueToken, isHyphaToken } from '@hypha-platform/core/client';
import {
  SpacePendingRewardsSection,
  useDisplayCurrency,
} from '@hypha-platform/epics';

import {
  spaceTreasuryDistributionShare,
  topSpaceTreasuryAssets,
  type SpaceTreasuryAsset,
} from './space-treasury-assets';

const SpaceTokenHolderDiagrams = dynamic(
  () =>
    import('./home-token-holdings-dashboard').then(
      (mod) => mod.SpaceTokenHolderDiagrams,
    ),
  { ssr: false },
);

const SECTION_TITLE = 'craft-page-title min-w-0 text-6 font-medium';

/** Alternating mixes of the space hue so neighboring slices stay distinct. */
const DISTRIBUTION_FILLS = [
  'var(--space-spot, var(--space-accent))',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 22%, white 78%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 58%, black 42%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 50%, white 50%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 40%, black 60%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 68%, white 32%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 76%, black 24%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 34%, white 66%)',
];

function pieWedge(start: number, end: number) {
  const radius = 1;
  const large = end - start > Math.PI ? 1 : 0;
  const x1 = Math.cos(start) * radius;
  const y1 = Math.sin(start) * radius;
  const x2 = Math.cos(end) * radius;
  const y2 = Math.sin(end) * radius;
  return `M 0 0 L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`;
}

function isLiquidNonHypha(asset: SpaceTreasuryAsset) {
  return isCatalogueToken(asset.address) && !isHyphaToken(asset.address);
}

export function OverviewTreasuryFull({
  title,
  href,
  openLabel,
  spaceSlug,
  web3SpaceId,
  balance,
  assets,
  isLoading,
}: {
  title: string;
  href: string;
  openLabel: string;
  spaceSlug: string;
  web3SpaceId?: number | null;
  balance: number;
  assets: readonly SpaceTreasuryAsset[];
  isLoading?: boolean;
}) {
  const t = useTranslations('OverviewOps');
  const tTreasury = useTranslations('TreasuryTab');
  const format = useFormatter();
  const { formatFromUsd } = useDisplayCurrency();

  const spaceTokens = assets.filter((asset) => !isLiquidNonHypha(asset));
  const liquidTokens = assets.filter(isLiquidNonHypha);
  const assetTotal = assets.reduce((sum, asset) => sum + asset.value, 0);
  const distributionSlices = topSpaceTreasuryAssets([...assets]);
  const distributionWedges = (() => {
    let cursor = -Math.PI / 2;
    return distributionSlices.map((asset, index) => {
      const share = spaceTreasuryDistributionShare(
        asset.value,
        assetTotal,
        distributionSlices.length,
      );
      const start = cursor;
      const end = cursor + share * Math.PI * 2;
      cursor = end;
      return {
        key: asset.address || asset.symbol,
        symbol: asset.symbol,
        share,
        start,
        end,
        fill: DISTRIBUTION_FILLS[index % DISTRIBUTION_FILLS.length] ?? '',
        listed: true as const,
      };
    });
  })();
  const distributionChart = (() => {
    const covered = distributionWedges.reduce(
      (sum, wedge) => sum + wedge.share,
      0,
    );
    const rest = 1 - covered;
    if (rest <= 0.0005 || distributionWedges.length === 0) {
      return distributionWedges;
    }
    const last = distributionWedges[distributionWedges.length - 1];
    if (!last) return distributionWedges;
    return [
      ...distributionWedges,
      {
        key: 'remainder',
        symbol: '',
        share: rest,
        start: last.end,
        end: last.end + rest * Math.PI * 2,
        fill: 'color-mix(in srgb, var(--foreground) 14%, transparent)',
        listed: false as const,
      },
    ];
  })();

  return (
    <section key="treasury" className="flex min-w-0 flex-col gap-4">
      <div className="flex w-full flex-wrap items-end justify-between gap-3">
        <h2 className={SECTION_TITLE}>{title}</h2>
        <Link
          href={href}
          className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
        >
          {openLabel}
        </Link>
      </div>
      {isLoading ? (
        <div className="grid gap-3">
          <div className="h-4 w-2/3 bg-muted" />
          <div className="h-4 w-1/2 bg-muted" />
          <div className="h-4 w-3/5 bg-muted" />
        </div>
      ) : assets.length === 0 ? (
        <p className="text-2 text-neutral-11">{t('treasuryEmpty')}</p>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-4 border border-border p-3">
              <div className="min-w-0">
                <span
                  className="block truncate text-3 tabular-nums text-foreground"
                  style={{ fontFamily: 'var(--font-family-heading)' }}
                >
                  {formatFromUsd(balance)}
                </span>
                <span className="mt-1 block truncate text-1 uppercase tracking-[0.12em] text-neutral-11">
                  {t('treasuryTotal')}
                </span>
              </div>
              <ul className="grid grid-cols-2 gap-3">
                {[...spaceTokens.slice(0, 3), ...liquidTokens].map((asset) => (
                  <li key={asset.address || asset.symbol} className="min-w-0">
                    <span
                      className="block truncate text-3 tabular-nums text-foreground"
                      style={{ fontFamily: 'var(--font-family-heading)' }}
                    >
                      {format.number(asset.value, {
                        minimumFractionDigits: isLiquidNonHypha(asset) ? 2 : 0,
                        maximumFractionDigits:
                          isLiquidNonHypha(asset) || asset.value < 100 ? 2 : 0,
                      })}
                    </span>
                    <span className="mt-1 block truncate text-1 text-neutral-11">
                      {asset.symbol}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex min-w-0 items-center gap-4 border border-border p-3">
              {distributionChart.length > 0 ? (
                <>
                  {distributionChart.length > 1 ? (
                    <svg
                      viewBox="-1.08 -1.08 2.16 2.16"
                      className="h-28 w-28 shrink-0"
                      role="img"
                      aria-label={t('distributionTitle')}
                    >
                      {distributionChart.map((wedge) => (
                        <path
                          key={wedge.key}
                          d={pieWedge(wedge.start, wedge.end)}
                          fill={wedge.fill}
                          stroke="var(--background)"
                          strokeWidth={0.03}
                        >
                          {wedge.listed ? (
                            <title>
                              {`${wedge.symbol} ${format.number(wedge.share, {
                                style: 'percent',
                                maximumFractionDigits:
                                  wedge.share < 0.01 ? 1 : 0,
                              })}`}
                            </title>
                          ) : null}
                        </path>
                      ))}
                    </svg>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-1 uppercase tracking-[0.12em] text-neutral-11">
                      {t('distributionTitle')}
                    </p>
                    <ul className="mt-2 grid gap-1">
                      {distributionWedges
                        .filter((wedge) => wedge.listed)
                        .map((wedge) => (
                          <li
                            key={`share-${wedge.key}`}
                            className="flex min-w-0 items-center gap-2 text-1 text-neutral-11"
                          >
                            <span
                              className="h-2 w-2 shrink-0"
                              style={{ background: wedge.fill }}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {wedge.symbol}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              {format.number(wedge.share, {
                                style: 'percent',
                                maximumFractionDigits:
                                  wedge.share < 0.01 ? 1 : 0,
                              })}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                </>
              ) : (
                <p className="text-1 uppercase tracking-[0.12em] text-neutral-11">
                  {t('distributionTitle')}
                </p>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-3 border border-border p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-1 uppercase tracking-[0.12em] text-neutral-11">
                  {tTreasury('rewardsSection.title')}
                </p>
                <Link
                  href={`${href}?tab=rewards`}
                  className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                >
                  {openLabel}
                </Link>
              </div>
              {web3SpaceId != null ? (
                <SpacePendingRewardsSection
                  web3SpaceId={web3SpaceId}
                  compactHeader
                />
              ) : (
                <p className="text-2 text-neutral-11">{t('treasuryEmpty')}</p>
              )}
            </div>
          </div>
          <SpaceTokenHolderDiagrams spaceSlug={spaceSlug} />
        </>
      )}
    </section>
  );
}
