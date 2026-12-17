import { mapSpaceTreasuryAssets } from './space-treasury-assets';

export function overviewLiquidTreasurySWRKey(spaceSlug: string) {
  return [
    `/api/v1/spaces/${spaceSlug}/assets`,
    'overview-liquid-treasury',
  ] as const;
}

export async function fetchOverviewLiquidTreasuryAssets(
  endpoint: string,
  getAccessToken: () => Promise<string | null>,
) {
  const token = await getAccessToken();
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(endpoint, { headers });
  if (!response.ok) {
    throw new Error(`Failed to load treasury: ${response.status}`);
  }
  const body = (await response.json()) as {
    assets?: {
      symbol?: string;
      value?: number;
      usdEqual?: number;
      address?: string;
    }[];
  };
  return { assets: mapSpaceTreasuryAssets(body.assets) };
}
