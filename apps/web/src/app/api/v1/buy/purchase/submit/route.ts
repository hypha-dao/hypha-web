import { after, NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  ensurePendingInvestorPurchase,
  getFrankfurterEurUsd,
  parseInvestorIntent,
  requireSignedInPerson,
  resolveInvestorWalletAddress,
  SignedInPersonRequiredError,
  submitInvestorPurchase,
  verifyPrivyAuthToken,
} from '@hypha-platform/core/server';
import { notifyInvestorTransferSubmitted } from '@hypha-platform/notifications/server';

import { extractBearerToken } from '@web/lib/bank-customers/authenticate-bank-customer-request';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });
  const token = extractBearerToken(request);
  try {
    const person = await requireSignedInPerson(token, { db });
    const auth = await verifyPrivyAuthToken(token ?? '');
    if (!auth.ok) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const existing = await ensurePendingInvestorPurchase(
      { personId: person.id },
      { db },
    );
    const walletAddress = await resolveInvestorWalletAddress({
      person,
      privyUserId: auth.userId,
    });
    if (!walletAddress) {
      return NextResponse.json(
        { error: 'Your account needs a wallet.' },
        { status: 422 },
      );
    }

    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    const draft = parseInvestorIntent(body);
    if (!draft) {
      return NextResponse.json({ error: 'Enter an amount.' }, { status: 400 });
    }
    const fx = draft.currency === 'eur' ? await getFrankfurterEurUsd() : null;
    const intent = parseInvestorIntent(body, { eurUsdRate: fx?.rate }) ?? draft;

    const firstSubmit = existing.submittedAt == null;
    const purchase = await submitInvestorPurchase(
      {
        personId: person.id,
        walletAddress,
        intendedAmount: intent.amount,
        intendedCurrency: intent.currency,
        intendedHyphaAmount: intent.hyphaAmount,
        intendedEurUsdRate: intent.eurUsdRate,
      },
      { db },
    );

    const transferReference = purchase.transferReference;
    if (firstSubmit && transferReference) {
      // Confirmation mail is best-effort. after() keeps the isolate alive
      // without delaying the response for OneSignal.
      after(() =>
        notifyInvestorTransferSubmitted({
          slug: person.slug,
          email: person.email ?? null,
          transferReference,
        }).catch((error) => {
          console.error(
            'buy/purchase submit notify failed:',
            error instanceof Error ? error.message : error,
          );
        }),
      );
    }

    return NextResponse.json(purchase);
  } catch (error) {
    if (error instanceof SignedInPersonRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    console.error(
      'buy/purchase submit failed:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: 'Failed to record transfer' },
      { status: 500 },
    );
  }
}
