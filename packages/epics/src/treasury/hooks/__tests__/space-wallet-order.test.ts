import { describe, expect, it } from 'vitest';
import { spaceRelevantAssetsFirst } from '../space-wallet-order';

describe('spaceRelevantAssetsFirst', () => {
  it('lists tokens issued by the space before the rest', () => {
    const ordered = spaceRelevantAssetsFirst(
      [
        { symbol: 'USDC', space: { slug: 'other' } },
        { symbol: 'FLY', space: { slug: 'hypha-flywheel' } },
        { symbol: 'ETH', space: null },
        { symbol: 'PART', space: { slug: 'Hypha-Flywheel' } },
      ],
      'hypha-flywheel',
    );
    expect(ordered.map((asset) => asset.symbol)).toEqual([
      'FLY',
      'PART',
      'USDC',
      'ETH',
    ]);
  });

  it('leaves the list alone when no space is open', () => {
    const assets = [{ symbol: 'USDC', space: { slug: 'other' } }];
    expect(spaceRelevantAssetsFirst(assets, undefined)).toEqual(assets);
  });
});
