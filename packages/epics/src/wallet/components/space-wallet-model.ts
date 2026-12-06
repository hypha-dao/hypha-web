/**
 * What the space wallet shows.
 *
 * Savings is the gap between a public energy tariff and this space's price.
 * The space price is `basePricePerKwh` (euro cents). No public tariff is
 * available here, so the view shows the card and does not invent the gap.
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

/**
 * Catalogue contracts for USDC, EURC, and AUDD (`TOKENS` in core).
 * A same-ticker token at another address is not member funds.
 */
const FIAT_STABLECOIN_ADDRESSES = new Set([
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42',
  '0x449b3317a6d1efb1bc3ba0700c9eaa4ffff4ae65',
]);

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

export function isFiatStablecoinAddress(address: string | null | undefined) {
  return FIAT_STABLECOIN_ADDRESSES.has(normalizeTokenAddress(address));
}

/** Member stablecoins the existing add, send, and withdraw flows already move. */
export function fiatUsdTotal(holdings: WalletHolding[]): number {
  return holdings.reduce((sum, holding) => {
    if (!isFiatStablecoinAddress(holding.address)) {
      return sum;
    }
    return sum + (Number.isFinite(holding.usdEqual) ? holding.usdEqual : 0);
  }, 0);
}

/** Readable token amounts. Small positives keep enough digits to stay nonzero. */
export function formatTokenAmount(value: number, locale: string) {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) {
    return new Intl.NumberFormat(locale, {
      maximumSignificantDigits: 4,
    }).format(value);
  }
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}

const BASE_CHAIN_ID = 8453;
const STABLECOIN_DECIMALS = 6;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** Base payment QR: a token transfer when the amount is known, otherwise the treasury. */
export function basePaymentQr({
  treasury,
  token,
  amount,
}: {
  treasury: string | null | undefined;
  token?: string | null;
  amount?: string | null;
}): string | null {
  const to = (treasury ?? '').trim();
  if (!isAddress(to) || to.toLowerCase() === ZERO_ADDRESS) return null;
  const tokenAddress = (token ?? '').trim();
  const units = stablecoinUnits(amount);
  if (isAddress(tokenAddress) && units != null && units > 0n) {
    return `ethereum:${tokenAddress}@${BASE_CHAIN_ID}/transfer?address=${to}&uint256=${units.toString()}`;
  }
  return `ethereum:${to}@${BASE_CHAIN_ID}`;
}

function isAddress(value: string) {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function stablecoinUnits(amount: string | null | undefined): bigint | null {
  const value = (amount ?? '').trim();
  if (!/^\d+(\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(`${whole}${fraction.padEnd(STABLECOIN_DECIMALS, '0')}`);
}

const MAX_COMMUNITY_PRICE_CENTS = 10_000;

/** Euros per kWh from the active source, or null when the price is unusable. */
export function communityPriceEurosPerKwh(
  sources:
    | Array<{ active?: boolean; basePricePerKwh?: string | null }>
    | null
    | undefined,
): number | null {
  if (!sources || sources.length === 0) return null;
  const source = sources.find((entry) => entry.active);
  if (!source) return null;
  const cents = Number(source?.basePricePerKwh);
  if (
    !Number.isFinite(cents) ||
    cents <= 0 ||
    cents > MAX_COMMUNITY_PRICE_CENTS
  ) {
    return null;
  }
  return cents / 100;
}
