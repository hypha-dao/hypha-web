/**
 * What the space wallet shows.
 *
 * Savings — the gap between a public energy tariff and the community price —
 * has no price source yet, so the view does not invent that figure.
 */

export const SPACE_MEMBER_TOKEN_TYPES = [
  'utility',
  'ownership',
  'impact',
  'credits',
  'voice',
  'community_currency',
] as const;

export type SpaceMemberTokenType = (typeof SPACE_MEMBER_TOKEN_TYPES)[number];

export type WalletTokenRef = {
  address: string;
  type: string | null;
  name: string;
  symbol: string;
};

export type WalletHolding = {
  address?: string;
  symbol: string;
  value: number;
  usdEqual: number;
  supplyTotal?: number | null;
};

const FIAT_STABLECOIN_SYMBOLS = new Set(['USDC', 'EURC', 'AUDD']);

export function normalizeTokenAddress(address: string | null | undefined) {
  return (address ?? '').trim().toLowerCase();
}

function asToken(token: WalletTokenRef): WalletTokenRef {
  return {
    address: token.address,
    type: token.type,
    name: token.name,
    symbol: token.symbol,
  };
}

function putToken(
  byAddress: Map<string, WalletTokenRef>,
  token: WalletTokenRef,
) {
  const key = normalizeTokenAddress(token.address);
  if (!/^0x[a-f0-9]{40}$/.test(key)) return;
  const existing = byAddress.get(key);
  if (!existing) {
    byAddress.set(key, asToken(token));
    return;
  }
  byAddress.set(key, {
    address: existing.address,
    type: existing.type ?? token.type,
    name: existing.name || token.name,
    symbol: existing.symbol || token.symbol,
  });
}

/**
 * Tokens this space issued: catalogue rows tied to the space, the energy
 * community catalogue, the energy-credit contract, and holdings tagged to
 * the space. Catalogue stables and other spaces' tokens stay out.
 */
export function collectSpaceIssuedTokens(input: {
  catalogue: Array<WalletTokenRef & { spaceSlug?: string | null }>;
  spaceSlug: string;
  energyTokenAddress?: string | null;
  energyCommunityTokens?: WalletTokenRef[];
  heldByMember?: Array<WalletTokenRef & { spaceSlug?: string | null }>;
}): WalletTokenRef[] {
  const slug = input.spaceSlug.trim();
  const energyAddress = normalizeTokenAddress(input.energyTokenAddress);
  const byAddress = new Map<string, WalletTokenRef>();

  for (const token of input.catalogue) {
    const key = normalizeTokenAddress(token.address);
    if (token.spaceSlug === slug || (energyAddress && key === energyAddress)) {
      putToken(byAddress, token);
    }
  }
  for (const token of input.energyCommunityTokens ?? []) {
    putToken(byAddress, token);
  }
  for (const token of input.heldByMember ?? []) {
    if (token.spaceSlug === slug) putToken(byAddress, token);
  }
  if (energyAddress && !byAddress.has(energyAddress)) {
    putToken(byAddress, {
      address: input.energyTokenAddress ?? '',
      type: 'utility',
      name: '',
      symbol: '',
    });
  }

  return [...byAddress.values()];
}

export function groupIssuedTokensByType(
  tokens: WalletTokenRef[],
): Array<{ type: SpaceMemberTokenType; tokens: WalletTokenRef[] }> {
  return SPACE_MEMBER_TOKEN_TYPES.flatMap((type) => {
    const group = tokens.filter((token) => token.type === type);
    return group.length > 0 ? [{ type, tokens: group }] : [];
  });
}

/** Utility token of the space, plus the energy-credit contract when it differs. */
export function energyCreditTokens(
  tokens: WalletTokenRef[],
  energyTokenAddress?: string | null,
): WalletTokenRef[] {
  const energyAddress = normalizeTokenAddress(energyTokenAddress);
  return tokens.filter(
    (token) =>
      token.type === 'utility' ||
      (energyAddress !== '' &&
        normalizeTokenAddress(token.address) === energyAddress),
  );
}

export function tokensOfType(
  tokens: WalletTokenRef[],
  type: SpaceMemberTokenType,
): WalletTokenRef[] {
  return tokens.filter((token) => token.type === type);
}

export function holdingOf(
  holdings: WalletHolding[],
  address: string,
): WalletHolding | null {
  const key = normalizeTokenAddress(address);
  return (
    holdings.find(
      (holding) => normalizeTokenAddress(holding.address) === key,
    ) ?? null
  );
}

export function balanceOf(holdings: WalletHolding[], address: string): number {
  const holding = holdingOf(holdings, address);
  return holding && Number.isFinite(holding.value) ? holding.value : 0;
}

export function supplyOf(
  holdings: WalletHolding[],
  address: string,
): number | null {
  const total = holdingOf(holdings, address)?.supplyTotal;
  return total != null && Number.isFinite(total) && total > 0 ? total : null;
}

export function ownershipFigures(
  balance: number,
  supply: number | null,
): { owned: number; total: number | null; percent: number | null } {
  const owned = Number.isFinite(balance) ? balance : 0;
  const total = supply != null && supply > 0 ? supply : null;
  const percent = total != null ? (owned / total) * 100 : null;
  return { owned, total, percent };
}

/** Member stablecoins the existing add, send, and withdraw flows already move. */
export function fiatUsdTotal(holdings: WalletHolding[]): number {
  return holdings.reduce((sum, holding) => {
    if (!FIAT_STABLECOIN_SYMBOLS.has(holding.symbol.trim().toUpperCase())) {
      return sum;
    }
    return sum + (Number.isFinite(holding.usdEqual) ? holding.usdEqual : 0);
  }, 0);
}
