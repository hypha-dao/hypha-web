import { describe, expect, it } from 'vitest';

import {
  mapSpaceTreasuryAssets,
  spaceTreasuryDistributionShare,
  topSpaceTreasuryAssets,
  topTreasuryCardPreview,
} from '../space-treasury-assets';

describe('mapSpaceTreasuryAssets', () => {
  it('keeps zero-balance tokens so the treasury panel can render', () => {
    expect(
      mapSpaceTreasuryAssets([
        {
          symbol: 'HUMAILLL',
          value: 0,
          usdEqual: 0,
          address: '0xabc',
        },
        { symbol: '  ', value: 1 },
        { value: 5 },
      ]),
    ).toEqual([
      {
        symbol: 'HUMAILLL',
        value: 0,
        usdEqual: 0,
        address: '0xabc',
      },
    ]);
  });
});

describe('topSpaceTreasuryAssets', () => {
  it('keeps the five largest holdings and drops the rest', () => {
    const assets = [
      { symbol: 'SMALL', value: 1 },
      { symbol: 'BIG', value: 55 },
      { symbol: 'MID', value: 14 },
      { symbol: 'ZERO', value: 0 },
      { symbol: 'NEXT', value: 13 },
      { symbol: 'ALSO', value: 13 },
      { symbol: 'SIXTH', value: 6 },
    ];
    expect(topSpaceTreasuryAssets(assets).map((asset) => asset.symbol)).toEqual(
      ['BIG', 'MID', 'NEXT', 'ALSO', 'SIXTH'],
    );
  });

  it('keeps a tie in the original order', () => {
    expect(
      topSpaceTreasuryAssets(
        [
          { symbol: 'A', value: 0 },
          { symbol: 'B', value: 0 },
        ],
        5,
      ).map((asset) => asset.symbol),
    ).toEqual(['A', 'B']);
  });
});

describe('topTreasuryCardPreview', () => {
  it('returns up to three positive holdings ranked by USD', () => {
    expect(
      topTreasuryCardPreview([
        { symbol: 'DUST', value: 0, usdEqual: 0, address: '0x0' },
        { symbol: 'ETH', value: 1.2, usdEqual: 4000, address: '0x1' },
        { symbol: 'USDC', value: 800, usdEqual: 800, address: '0x2' },
        { symbol: 'HYPHA', value: 10000, usdEqual: 1200, address: '0x3' },
        { symbol: 'EXTRA', value: 50, usdEqual: 50, address: '0x4' },
      ]).map((asset) => asset.symbol),
    ).toEqual(['ETH', 'HYPHA', 'USDC']);
  });

  it('returns an empty list when nothing has a balance', () => {
    expect(
      topTreasuryCardPreview([
        { symbol: 'ZERO', value: 0, usdEqual: 0, address: '0x0' },
      ]),
    ).toEqual([]);
  });
});

describe('spaceTreasuryDistributionShare', () => {
  it('splits evenly when every balance is zero', () => {
    expect(spaceTreasuryDistributionShare(0, 0, 2)).toBe(0.5);
  });

  it('uses balance share when the total is positive', () => {
    expect(spaceTreasuryDistributionShare(25, 100, 2)).toBe(0.25);
  });
});
