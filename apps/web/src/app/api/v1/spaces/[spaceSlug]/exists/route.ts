import {
  checkSpaceSlugExists,
  isSlugTakenBeyondHypha,
  verifyPrivyAuthToken,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { NextRequest, NextResponse } from 'next/server';

/** Who asks, when signed in: only to leave their own left-over hold out. */
async function askingSub(request: NextRequest): Promise<string | null> {
  const token = request.headers.get('Authorization')?.split(' ')[1]?.trim();
  if (!token) return null;
  try {
    const verified = await verifyPrivyAuthToken(token);
    return verified.ok ? verified.userId : null;
  } catch {
    return null;
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ spaceSlug: string }> },
) {
  const { spaceSlug } = await params;

  try {
    // TODO: implement authorization
    const { exists, spaceId } = await checkSpaceSlugExists(
      { slug: spaceSlug },
      { db },
    );
    // Slugs are unique across all channels: one that no Space here has can still be taken (#2784).
    if (
      !exists &&
      (await isSlugTakenBeyondHypha(spaceSlug, {
        now: new Date(),
        sub: await askingSub(request),
      }))
    ) {
      return NextResponse.json({ exists: true });
    }
    return NextResponse.json({ exists, spaceId });
  } catch (error) {
    console.error('Failed to check space existence:', error);
    return NextResponse.json(
      { error: 'Failed to check space' },
      { status: 500 },
    );
  }
}
