import { NextResponse } from 'next/server';
import { getFrankfurterEurUsd } from '@hypha-platform/core/server';

/** ECB EUR/USD via Frankfurter. Cached a few hours when the rate is present. */
export const revalidate = 14_400;

export async function GET() {
  const quote = await getFrankfurterEurUsd();
  if (!quote) {
    return NextResponse.json(
      { rate: null, date: null },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return NextResponse.json(
    { rate: quote.rate, date: quote.date },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=14400, stale-while-revalidate=86400',
      },
    },
  );
}
