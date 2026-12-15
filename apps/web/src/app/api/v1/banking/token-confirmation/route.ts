import {
  completeBankOnboarding,
  validateBankConfirmationToken,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/**
 * Public endpoint (#2288, #2903) — no Privy auth: the confirmation token itself is the
 * authorization (D4). Owner-agnostic — the token payload carries whether it's a space or a person.
 *
 * - `{ token }` (or `action: 'validate'`): checks the token, calls no Bridge API, claims nothing.
 *   Answers `needs_terms` (send the contact to Bridge's terms) or `already_done`.
 * - `{ action: 'complete', token, signedAgreementId }`: the contact came back from Bridge's terms
 *   page; creates the Bridge customer. Repeating it after success is harmless.
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const record =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const token = record.token;

  if (typeof token !== 'string' || !token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  }

  try {
    if (record.action === 'complete') {
      const signedAgreementId = record.signedAgreementId;
      if (
        typeof signedAgreementId !== 'string' ||
        signedAgreementId.length < 8 ||
        signedAgreementId.length > 100
      ) {
        return NextResponse.json(
          { error: 'Missing signedAgreementId' },
          { status: 400 },
        );
      }

      const result = await completeBankOnboarding(token, signedAgreementId, {
        db,
      });
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, reason: result.reason },
          { status: 400, headers: NO_STORE },
        );
      }
      return NextResponse.json(
        {
          ok: true,
          ownerType: result.ownerType,
          ownerLabel: result.ownerLabel,
        },
        { headers: NO_STORE },
      );
    }

    const result = await validateBankConfirmationToken(token, { db });
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, reason: result.reason },
        { status: 400, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      {
        ok: true,
        state: result.state,
        ownerType: result.ownerType,
        ownerLabel: result.ownerLabel,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error(
      'banking/token-confirmation POST failed:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: 'Failed to confirm bank email' },
      { status: 500 },
    );
  }
}
