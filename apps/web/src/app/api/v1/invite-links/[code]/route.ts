import { findSpaceInviteLinkByCode } from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { NextRequest, NextResponse } from 'next/server';

/** Public lookup so a shareable invite can show the join step. */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  try {
    const link = await findSpaceInviteLinkByCode({ code }, { db });
    if (!link) {
      return NextResponse.json({ error: 'Invite not found' }, { status: 404 });
    }
    return NextResponse.json(
      {
        code: link.code,
        spaceId: link.spaceId,
        web3SpaceId: link.web3SpaceId,
        spaceSlug: link.spaceSlug,
        spaceTitle: link.spaceTitle,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Error reading space invite link:', error);
    return NextResponse.json(
      { error: 'Failed to read invite link' },
      { status: 500 },
    );
  }
}
