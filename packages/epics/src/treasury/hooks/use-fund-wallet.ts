'use client';

import { useCallback } from 'react';
import { useFundWallet as usePrivyFund } from '@privy-io/react-auth';
import { base, Chain } from 'viem/chains';

type DefaultFundingMethod = 'card' | 'exchange' | 'wallet' | 'manual';

export interface UseFundWalletParams {
  /** When omitted, `fundWallet` is a no-op (safe for gated / loading UIs). */
  address?: `0x${string}`;
  chain?: Chain;
  /** Localized modal title; defaults to English fallback when omitted. */
  title?: string;
  /** Localized modal subtitle; defaults to English fallback when omitted. */
  subtitle?: string;
  /** Optional default funding route to skip the provider selection step. */
  defaultFundingMethod?: DefaultFundingMethod;
  /** Prefills the Privy checkout. Passed with `asset` so card buys a set amount of USDC. */
  amount?: string;
  asset?: 'USDC' | 'native-currency';
}

export function useFundWallet({
  address,
  // Keep English fallbacks for legacy callers; prefer passing localized copy.
  title = 'Receive Funds',
  subtitle = 'Share this QR code or wallet address to receive funds in this wallet.',
  chain = base,
  defaultFundingMethod,
  amount,
  asset = 'USDC',
}: UseFundWalletParams) {
  const { fundWallet: privyFundWallet } = usePrivyFund();

  const fundWallet = useCallback(async () => {
    if (!address) return false;
    const uiConfig = {
      receiveFundsTitle: title,
      receiveFundsSubtitle: subtitle,
    };
    try {
      if (amount) {
        await privyFundWallet(address, {
          chain,
          amount,
          asset,
          defaultFundingMethod,
          uiConfig,
        });
      } else {
        await privyFundWallet(address, {
          chain,
          defaultFundingMethod,
          uiConfig,
        });
      }
      return true;
    } catch (e) {
      console.error('Funding a wallet failed:', e);
      return false;
    }
  }, [
    privyFundWallet,
    address,
    title,
    subtitle,
    chain,
    defaultFundingMethod,
    amount,
    asset,
  ]);

  return { fundWallet };
}
