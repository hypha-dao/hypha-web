import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  FRANKFURTER_EUR_USD_URL,
  getFrankfurterEurUsd,
  parseFrankfurterEurUsd,
} from '../frankfurter-client';

const originalFetch = globalThis.fetch;

describe('parseFrankfurterEurUsd', () => {
  it('reads a USD-per-EUR rate from a latest payload', () => {
    expect(
      parseFrankfurterEurUsd({
        amount: 1,
        base: 'EUR',
        date: '2026-12-08',
        rates: { USD: 1.08 },
      }),
    ).toEqual({ rate: 1.08, date: '2026-12-08' });
  });

  it('rejects a missing or non-positive USD rate', () => {
    expect(parseFrankfurterEurUsd(null)).toBeNull();
    expect(parseFrankfurterEurUsd({ rates: {} })).toBeNull();
    expect(parseFrankfurterEurUsd({ rates: { USD: 0 } })).toBeNull();
    expect(parseFrankfurterEurUsd({ rates: { USD: '1.08' } })).toBeNull();
  });
});

describe('getFrankfurterEurUsd', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns the parsed rate on success', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        date: '2026-12-08',
        rates: { USD: 1.08 },
      }),
    }) as unknown as typeof fetch;

    await expect(getFrankfurterEurUsd()).resolves.toEqual({
      rate: 1.08,
      date: '2026-12-08',
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      FRANKFURTER_EUR_USD_URL,
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('returns null when the request fails', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
    }) as unknown as typeof fetch;

    await expect(getFrankfurterEurUsd()).resolves.toBeNull();
  });

  it('returns null when fetch throws', async () => {
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error('network')) as unknown as typeof fetch;

    await expect(getFrankfurterEurUsd()).resolves.toBeNull();
  });
});
