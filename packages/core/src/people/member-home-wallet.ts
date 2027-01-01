/**
 * The rows of "My wallet" on Home: the liquid assets the space overview lists
 * (USDC, EURC, ETH) and HYPHA, read from the wallet the Wallet page shows.
 */
import { TOKENS } from '../common/web3/tokens';
import { LIQUID_TREASURY_SYMBOLS } from '../space/overview-ops';

/** The liquid treasury symbols of the space overview, then HYPHA. */
export const MEMBER_HOME_WALLET_SYMBOLS = [
  ...LIQUID_TREASURY_SYMBOLS,
  'HYPHA',
] as const;

export type MemberHomeWalletSymbol =
  (typeof MEMBER_HOME_WALLET_SYMBOLS)[number];

/**
 * The catalogue token behind each row. The wallet holds ETH as WETH (the
 * catalogue names it "Ethereum"), so the ETH row reads that token.
 */
const CATALOGUE_SYMBOL: Record<MemberHomeWalletSymbol, string> = {
  USDC: 'USDC',
  EURC: 'EURC',
  ETH: 'WETH',
  HYPHA: 'HYPHA',
};

function catalogueToken(symbol: MemberHomeWalletSymbol) {
  return TOKENS.find((token) => token.symbol === CATALOGUE_SYMBOL[symbol]);
}

/** What the wallet's assets response says about one token. */
export type MemberHomeWalletAsset = {
  address?: string | null;
  value?: number | null;
  /** Price of one token. Not above zero: the wallet has no price for it. */
  tokenPrice?: number | null;
  usdEqual?: number | null;
};

export type MemberHomeWalletRow = {
  symbol: MemberHomeWalletSymbol;
  icon: string;
  /** The balance; zero when the wallet does not hold the token. */
  value: number;
  /**
   * What the balance is worth in USD, as the wallet priced it. Null when
   * there is a balance and no price for it: the value is not known, which is
   * not the same as zero.
   */
  usdEqual: number | null;
};

function amount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/**
 * Always USDC, EURC, ETH and HYPHA, in that order, zero when not held. A row
 * is matched by the token's contract address, never by its symbol: a space
 * token may carry any symbol, the catalogue address cannot be copied.
 */
export function memberHomeWalletRows(
  assets: readonly MemberHomeWalletAsset[] | null | undefined,
): MemberHomeWalletRow[] {
  const byAddress = new Map<string, MemberHomeWalletAsset>();
  for (const asset of assets ?? []) {
    const address = asset?.address?.trim().toLowerCase();
    if (address && !byAddress.has(address)) byAddress.set(address, asset);
  }
  return MEMBER_HOME_WALLET_SYMBOLS.map((symbol) => {
    const token = catalogueToken(symbol);
    const asset = token
      ? byAddress.get(token.address.toLowerCase())
      : undefined;
    const value = amount(asset?.value);
    const priced = amount(asset?.tokenPrice) > 0;
    return {
      symbol,
      icon: token?.icon ?? '/placeholder/token-icon.svg',
      value,
      usdEqual: value === 0 ? 0 : priced ? amount(asset?.usdEqual) : null,
    };
  });
}

/** The rows' worth in USD. A row with no price adds nothing. */
export function memberHomeWalletTotalUsd(
  rows: readonly MemberHomeWalletRow[],
): number {
  return rows.reduce((sum, row) => sum + (row.usdEqual ?? 0), 0);
}

/** The held tokens the wallet could not price, so the total leaves them out. */
export function memberHomeWalletUnpriced(
  rows: readonly MemberHomeWalletRow[],
): MemberHomeWalletSymbol[] {
  return rows.filter((row) => row.usdEqual === null).map((row) => row.symbol);
}

/** True when the wallet holds none of the four. */
export function isMemberHomeWalletEmpty(
  rows: readonly MemberHomeWalletRow[],
): boolean {
  return rows.every((row) => row.value <= 0);
}

/** A person has a wallet when their profile carries an EVM address. */
export function hasMemberHomeWallet(address: unknown): boolean {
  return typeof address === 'string' && /^0x[a-fA-F0-9]{40}$/.test(address);
}
