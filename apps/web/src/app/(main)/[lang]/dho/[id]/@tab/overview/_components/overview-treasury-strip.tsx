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
import {
  SpaceScreenHeading,
  useDisplayCurrency,
  type SpaceTitleIcon,
} from '@hypha-platform/epics';

import {
  SPACE_TREASURY_CARD_PREVIEW_LIMIT,
  topTreasuryCardPreview,
  type SpaceTreasuryAsset,
} from './space-treasury-assets';

const HYPHA_TOKEN_FALLBACK =
  '0x8b93862835C36e9689E9bb1Ab21De3982e266CD3' as const;

const TITLE = 'craft-page-title min-w-0 text-6 font-medium';
const CARD_WIDTH =
  'w-[min(22rem,calc((100%-1rem)/2))] max-md:w-[min(100%,20rem)] min-w-[14rem]';
const ARROW =
  'box-border grid h-[36px] w-[36px] min-h-[36px] min-w-[36px] shrink-0 place-items-center border border-border bg-transparent p-0 text-foreground transition-colors hover:bg-foreground/5';
const OPEN =
  'box-border inline-flex h-[36px] min-h-[36px] shrink-0 items-center gap-1.5 border border-border bg-transparent px-3 text-[12px] leading-none text-foreground hover:bg-foreground/5';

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

type OverviewTreasuryStripProps = {
  title: string;
  href: string;
  openLabel: string;
  eyebrow?: string;
  detail?: string;
  icon?: SpaceTitleIcon;
  balance: number;
  assets: readonly SpaceTreasuryAsset[];
  isLoading?: boolean;
  rewardsHref?: string | null;
  /** Needed to load pending HYPHA for the rewards card. */
  web3SpaceId?: number | null;
  /**
   * Kept for call-site compatibility. Holdings preview (top tokens) always
   * lives inside the treasury card; separate asset cards are not shown.
   */
  includeHoldings?: boolean;
  /**
   * `summary` — right panel: one full-width card at a time (carousel).
   * `strip` — main column: peek-ahead horizontal strip.
   */
  variant?: 'strip' | 'summary';
};

export function OverviewTreasuryStrip({
  title,
  href,
  openLabel,
  eyebrow,
  detail,
  icon,
  balance,
  assets,
  isLoading = false,
  rewardsHref = null,
  web3SpaceId = null,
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

  const topTokens = topTreasuryCardPreview(
    assets,
    SPACE_TREASURY_CARD_PREVIEW_LIMIT,
  );

  const scrollStrip = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    const card = strip.querySelector<HTMLElement>('[data-treasury-card]');
    const styles = window.getComputedStyle(strip);
    const gap = Number.parseFloat(styles.columnGap || styles.gap) || 0;
    const distance = card
      ? card.getBoundingClientRect().width + gap
      : strip.clientWidth * 0.9;
    strip.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const cardCount = 1 + (showRewards ? 1 : 0);
  const showArrows = cardCount > 1;
  const cardShell = summary
    ? 'relative flex w-full min-w-0 shrink-0 snap-start snap-always flex-col border border-border !bg-transparent p-4 transition-colors hover:bg-foreground/[0.02]'
    : cn(
        `relative flex min-w-0 ${CARD_WIDTH} shrink-0 snap-start flex-col border border-border !bg-transparent p-4 transition-colors hover:bg-foreground/[0.02]`,
      );

  const treasuryCard = (
    <article data-treasury-card className={cardShell}>
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
        {t('treasuryCardKindTotal')}
      </p>
      <p
        className="mt-2 max-w-full truncate text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {formatFromUsd(balance)}
      </p>
      <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
        {t('treasuryCardTotalTitle')}
      </p>

      {topTokens.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-3 border-t border-border pt-3">
          {topTokens.map((asset) => (
            <li
              key={asset.address || asset.symbol}
              className="flex min-w-0 items-baseline justify-between gap-3 py-0.5"
            >
              <span className="min-w-0 truncate text-[13px] font-medium text-foreground">
                {asset.symbol}
              </span>
              <span className="shrink-0 tabular-nums text-[13px] text-muted-foreground">
                {formatAssetAmount(asset, format)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 border-t border-border pt-3 text-[12px] leading-snug text-muted-foreground">
          {t('treasuryCardTotalBody', { count: assets.length })}
        </p>
      )}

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
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {t('treasuryCardKindRewards')}
        </p>
        {rewardsHeroAmount == null ? (
          <span
            className="mt-2 block h-[1.75rem] w-24 animate-pulse bg-foreground/[0.08]"
            aria-hidden
          />
        ) : (
          <p
            className="mt-2 max-w-full truncate text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
            style={{ fontFamily: 'var(--font-family-heading)' }}
          >
            {rewardsHeroAmount}
          </p>
        )}
        <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
          {t('treasuryCardRewardsHero')}
        </p>
        <p className="mt-1 text-[13px] font-medium leading-snug text-foreground">
          {t('treasuryCardRewardsTitle')}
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
      {eyebrow && detail && icon ? (
        <SpaceScreenHeading
          as="h2"
          icon={icon}
          eyebrow={eyebrow}
          detail={detail}
          title={title}
          titleId="space-overview-treasury-title"
          actions={
            <div className="flex shrink-0 items-center gap-1.5">
              {showArrows ? (
                <div
                  className={cn(
                    'shrink-0 items-center gap-1.5',
                    // Rail always shows arrows; main strip keeps them from md up.
                    summary ? 'flex' : 'hidden md:flex',
                  )}
                >
                  <button
                    type="button"
                    className={ARROW}
                    aria-label={t('previousTreasuryCards')}
                    onClick={() => scrollStrip(-1)}
                  >
                    <ChevronLeft
                      className="size-4"
                      strokeWidth={1.5}
                      aria-hidden
                    />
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
          }
        />
      ) : (
        <header className="flex w-full items-center justify-between gap-4">
          <h2 id="space-overview-treasury-title" className={TITLE}>
            {title}
          </h2>
          <div className="flex shrink-0 items-center gap-1.5">
            {showArrows ? (
              <div
                className={cn(
                  'shrink-0 items-center gap-1.5',
                  summary ? 'flex' : 'hidden md:flex',
                )}
              >
                <button
                  type="button"
                  className={ARROW}
                  aria-label={t('previousTreasuryCards')}
                  onClick={() => scrollStrip(-1)}
                >
                  <ChevronLeft
                    className="size-4"
                    strokeWidth={1.5}
                    aria-hidden
                  />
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
      )}

      {isLoading ? (
        <div
          className={cn(
            'flex snap-x items-stretch overflow-hidden',
            summary ? 'gap-0' : 'gap-4',
          )}
          aria-busy="true"
          aria-hidden
        >
          {(summary ? [0] : [0, 1]).map((index) => (
            <div
              key={index}
              className={cn(
                'flex min-w-0 flex-col gap-3 border border-border !bg-transparent p-4',
                summary ? 'w-full' : CARD_WIDTH,
                'shrink-0',
                !summary && index === 1 && 'hidden md:flex',
              )}
            >
              <div className="h-3 w-16 animate-pulse bg-foreground/[0.08]" />
              <div className="h-8 w-40 animate-pulse bg-foreground/[0.08]" />
              <div className="mt-2 h-3 w-full animate-pulse bg-foreground/[0.06]" />
              <div className="h-3 w-4/5 animate-pulse bg-foreground/[0.06]" />
            </div>
          ))}
        </div>
      ) : assets.length === 0 && !showRewards ? (
        <p className="max-w-md text-2 text-muted-foreground">
          {t('treasuryEmpty')}
        </p>
      ) : (
        <div
          ref={stripRef}
          className={cn(
            'flex snap-x snap-mandatory items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            summary ? 'gap-0' : 'gap-4',
          )}
        >
          {treasuryCard}
          {rewardsCard}
        </div>
      )}
    </section>
  );
}
