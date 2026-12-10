import 'server-only';

export const FRANKFURTER_EUR_USD_URL =
  'https://api.frankfurter.app/latest?from=EUR&to=USD';

/** Cache ECB reference rates for a few hours. */
export const FRANKFURTER_REVALIDATE_SECONDS = 4 * 60 * 60;

/** Bound so a hung FX response cannot stall submit or the quote route. */
export const FRANKFURTER_TIMEOUT_MS = 4_000;

export type EurUsdQuote = {
  rate: number;
  date: string | null;
};

/**
 * Frankfurter `latest?from=EUR&to=USD` body. Returns null when the payload
 * cannot be used as a USD-per-EUR rate.
 */
export function parseFrankfurterEurUsd(data: unknown): EurUsdQuote | null {
  if (data == null || typeof data !== 'object') return null;
  const record = data as { rates?: { USD?: unknown }; date?: unknown };
  const rate = record.rates?.USD;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  const date = typeof record.date === 'string' ? record.date : null;
  return { rate, date };
}

/**
 * USD value of 1 EUR from Frankfurter (ECB reference rates, no key).
 * Never throws — callers fall back when this returns null.
 */
export async function getFrankfurterEurUsd(): Promise<EurUsdQuote | null> {
  try {
    const response = await fetch(FRANKFURTER_EUR_USD_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FRANKFURTER_TIMEOUT_MS),
      next: { revalidate: FRANKFURTER_REVALIDATE_SECONDS },
    } as RequestInit);
    if (!response.ok) return null;
    return parseFrankfurterEurUsd(await response.json());
  } catch {
    return null;
  }
}
