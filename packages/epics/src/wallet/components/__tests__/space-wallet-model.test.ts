import { describe, expect, it } from 'vitest';
import { TOKENS } from '@hypha-platform/core/client';
import {
  balanceOf,
  collectSpaceIssuedTokens,
  communityPriceEurosPerKwh,
  energyCreditTokens,
  fiatUsdTotal,
  basePaymentQr,
  formatTokenAmount,
  groupIssuedTokensByType,
  isFiatStablecoinAddress,
  ownershipFigures,
  tokensOfType,
} from '../space-wallet-model';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const EURC = '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42';
const AUDD = '0x449B3317a6d1efb1Bc3ba0700C9EaA4FFFf4Ae65';

const UTILITY = '0x1111111111111111111111111111111111111111';
const OWNERSHIP = '0x2222222222222222222222222222222222222222';
const IMPACT = '0x3333333333333333333333333333333333333333';
const CREDITS = '0x4444444444444444444444444444444444444444';
const OTHER_SPACE = '0x5555555555555555555555555555555555555555';
const ENERGY = '0x6666666666666666666666666666666666666666';

describe('collectSpaceIssuedTokens', () => {
  it('keeps tokens this space issued and drops other spaces and stables', () => {
    const issued = collectSpaceIssuedTokens({
      spaceSlug: 'rue-verte',
      catalogue: [
        {
          address: UTILITY,
          type: 'utility',
          name: 'Energy',
          symbol: 'NRG',
          spaceSlug: 'rue-verte',
        },
        {
          address: OTHER_SPACE,
          type: 'utility',
          name: 'Other',
          symbol: 'OTH',
          spaceSlug: 'other',
        },
        {
          address: USDC,
          type: null,
          name: 'USDC',
          symbol: 'USDC',
          spaceSlug: null,
        },
      ],
      energyCommunityTokens: [
        {
          address: OWNERSHIP,
          type: 'ownership',
          name: 'Roof',
          symbol: 'ROOF',
        },
      ],
    });

    expect(issued.map((token) => token.symbol)).toEqual(['NRG', 'ROOF']);
  });

  it('includes the energy-credit contract even when the catalogue has no space', () => {
    const issued = collectSpaceIssuedTokens({
      spaceSlug: 'rue-verte',
      energyTokenAddress: ENERGY,
      catalogue: [
        {
          address: ENERGY,
          type: 'credits',
          name: 'Community Energy Credit',
          symbol: 'NRG',
          spaceSlug: null,
        },
      ],
    });

    expect(issued).toEqual([
      {
        address: ENERGY,
        type: 'credits',
        name: 'Community Energy Credit',
        symbol: 'NRG',
      },
    ]);
  });
});

describe('groupIssuedTokensByType', () => {
  it('follows the token-type order and hides types with none', () => {
    const groups = groupIssuedTokensByType([
      {
        address: IMPACT,
        type: 'impact',
        name: 'Impact',
        symbol: 'IMP',
      },
      {
        address: UTILITY,
        type: 'utility',
        name: 'Access',
        symbol: 'ACC',
      },
      {
        address: CREDITS,
        type: 'credits',
        name: 'Cash',
        symbol: 'CASH',
      },
      {
        address: '0x7777777777777777777777777777777777777777',
        type: 'liquid',
        name: 'Ignored',
        symbol: 'IGN',
      },
    ]);

    expect(groups.map((group) => group.type)).toEqual([
      'utility',
      'impact',
      'credits',
    ]);
    expect(groups.every((group) => group.tokens.length > 0)).toBe(true);
  });
});

describe('energyCreditTokens', () => {
  it('uses the utility token and the energy-credit contract once', () => {
    const tokens = [
      {
        address: UTILITY,
        type: 'utility',
        name: 'Access',
        symbol: 'ACC',
      },
      {
        address: ENERGY,
        type: 'credits',
        name: 'Energy',
        symbol: 'NRG',
      },
      {
        address: OWNERSHIP,
        type: 'ownership',
        name: 'Roof',
        symbol: 'ROOF',
      },
    ];

    expect(
      energyCreditTokens(tokens, ENERGY).map((token) => token.symbol),
    ).toEqual(['ACC', 'NRG']);
    expect(energyCreditTokens(tokens).map((token) => token.symbol)).toEqual([
      'ACC',
    ]);
    expect(
      tokensOfType(tokens, 'ownership').map((token) => token.symbol),
    ).toEqual(['ROOF']);
    expect(tokensOfType(tokens, 'impact')).toEqual([]);
  });
});

describe('balances', () => {
  it('reads a holding by address and ignores a missing one', () => {
    expect(
      balanceOf(
        [{ address: UTILITY, symbol: 'ACC', value: 12.5, usdEqual: 0 }],
        UTILITY.toLowerCase(),
      ),
    ).toBe(12.5);
    expect(balanceOf([], UTILITY)).toBe(0);
  });

  it('sums only catalogue stablecoin contracts', () => {
    expect(
      fiatUsdTotal([
        { address: USDC, symbol: 'USDC', value: 10, usdEqual: 10 },
        { address: EURC, symbol: 'EURC', value: 4, usdEqual: 4.4 },
        { address: AUDD, symbol: 'AUDD', value: 1, usdEqual: Number.NaN },
        {
          address: UTILITY,
          symbol: 'USDC',
          value: 50,
          usdEqual: 50,
        },
        { symbol: 'EURC', value: 4, usdEqual: 4 },
        { address: OWNERSHIP, symbol: 'HYPHA', value: 100, usdEqual: 25 },
      ]),
    ).toBe(14.4);
  });

  it('builds a Base payment QR for the treasury', () => {
    expect(
      basePaymentQr({
        treasury: USDC,
        token: EURC,
        amount: '18.40',
      }),
    ).toBe(`ethereum:${EURC}@8453/transfer?address=${USDC}&uint256=18400000`);
    expect(basePaymentQr({ treasury: USDC })).toBe(`ethereum:${USDC}@8453`);
    expect(
      basePaymentQr({
        treasury: '0x0000000000000000000000000000000000000000',
      }),
    ).toBeNull();
    expect(basePaymentQr({ treasury: 'not-an-address' })).toBeNull();
  });

  it('keeps small token amounts visible and ordinary amounts short', () => {
    expect(formatTokenAmount(0.001, 'en')).toBe('0.001');
    expect(formatTokenAmount(12.5, 'en')).toBe('12.5');
    expect(formatTokenAmount(12, 'en')).toBe('12');
  });

  it('reads a usable community price and rejects a missing or absurd one', () => {
    expect(
      communityPriceEurosPerKwh([
        { active: false, basePricePerKwh: '40' },
        { active: true, basePricePerKwh: '10' },
      ]),
    ).toBe(0.1);
    expect(communityPriceEurosPerKwh([])).toBeNull();
    expect(
      communityPriceEurosPerKwh([{ active: false, basePricePerKwh: '40' }]),
    ).toBeNull();
    expect(
      communityPriceEurosPerKwh([{ active: true, basePricePerKwh: '0' }]),
    ).toBeNull();
    expect(
      communityPriceEurosPerKwh([
        { active: true, basePricePerKwh: '999999999' },
      ]),
    ).toBeNull();
  });

  it('recognises the stablecoins the funds card can move', () => {
    const catalogue = TOKENS.filter((token) =>
      ['USDC', 'EURC', 'AUDD'].includes(token.symbol),
    ).map((token) => token.address);
    expect(catalogue.map((address) => address.toLowerCase()).sort()).toEqual(
      [USDC, EURC, AUDD].map((address) => address.toLowerCase()).sort(),
    );
    expect(isFiatStablecoinAddress(USDC)).toBe(true);
    expect(isFiatStablecoinAddress(UTILITY)).toBe(false);
  });

  it('turns an ownership balance into a share of supply', () => {
    expect(ownershipFigures(25, 1000)).toEqual({
      owned: 25,
      total: 1000,
      percent: 2.5,
    });
    expect(ownershipFigures(25, null)).toEqual({
      owned: 25,
      total: null,
      percent: null,
    });
  });
});
