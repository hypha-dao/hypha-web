import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  ensurePendingInvestorPurchase,
  requireSignedInPerson,
  SignedInPersonRequiredError,
} from '@hypha-platform/core/server';

import { extractBearerToken } from '@web/lib/bank-customers/authenticate-bank-customer-request';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });
  try {
    const person = await requireSignedInPerson(extractBearerToken(request), {
      db,
    });
    const purchase = await ensurePendingInvestorPurchase(
      { personId: person.id },
      { db },
    );
    return NextResponse.json(purchase, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    if (error instanceof SignedInPersonRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    console.error(
      'buy/purchase GET failed:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: 'Failed to load purchase' },
      { status: 500 },
    );
  }
}
