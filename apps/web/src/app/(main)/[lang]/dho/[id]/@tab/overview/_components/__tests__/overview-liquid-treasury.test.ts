import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchOverviewLiquidTreasuryAssets,
  overviewLiquidTreasurySWRKey,
} from '../overview-liquid-treasury';

describe('overviewLiquidTreasurySWRKey', () => {
  it('keeps a dedicated key without bestEffort', () => {
    expect(overviewLiquidTreasurySWRKey('demo')).toEqual([
      '/api/v1/spaces/demo/assets',
      'overview-liquid-treasury',
    ]);
  });
});

describe('fetchOverviewLiquidTreasuryAssets', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws when the assets endpoint returns 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503 } as Response)),
    );
    await expect(
      fetchOverviewLiquidTreasuryAssets(
        '/api/v1/spaces/demo/assets',
        async () => null,
      ),
    ).rejects.toThrow('503');
  });
});
