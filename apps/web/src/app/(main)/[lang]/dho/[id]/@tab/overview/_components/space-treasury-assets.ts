export type SpaceTreasuryAsset = {
  symbol: string;
  value: number;
  usdEqual: number;
  address: string;
};

type SpaceTreasuryAssetInput = {
  symbol?: string;
  value?: number;
  usdEqual?: number;
  address?: string;
};

/**
 * Map the space assets API payload into overview cards.
 * Keep zero-balance rows — issued tokens often sit at 0 until funded, and the
 * treasury panel + holder graphs should still appear once a card exists.
 */
export function mapSpaceTreasuryAssets(
  assets: readonly SpaceTreasuryAssetInput[] | null | undefined,
): SpaceTreasuryAsset[] {
  return (assets ?? []).flatMap((asset) => {
    const symbol = asset.symbol?.trim();
    if (!symbol) return [];
    const value =
      typeof asset.value === 'number' && Number.isFinite(asset.value)
        ? asset.value
        : 0;
    const usdEqual =
      typeof asset.usdEqual === 'number' && Number.isFinite(asset.usdEqual)
        ? asset.usdEqual
        : 0;
    return [
      {
        symbol,
        value,
        usdEqual,
        address: asset.address ?? '',
      },
    ];
  });
}

/** How many holdings the overview pie and legend name. */
export const SPACE_TREASURY_DISTRIBUTION_LIMIT = 5;

/** Token rows shown inside the overview treasury card. */
export const SPACE_TREASURY_CARD_PREVIEW_LIMIT = 3;

/**
 * The largest holdings, in value order. Ties keep the original order.
 * Fewer than the limit returns every holding.
 */
export function topSpaceTreasuryAssets<T extends { value: number }>(
  assets: readonly T[],
  limit = SPACE_TREASURY_DISTRIBUTION_LIMIT,
): T[] {
  return assets
    .map((asset, index) => ({ asset, index }))
    .sort((left, right) => {
      const byValue = right.asset.value - left.asset.value;
      if (byValue !== 0) return byValue;
      return left.index - right.index;
    })
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.asset);
}

/**
 * Top holdings for the overview treasury card: positive balances only,
 * ranked by USD then token amount.
 */
export function topTreasuryCardPreview(
  assets: readonly SpaceTreasuryAsset[],
  limit = SPACE_TREASURY_CARD_PREVIEW_LIMIT,
): SpaceTreasuryAsset[] {
  return [...assets]
    .filter((asset) => asset.value > 0 || asset.usdEqual > 0)
    .sort((left, right) => {
      const byUsd = right.usdEqual - left.usdEqual;
      if (byUsd !== 0) return byUsd;
      return right.value - left.value;
    })
    .slice(0, Math.max(0, limit));
}

/** Pie share for overview distribution; equal slices when every balance is 0. */
export function spaceTreasuryDistributionShare(
  value: number,
  total: number,
  tokenCount: number,
): number {
  if (total > 0) return value / total;
  if (tokenCount <= 0) return 0;
  return 1 / tokenCount;
}
