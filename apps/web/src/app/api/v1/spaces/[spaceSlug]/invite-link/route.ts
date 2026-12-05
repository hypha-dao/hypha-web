import {
  ensureSpaceInviteLink,
  resolveMemberCaller,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

/** Get or create the space's short invite code. Members only. */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ spaceSlug: string }> },
) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { spaceSlug } = await context.params;

  try {
    const caller = await resolveMemberCaller(authToken);
    if (!caller?.person.id) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const result = await ensureSpaceInviteLink(
      {
        spaceSlug,
        inviterPersonId: caller.person.id,
        inviterAddress: caller.person.address,
      },
      { db: caller.db },
    );

    if (!result.ok) {
      const status =
        result.reason === 'space-not-found'
          ? 404
          : result.reason === 'not-member'
          ? 403
          : 503;
      return NextResponse.json(
        { error: 'Invite link was not created', reason: result.reason },
        { status },
      );
    }

    return NextResponse.json({ code: result.link.code });
  } catch (error) {
    console.error('Error creating space invite link:', error);
    return NextResponse.json(
      { error: 'Failed to create invite link' },
      { status: 500 },
    );
  }
}
