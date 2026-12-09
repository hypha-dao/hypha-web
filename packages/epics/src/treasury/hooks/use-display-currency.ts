'use client';

import React from 'react';
import useSWR from 'swr';
import { useLocale } from 'next-intl';
import { useMe } from '@hypha-platform/core/use-me';
import {
  convertFromUsd,
  isConvertibleCurrency,
  type UsdRates,
} from '@hypha-platform/core/currency-conversion';

const RATES_ENDPOINT = '/api/v1/currency-rates';

/**
 * Rates move slowly and every balance header on the page shares this key, so
 * one hourly revalidation covers the whole app.
 */
const RATES_REFRESH_INTERVAL = 60 * 60 * 1000;

const fetchRates = (endpoint: string): Promise<{ rates: UsdRates }> =>
  fetch(endpoint).then((res) => {
    if (!res.ok) throw new Error(`Failed to fetch currency rates`);
    return res.json();
  });

/**
 * Renders USD-denominated totals in the currency the member picked on their
 * profile. Defaults to USD, which is what the API already sums in, so an
 * unset preference or an unavailable rate leaves the display unchanged.
 */
export const useDisplayCurrency = () => {
  const locale = useLocale();
  const { person } = useMe();
  const { data } = useSWR(RATES_ENDPOINT, fetchRates, {
    refreshInterval: RATES_REFRESH_INTERVAL,
    revalidateOnFocus: false,
  });

  const preferred = person?.preferredCurrency;
  const preferredRate =
    preferred && isConvertibleCurrency(preferred)
      ? data?.rates?.[preferred]
      : undefined;

  /**
   * Only switch away from USD once the rate is actually in hand — otherwise the
   * header would briefly show a USD figure under, say, an AUD symbol.
   */
  const currency =
    preferred && preferred !== 'USD' && preferredRate ? preferred : 'USD';
  const rate = currency === 'USD' ? 1 : preferredRate;

  return React.useMemo(() => {
    const rates: UsdRates = rate ? { [currency]: rate } : {};

    const formatFromUsd = (usdAmount: number): string => {
      const value = convertFromUsd(usdAmount, currency, rates);
      const amount = Number.isFinite(value) ? value : 0;
      try {
        // Fiat totals only — two fraction digits. Do not use
        // formatCurrencyValue here: its adaptive max can inflate past 2 and
        // would change token-amount formatting elsewhere on the page.
        return new Intl.NumberFormat(locale, {
          style: 'currency',
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(amount);
      } catch {
        return `${currency} ${new Intl.NumberFormat(locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(amount)}`;
      }
    };

    return { currency, formatFromUsd };
  }, [currency, locale, rate]);
};
