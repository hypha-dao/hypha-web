import { NextRequest, NextResponse } from 'next/server';
import { Person, schemaSignupPerson } from '@hypha-platform/core/client';
import {
  bindSignupWallet,
  findPrivySmartWalletAddress,
  saveSignupProfile,
  verifyPrivyAuthToken,
  WALLET_ADDRESS_CHANGE_ERROR,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';

export async function POST(request: NextRequest) {
  try {
    const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
    if (!authToken) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get request body
    const body = await request.json();
    const validationResult = schemaSignupPerson.safeParse(body);

    if (!validationResult.success) {
      const errors = validationResult.error.format();
      return NextResponse.json(
        { error: 'Validation failed', details: errors },
        { status: 400 },
      );
    }

    const verified = await verifyPrivyAuthToken(authToken);
    if (!verified.ok) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const validatedData = validationResult.data;

    // The stored address decides on-chain membership checks, so it must be a
    // wallet this account controls: the smart wallet Privy links to it.
    const linked = await findPrivySmartWalletAddress(verified.userId);
    if (!linked.ok) {
      return NextResponse.json(
        { error: 'wallet_lookup_failed' },
        { status: 503 },
      );
    }
    const wallet = bindSignupWallet({
      submitted: validatedData.address,
      linked: linked.address,
    });
    if (!wallet.ok) {
      return NextResponse.json({ error: wallet.error }, { status: 409 });
    }

    // Profile pages read `db` (the service connection). Writing through the
    // authenticated Neon role stored the row where that page could not see
    // it, and the SQL default for `sub` never ran there either.
    const newProfile = await saveSignupProfile(
      {
        ...(validatedData as Person),
        address: wallet.address,
        sub: verified.userId,
      },
      { db },
    );

    return NextResponse.json({ profile: newProfile }, { status: 201 });
  } catch (error) {
    console.error('Error creating profile:', error);

    return NextResponse.json(
      {
        error: profileCreateErrorMessage(error),
        details: error instanceof Error ? error.message : undefined,
      },
      { status: 400 },
    );
  }
}

function errorChainMessages(error: unknown): string[] {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;

  while (current && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error && current.message) {
      messages.push(current.message);
    } else if (typeof current === 'string' && current) {
      messages.push(current);
    }

    if (typeof current === 'object' && current && 'cause' in current) {
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }

  return messages;
}

function profileCreateErrorMessage(error: unknown): string {
  // Constraint names are matched server-side. Other cause text stays in the log.
  const combined = errorChainMessages(error).join('\n');

  if (combined.includes('people_slug_unique')) {
    return 'nickname_taken';
  }
  if (combined.includes('people_email_unique')) {
    return 'email_taken';
  }
  if (combined.includes('people_web3_address_lower_unique')) {
    return 'wallet_taken';
  }
  if (combined.includes(WALLET_ADDRESS_CHANGE_ERROR)) {
    return 'wallet_mismatch';
  }

  return 'profile_create_failed';
}
