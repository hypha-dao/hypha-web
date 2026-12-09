import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getFrankfurterEurUsd: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', () => ({
  getFrankfurterEurUsd: mocks.getFrankfurterEurUsd,
}));

import { GET } from '../route';

describe('GET /api/v1/buy/eur-usd', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the ECB rate when Frankfurter succeeds', async () => {
    mocks.getFrankfurterEurUsd.mockResolvedValue({
      rate: 1.08,
      date: '2026-12-08',
    });
    const res = await GET();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      rate: 1.08,
      date: '2026-12-08',
    });
  });

  it('returns a null rate when the fetch fails', async () => {
    mocks.getFrankfurterEurUsd.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ rate: null, date: null });
  });
});
