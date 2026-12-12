import {
  BankOnboardingError,
  requestPersonalBankVerificationLink,
  schemaRequestVerificationLink,
  connectionFor,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

import { authenticatePersonalBankCustomerRequest } from '@web/lib/bank-customers/authenticate-personal-bank-customer-request';

type Params = { personSlug: string };

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { personSlug } = await params;

  const authResult = await authenticatePersonalBankCustomerRequest(
    request,
    personSlug,
  );
  if (!authResult.ok) {
    return authResult.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = schemaRequestVerificationLink.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.format() },
      { status: 400 },
    );
  }

  try {
    const result = await requestPersonalBankVerificationLink(
      {
        personSlug,
        authToken: authResult.authToken,
        kind: parsed.data.kind,
        lang: parsed.data.lang,
      },
      { db: connectionFor({ actor: { kind: 'service', name: 'banking' } }) },
    );

    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    if (error instanceof BankOnboardingError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }

    console.error(
      'people/banking/verification-link POST failed:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: 'Failed to request verification link' },
      { status: 500 },
    );
  }
}
