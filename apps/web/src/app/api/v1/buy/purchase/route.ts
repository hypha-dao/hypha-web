import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  emptyPendingInvestorPurchase,
  ensurePendingInvestorPurchase,
  requireSignedInPerson,
  SignedInPersonRequiredError,
} from '@hypha-platform/core/server';

import { extractBearerToken } from '@web/lib/bank-customers/authenticate-bank-customer-request';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });
  let person;
  try {
    person = await requireSignedInPerson(extractBearerToken(request), {
      db,
    });
  } catch (error) {
    if (error instanceof SignedInPersonRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    console.error(
      'buy/purchase GET auth failed:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: 'Failed to load purchase' },
      { status: 500 },
    );
  }

  try {
    const purchase = await ensurePendingInvestorPurchase(
      { personId: person.id },
      { db },
    );
    return NextResponse.json(purchase, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    // Preview DBs may not have 0116 (table or intended_eur_usd_rate). Treat as
    // no existing purchase so the checkout still renders.
    console.error(
      'buy/purchase GET: treating a database error as no existing purchase:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(emptyPendingInvestorPurchase(person.id), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
}
