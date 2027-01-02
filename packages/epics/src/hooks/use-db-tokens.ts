'use client';

import React from 'react';
import useSWR from 'swr';

type Token = {
  id: number;
  spaceId: number;
  agreementId: number;
  name: string;
  symbol: string;
  maxSupply: number;
  type:
    | 'utility'
    | 'credits'
    | 'ownership'
    | 'voice'
    | 'impact'
    | 'community_currency';
  iconUrl?: string;
  transferable: boolean;
  isVotingToken: boolean;
  decayInterval?: number;
  decayPercentage?: number;
  createdAt: Date;
  documentCount: number;
  address?: string;
  agreementWeb3Id?: number;
  referenceCurrency?: string | null;
  referencePrice?: number | null;
  archived: boolean;
  /** One form of capital, when the token names one. */
  capital?: string | null;
};

type UseDbTokensReturn = {
  tokens: Token[];
  isLoading: boolean;
  refetchDbTokens: () => void;
};

type UseDbTokensProps = {
  search?: string;
  /**
   * False: no request, and an empty list, until the screen needs the tokens.
   * The list is every token on the platform. On by default.
   */
  enabled?: boolean;
};

export const useDbTokens = ({
  search,
  enabled = true,
}: UseDbTokensProps = {}): UseDbTokensReturn => {
  const endpoint = React.useMemo(() => {
    const base = '/api/v1/tokens';
    return search ? `${base}?search=${encodeURIComponent(search)}` : base;
  }, [search]);

  const {
    data: tokens,
    isLoading,
    mutate,
  } = useSWR(enabled ? [endpoint] : null, ([endpoint]) =>
    fetch(endpoint).then((res) => {
      if (!res.ok) {
        throw new Error('Failed to fetch tokens');
      }
      return res.json();
    }),
  );

  const normalized = (tokens || []).map((token: Token) => ({
    ...token,
    archived: token.archived ?? false,
  }));

  return { tokens: normalized, isLoading, refetchDbTokens: mutate };
};
