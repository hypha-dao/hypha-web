import {
  checkSpaceSlugExists,
  isSlugTakenBeyondHypha,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { NextRequest, NextResponse } from 'next/server';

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
      (await isSlugTakenBeyondHypha(spaceSlug, { now: new Date() }))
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
