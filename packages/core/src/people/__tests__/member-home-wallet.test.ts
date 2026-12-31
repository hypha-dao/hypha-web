import { describe, expect, it } from 'vitest';

import {
  HYPHA_PRICE_USD,
  HYPHA_TOKEN_ADDRESS,
  TOKENS,
} from '../../common/web3/tokens';
import { LIQUID_TREASURY_SYMBOLS } from '../../space/overview-ops';
import {
  MEMBER_HOME_WALLET_SYMBOLS,
  hasMemberHomeWallet,
  isMemberHomeWalletEmpty,
  memberHomeWalletRows,
  memberHomeWalletTotalUsd,
  memberHomeWalletUnpriced,
} from '../member-home-wallet';

const addressOf = (symbol: string) =>
  TOKENS.find((token) => token.symbol === symbol)!.address;

const USDC = addressOf('USDC');
const EURC = addressOf('EURC');
const WETH = addressOf('WETH');

/** A row of the wallet's assets response, as the API prices it. */
const asset = (address: string, value: number, tokenPrice: number) => ({
  address,
  value,
  tokenPrice,
  usdEqual: value * tokenPrice,
});

describe('memberHomeWalletRows', () => {
  it('lists the liquid assets of the space overview, then HYPHA', () => {
    expect(MEMBER_HOME_WALLET_SYMBOLS).toEqual([
      ...LIQUID_TREASURY_SYMBOLS,
      'HYPHA',
    ]);
    expect(MEMBER_HOME_WALLET_SYMBOLS).toEqual([
      'USDC',
      'EURC',
      'ETH',
      'HYPHA',
    ]);
  });

  it('always returns the four rows, in order, zero when the wallet holds none', () => {
    for (const assets of [undefined, null, []]) {
      expect(memberHomeWalletRows(assets)).toEqual([
        {
          symbol: 'USDC',
          icon: '/placeholder/usdc-icon.svg',
          value: 0,
          usdEqual: 0,
        },
        {
          symbol: 'EURC',
          icon: '/placeholder/eurc-icon.svg',
          value: 0,
          usdEqual: 0,
        },
        { symbol: 'ETH', icon: '/placeholder/eth.svg', value: 0, usdEqual: 0 },
        {
          symbol: 'HYPHA',
          icon: '/placeholder/hypha-token-icon.svg',
          value: 0,
          usdEqual: 0,
        },
      ]);
    }
  });

  it('reads each balance and what the wallet says it is worth', () => {
    const rows = memberHomeWalletRows([
      // The API sorts by value, not in this order.
      asset(HYPHA_TOKEN_ADDRESS, 1000, HYPHA_PRICE_USD),
      asset(WETH, 0.5, 3000),
      asset(USDC, 120.5, 1),
      asset(EURC, 40, 1.08),
    ]);
    expect(rows.map((row) => [row.symbol, row.value, row.usdEqual])).toEqual([
      ['USDC', 120.5, 120.5],
      ['EURC', 40, 40 * 1.08],
      ['ETH', 0.5, 1500],
      ['HYPHA', 1000, 250],
    ]);
  });

  it('prices HYPHA with the price the wallet response carries, the fixed contract rate', () => {
    const [, , , hypha] = memberHomeWalletRows([
      asset(HYPHA_TOKEN_ADDRESS, 400, HYPHA_PRICE_USD),
    ]);
    expect(HYPHA_PRICE_USD).toBe(0.25);
    expect(hypha).toMatchObject({ symbol: 'HYPHA', value: 400, usdEqual: 100 });
  });

  it('takes ETH from the wrapped ETH the wallet holds', () => {
    const [, , eth] = memberHomeWalletRows([asset(WETH, 2, 3000)]);
    expect(eth).toMatchObject({ symbol: 'ETH', value: 2, usdEqual: 6000 });
  });

  it('matches by contract address, whatever the case, never by symbol', () => {
    const rows = memberHomeWalletRows([
      // A space token that calls itself USDC and HYPHA.
      Object.assign(
        asset('0x1111111111111111111111111111111111111111', 999, 1),
        { symbol: 'USDC' },
      ),
      Object.assign(
        asset('0x2222222222222222222222222222222222222222', 999, 1),
        { symbol: 'HYPHA' },
      ),
      asset(USDC.toLowerCase(), 5, 1),
      asset(HYPHA_TOKEN_ADDRESS.toUpperCase().replace('0X', '0x'), 8, 0.25),
    ]);
    expect(rows.map((row) => row.value)).toEqual([5, 0, 0, 8]);
  });

  it('keeps the balance and gives no worth when the wallet has no price for it', () => {
    const rows = memberHomeWalletRows([
      { address: WETH, value: 0.5, tokenPrice: 0, usdEqual: 0 },
      { address: HYPHA_TOKEN_ADDRESS, value: 10 },
      { address: USDC, value: 3, tokenPrice: Number.NaN, usdEqual: 3 },
      asset(EURC, 2, 1.08),
    ]);
    expect(rows.map((row) => [row.symbol, row.value, row.usdEqual])).toEqual([
      ['USDC', 3, null],
      ['EURC', 2, 2 * 1.08],
      ['ETH', 0.5, null],
      ['HYPHA', 10, null],
    ]);
    expect(memberHomeWalletUnpriced(rows)).toEqual(['USDC', 'ETH', 'HYPHA']);
    // The total counts only what has a price.
    expect(memberHomeWalletTotalUsd(rows)).toBeCloseTo(2.16);
  });

  it('counts a zero balance as worth zero, price or no price', () => {
    const rows = memberHomeWalletRows([
      { address: USDC, value: 0, tokenPrice: 0, usdEqual: 0 },
    ]);
    expect(rows[0]).toMatchObject({ value: 0, usdEqual: 0 });
    expect(memberHomeWalletUnpriced(rows)).toEqual([]);
  });

  it('reads an unreadable or negative amount as zero', () => {
    const rows = memberHomeWalletRows([
      { address: USDC, value: Number.NaN, tokenPrice: 1, usdEqual: 5 },
      { address: EURC, value: -3, tokenPrice: 1, usdEqual: -3 },
      { address: WETH, value: null, tokenPrice: 3000, usdEqual: null },
      { address: null, value: 9, tokenPrice: 1, usdEqual: 9 },
      { value: 9, tokenPrice: 1, usdEqual: 9 },
    ]);
    expect(rows.map((row) => [row.value, row.usdEqual])).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
  });

  it('takes the first row when the response repeats a token', () => {
    const rows = memberHomeWalletRows([
      asset(USDC, 7, 1),
      asset(USDC.toLowerCase(), 70, 1),
    ]);
    expect(rows[0]?.value).toBe(7);
  });
});

describe('memberHomeWalletTotalUsd', () => {
  it('sums the four rows, HYPHA included', () => {
    const rows = memberHomeWalletRows([
      asset(USDC, 100, 1),
      asset(WETH, 0.1, 3000),
      asset(HYPHA_TOKEN_ADDRESS, 1000, HYPHA_PRICE_USD),
      // Not one of the four: not counted.
      asset('0x3333333333333333333333333333333333333333', 50, 2),
    ]);
    expect(memberHomeWalletTotalUsd(rows)).toBe(100 + 300 + 250);
  });

  it('is zero for an empty wallet', () => {
    expect(memberHomeWalletTotalUsd(memberHomeWalletRows([]))).toBe(0);
  });
});

describe('isMemberHomeWalletEmpty', () => {
  it('is true only when none of the four is held', () => {
    expect(isMemberHomeWalletEmpty(memberHomeWalletRows([]))).toBe(true);
    expect(
      isMemberHomeWalletEmpty(
        memberHomeWalletRows([
          asset('0x3333333333333333333333333333333333333333', 50, 2),
        ]),
      ),
    ).toBe(true);
    expect(
      isMemberHomeWalletEmpty(
        memberHomeWalletRows([asset(HYPHA_TOKEN_ADDRESS, 0.5, 0.25)]),
      ),
    ).toBe(false);
    // Held but not priced is still held.
    expect(
      isMemberHomeWalletEmpty(
        memberHomeWalletRows([{ address: WETH, value: 1, tokenPrice: 0 }]),
      ),
    ).toBe(false);
  });
});

describe('hasMemberHomeWallet', () => {
  it('needs an EVM address on the profile', () => {
    expect(hasMemberHomeWallet(USDC)).toBe(true);
    expect(hasMemberHomeWallet(USDC.toLowerCase())).toBe(true);
    for (const value of [null, undefined, '', '0x', '0x123', 'vlad', 42, {}]) {
      expect(hasMemberHomeWallet(value)).toBe(false);
    }
  });
});
