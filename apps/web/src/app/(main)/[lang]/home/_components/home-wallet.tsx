'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  hasMemberHomeWallet,
  isMemberHomeWalletEmpty,
  memberHomeWalletRows,
  memberHomeWalletTotalUsd,
  memberHomeWalletUnpriced,
} from '@hypha-platform/core/member-home-wallet';
import { POLL } from '@hypha-platform/core/poll';
import { useMe } from '@hypha-platform/core/use-me';
import {
  SPACE_SECTION_NAV_ICONS,
  useDisplayCurrency,
  useUserAssets,
} from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { Image } from '@hypha-platform/ui';
import { formatCurrencyValue } from '@hypha-platform/ui-utils';

import {
  HOME_HEADING_FONT,
  HomeRowsSkeleton,
  HomeSectionError,
  HomeTextAction,
  HomeWidget,
  HomeWidgetEmpty,
} from './home-ui';

export const MY_WALLET_ID = 'my-wallet';

export function walletHref(lang: Locale) {
  return `/${lang}/my-wallet`;
}

/**
 * My wallet: the viewer's own USDC, EURC, ETH and HYPHA, laid out as the
 * space overview's Liquid treasury: one total, then a row per token with the
 * balance and what it is worth. The numbers are the Wallet page's: the same
 * request, the same prices (HYPHA at its fixed contract rate) and the same
 * display currency.
 *
 * It loads on its own, after Home, so a wallet that fails or is slow never
 * holds back or breaks the other widgets.
 */
export function HomeWalletWidget({
  lang,
  slot,
  personSlug,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  /** The signed-in person, from their own Home feed. */
  personSlug: string;
}) {
  const t = useTranslations('HomeFeed');
  const locale = useLocale();
  const { formatFromUsd } = useDisplayCurrency();
  const { person, isLoading: isLoadingMe } = useMe();
  const noWallet = person != null && !hasMemberHomeWallet(person.address);
  // Asked once the profile says there is a wallet to read. A profile that
  // could not be read leaves the answer to the wallet's own request.
  const ask = !noWallet && (person != null || !isLoadingMe);
  const { assets, isLoading, error, manualUpdate } = useUserAssets({
    personSlug: ask ? personSlug : undefined,
    // Home is a glance, not the Wallet page: balances are read again on the
    // slow tier and when the tab is looked at again.
    refreshInterval: POLL.SLOW,
  });
  const rows = useMemo(() => memberHomeWalletRows(assets), [assets]);
  const unpriced = memberHomeWalletUnpriced(rows);
  const href = walletHref(lang);
  // A failed refresh keeps the balances it had; only a first load can fail.
  const loaded = assets.length > 0;
  const open = <HomeTextAction href={href}>{t('walletOpen')}</HomeTextAction>;
  return (
    <HomeWidget
      id={MY_WALLET_ID}
      widget="my-wallet"
      slot={slot}
      icon={SPACE_SECTION_NAV_ICONS.wallet}
      title={t('walletTitle')}
      subtitle={t('walletSubtitle')}
      seeAllHref={href}
      seeAllLabel={t('walletOpen')}
    >
      {noWallet ? (
        <HomeWidgetEmpty testId="home-wallet-none" action={open}>
          {t('walletNone')}
        </HomeWidgetEmpty>
      ) : !loaded && error ? (
        <HomeSectionError
          section={t('sectionWallet')}
          onRetry={() => void manualUpdate()}
        />
      ) : !loaded ? (
        <div
          data-testid="home-wallet-loading"
          aria-busy={isLoading || isLoadingMe}
        >
          <HomeRowsSkeleton rows={4} rowHeight={64} />
        </div>
      ) : isMemberHomeWalletEmpty(rows) ? (
        <HomeWidgetEmpty testId="home-wallet-empty" action={open}>
          {t('walletEmpty')}
        </HomeWidgetEmpty>
      ) : (
        <div
          className="flex min-w-0 flex-col border border-border bg-card px-5"
          data-testid="home-wallet-card"
        >
          <div className="flex min-w-0 flex-col gap-2 py-4">
            <span className="text-[12px] text-muted-foreground">
              {t('walletTotal')}
            </span>
            <p
              className="text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
              style={HOME_HEADING_FONT}
              data-testid="home-wallet-total"
            >
              {formatFromUsd(memberHomeWalletTotalUsd(rows))}
            </p>
            {unpriced.length > 0 ? (
              <p
                className="text-[12px] text-muted-foreground"
                data-testid="home-wallet-unpriced"
              >
                {t('walletUnpriced', { tokens: unpriced.join(', ') })}
              </p>
            ) : null}
          </div>
          <ul className="flex min-w-0 flex-col" aria-label={t('walletList')}>
            {rows.map((row) => (
              <li
                key={row.symbol}
                className="flex min-w-0 items-center gap-2.5 border-t border-border py-3"
                data-testid="home-wallet-row"
                data-symbol={row.symbol}
              >
                <Image
                  src={row.icon}
                  alt=""
                  width={24}
                  height={24}
                  className="size-6 shrink-0"
                  unoptimized
                />
                <span className="min-w-0 flex-1 text-[14px] text-foreground">
                  {row.symbol}
                </span>
                <span className="shrink-0 text-right">
                  <span
                    className="block text-[14px] tabular-nums text-foreground"
                    data-testid="home-wallet-balance"
                  >
                    {formatCurrencyValue(row.value, locale)}
                  </span>
                  {row.usdEqual === null ? null : (
                    <span
                      className="block text-[12px] tabular-nums text-muted-foreground"
                      data-testid="home-wallet-worth"
                    >
                      {formatFromUsd(row.usdEqual)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </HomeWidget>
  );
}
