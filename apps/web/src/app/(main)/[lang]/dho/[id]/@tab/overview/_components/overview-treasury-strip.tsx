'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  isCatalogueToken,
  isHyphaToken,
  usePendingRewards,
  useSpaceDetailsWeb3Rpc,
} from '@hypha-platform/core/client';
import { hyphaTokenAddress } from '@hypha-platform/core/generated';
import { cn, formatCurrencyValue } from '@hypha-platform/ui-utils';
import { useDisplayCurrency } from '@hypha-platform/epics';

import type { SpaceTreasuryAsset } from './space-treasury-assets';
import { topSpaceTreasuryAssets } from './space-treasury-assets';

const HYPHA_TOKEN_FALLBACK =
  '0x8b93862835C36e9689E9bb1Ab21De3982e266CD3' as const;

const TITLE = 'craft-page-title min-w-0 text-6 font-medium';
const CARD_WIDTH =
  'w-[min(22rem,calc((100%-2rem)/2.2))] max-md:w-[78%] min-w-[14rem]';
const ARROW =
  'box-border grid h-[36px] w-[36px] min-h-[36px] min-w-[36px] shrink-0 place-items-center border border-border bg-transparent p-0 text-foreground transition-colors hover:bg-foreground/5';
const OPEN =
  'box-border inline-flex h-[36px] min-h-[36px] shrink-0 items-center gap-1.5 border border-border bg-transparent px-3 text-[12px] leading-none text-foreground hover:bg-foreground/5';
const HERO =
  'mb-2.5 flex aspect-[16/9] w-full flex-col items-start justify-end gap-1 border border-border !bg-transparent p-4';
const HERO_COMPACT =
  'mb-2.5 flex min-h-[5.5rem] w-full flex-col items-start justify-end gap-1 border border-border !bg-transparent p-4';

const ASSET_CARD_LIMIT = 5;

function isLiquidNonHypha(asset: SpaceTreasuryAsset) {
  return isCatalogueToken(asset.address) && !isHyphaToken(asset.address);
}

function formatAssetAmount(
  asset: SpaceTreasuryAsset,
  format: ReturnType<typeof useFormatter>,
) {
  return format.number(asset.value, {
    minimumFractionDigits: isLiquidNonHypha(asset) ? 2 : 0,
    maximumFractionDigits: isLiquidNonHypha(asset) || asset.value < 100 ? 2 : 0,
  });
}

function assetKindLabel(
  asset: SpaceTreasuryAsset,
  t: ReturnType<typeof useTranslations<'OverviewOps'>>,
) {
  if (isHyphaToken(asset.address)) return t('treasuryCardKindHypha');
  if (isLiquidNonHypha(asset)) return t('treasuryCardKindStable');
  return t('treasuryCardKindAsset');
}

type OverviewTreasuryStripProps = {
  title: string;
  href: string;
  openLabel: string;
  balance: number;
  assets: readonly SpaceTreasuryAsset[];
  isLoading?: boolean;
  rewardsHref?: string | null;
  /** Needed to load pending HYPHA for the rewards card. */
  web3SpaceId?: number | null;
  /**
   * When false, only Total + Rewards cards (no per-asset holdings cards).
   * Main treasury and the rail both use this — holdings live in Token Holdings.
   */
  includeHoldings?: boolean;
  /**
   * `summary` — right panel: total + rewards only (stacked).
   * `strip` — horizontal cards (optionally including holdings).
   */
  variant?: 'strip' | 'summary';
};

export function OverviewTreasuryStrip({
  title,
  href,
  openLabel,
  balance,
  assets,
  isLoading = false,
  rewardsHref = null,
  web3SpaceId = null,
  includeHoldings = true,
  variant = 'strip',
}: OverviewTreasuryStripProps) {
  const t = useTranslations('OverviewOps');
  const format = useFormatter();
  const { formatFromUsd } = useDisplayCurrency();
  const stripRef = useRef<HTMLDivElement>(null);
  const summary = variant === 'summary';

  const showRewards = rewardsHref != null && web3SpaceId != null;
  const { spaceDetails } = useSpaceDetailsWeb3Rpc({
    spaceId: web3SpaceId ?? undefined,
  });
  const executor = spaceDetails?.executor as `0x${string}` | undefined;
  const rewardsTokenAddress = (hyphaTokenAddress[8453] ??
    HYPHA_TOKEN_FALLBACK) as `0x${string}`;
  const { pendingRewards, isLoading: rewardsLoading } = usePendingRewards({
    user: showRewards ? executor : undefined,
    hyphaTokenAddress: rewardsTokenAddress,
  });
  const pendingHypha =
    pendingRewards !== undefined ? Number(pendingRewards) / 1e18 : null;

  const holdings =
    summary || !includeHoldings
      ? []
      : topSpaceTreasuryAssets(
          [...assets].sort((left, right) => right.usdEqual - left.usdEqual),
          ASSET_CARD_LIMIT,
        );

  const scrollStrip = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    const card = strip.querySelector<HTMLElement>('[data-treasury-card]');
    const distance = (card?.offsetWidth ?? 280) + 16;
    strip.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const cardCount = 1 + holdings.length + (showRewards ? 1 : 0);
  const showArrows = !summary && cardCount > 1;
  const heroClass = summary ? HERO_COMPACT : HERO;
  const cardShell = summary
    ? 'relative flex w-full min-w-0 flex-col border border-border !bg-transparent p-3 transition-colors hover:bg-foreground/[0.02]'
    : cn(
        `relative flex min-w-0 ${CARD_WIDTH} shrink-0 snap-start flex-col border border-border !bg-transparent p-3 transition-colors hover:bg-foreground/[0.02]`,
      );

  const totalCard = (
    <article data-treasury-card className={cardShell}>
      <div className={heroClass}>
        <span
          className="block max-w-full truncate text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
          style={{ fontFamily: 'var(--font-family-heading)' }}
        >
          {formatFromUsd(balance)}
        </span>
        <span className="text-[12px] leading-[1.45] text-muted-foreground">
          {t('treasuryCardTotalHint')}
        </span>
      </div>
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
        {t('treasuryCardKindTotal')}
      </p>
      <h3 className="mt-1.5 line-clamp-2 min-w-0 break-words text-[16px] font-medium leading-[1.25] text-foreground">
        {t('treasuryCardTotalTitle')}
      </h3>
      <p className="mb-3 mt-1.5 line-clamp-2 min-w-0 text-[12px] leading-[1.45] text-muted-foreground">
        {t('treasuryCardTotalBody', { count: assets.length })}
      </p>
      <div className="mt-auto flex w-full min-w-0 items-center justify-end border-t border-border pt-3">
        <Link href={href} className={OPEN}>
          {t('treasuryCardOpen')}
          <ChevronRight className="size-3.5" strokeWidth={1.5} aria-hidden />
        </Link>
      </div>
    </article>
  );

  const rewardsHeroAmount =
    pendingHypha == null || rewardsLoading
      ? null
      : formatCurrencyValue(pendingHypha);

  const rewardsCard =
    showRewards && rewardsHref != null ? (
      <article data-treasury-card className={cardShell}>
        <div className={heroClass}>
          {rewardsHeroAmount == null ? (
            <span
              className="block h-[1.75rem] w-24 animate-pulse bg-foreground/[0.08]"
              aria-hidden
            />
          ) : (
            <span
              className="block max-w-full truncate text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {rewardsHeroAmount}
            </span>
          )}
          <span className="text-[12px] leading-[1.45] text-muted-foreground">
            {t('treasuryCardRewardsHero')}
          </span>
        </div>
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {t('treasuryCardKindRewards')}
        </p>
        <h3 className="mt-1.5 line-clamp-2 min-w-0 break-words text-[16px] font-medium leading-[1.25] text-foreground">
          {t('treasuryCardRewardsTitle')}
        </h3>
        <p className="mb-3 mt-1.5 line-clamp-2 min-w-0 text-[12px] leading-[1.45] text-muted-foreground">
          {t('treasuryCardRewardsBody')}
        </p>
        <div className="mt-auto flex w-full min-w-0 items-center justify-end border-t border-border pt-3">
          <Link href={rewardsHref} className={OPEN}>
            {t('treasuryCardOpen')}
            <ChevronRight className="size-3.5" strokeWidth={1.5} aria-hidden />
          </Link>
        </div>
      </article>
    ) : null;

  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-labelledby="space-overview-treasury-title"
    >
      <header className="flex w-full items-center justify-between gap-4">
        <h2 id="space-overview-treasury-title" className={TITLE}>
          {title}
        </h2>
        <div className="flex shrink-0 items-center gap-1.5">
          {showArrows ? (
            <div className="hidden items-center gap-1.5 md:flex">
              <button
                type="button"
                className={ARROW}
                aria-label={t('previousTreasuryCards')}
                onClick={() => scrollStrip(-1)}
              >
                <ChevronLeft className="size-4" strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className={ARROW}
                aria-label={t('nextTreasuryCards')}
                onClick={() => scrollStrip(1)}
              >
                <ChevronRight
                  className="size-4"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </button>
            </div>
          ) : null}
          <Link
            href={href}
            className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
          >
            {openLabel}
          </Link>
        </div>
      </header>

      {isLoading ? (
        <div
          className={
            summary
              ? 'flex flex-col gap-3'
              : 'flex snap-x items-stretch gap-4 overflow-hidden'
          }
          aria-busy="true"
          aria-hidden
        >
          {[0, 1].map((index) => (
            <div
              key={index}
              className={cn(
                'flex min-w-0 flex-col border border-border !bg-transparent p-3',
                !summary && CARD_WIDTH,
                !summary && 'shrink-0',
                !summary && index === 1 && 'hidden md:flex',
              )}
            >
              <div className={cn(heroClass, 'animate-pulse')} />
              <div className="mt-1 flex flex-1 flex-col gap-1.5">
                <div className="h-2.5 w-14 bg-foreground/[0.08]" />
                <div className="h-4 w-4/5 bg-foreground/[0.08]" />
              </div>
            </div>
          ))}
        </div>
      ) : assets.length === 0 && includeHoldings && !summary ? (
        <p className="max-w-md text-2 text-muted-foreground">
          {t('treasuryEmpty')}
        </p>
      ) : summary ? (
        <div className="flex flex-col gap-3">
          {totalCard}
          {rewardsCard}
        </div>
      ) : (
        <div
          ref={stripRef}
          className="flex snap-x items-stretch gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {totalCard}
          {holdings.map((asset) => {
            const usdLine =
              asset.usdEqual > 0
                ? formatFromUsd(asset.usdEqual)
                : t('treasuryCardNoUsd');
            return (
              <article
                key={asset.address || asset.symbol}
                data-treasury-card
                className={cardShell}
              >
                <div className={HERO}>
                  <span
                    className="block max-w-full truncate text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
                    style={{ fontFamily: 'var(--font-family-heading)' }}
                  >
                    {formatAssetAmount(asset, format)}
                  </span>
                  <span className="text-[12px] leading-[1.45] text-muted-foreground">
                    {asset.symbol}
                  </span>
                </div>
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {assetKindLabel(asset, t)}
                </p>
                <h3 className="mt-1.5 line-clamp-2 min-w-0 break-words text-[16px] font-medium leading-[1.25] text-foreground">
                  {asset.symbol}
                </h3>
                <p className="mb-3 mt-1.5 line-clamp-2 min-w-0 text-[12px] leading-[1.45] text-muted-foreground">
                  {usdLine}
                </p>
                <div className="mt-auto flex w-full min-w-0 items-center justify-end border-t border-border pt-3">
                  <Link href={href} className={OPEN}>
                    {t('treasuryCardOpen')}
                    <ChevronRight
                      className="size-3.5"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </Link>
                </div>
              </article>
            );
          })}
          {rewardsCard}
        </div>
      )}
    </section>
  );
}
