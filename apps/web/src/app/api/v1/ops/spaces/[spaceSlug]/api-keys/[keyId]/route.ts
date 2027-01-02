import { NextRequest, NextResponse } from 'next/server';
import {
  findSpaceShellBySlug,
  revokeSpaceApiKey,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';

import { authorizeSpaceApiKeyOps } from '../_lib/authorize-ops';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { spaceSlug: string; keyId: string };

/** Revoke a key. Idempotent: revoking an already-revoked key returns 404. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const denied = authorizeSpaceApiKeyOps(request);
  if (denied) return denied;

  const { spaceSlug, keyId } = await params;
  // Match the whole segment: `parseInt` would read "1junk" as 1 and revoke a
  // key the caller never named.
  const id = /^[1-9]\d*$/.test(keyId) ? Number(keyId) : Number.NaN;
  if (!Number.isSafeInteger(id)) {
    return NextResponse.json({ error: 'Invalid key id' }, { status: 400 });
  }

  try {
    const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
    if (!space) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }

    const revoked = await revokeSpaceApiKey({ id, spaceId: space.id }, { db });
    if (!revoked) {
      return NextResponse.json(
        { error: 'No active key with that id for this space' },
        { status: 404 },
      );
    }

    return NextResponse.json({ revoked: true, id });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Failed to revoke space API key:', {
      spaceSlug,
      keyId,
      message,
    });
    return NextResponse.json(
      { error: 'Failed to revoke space API key' },
      { status: 500 },
    );
  }
}
