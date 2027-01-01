import { NextRequest, NextResponse } from 'next/server';

import {
  getMessageInboxContext,
  matrixEnvironmentFallbackOrder,
  memberReadCtx,
  requestMatrixEnvironment,
  resolveMemberCaller,
  roomSpaceAccessFor,
} from '@hypha-platform/core/server';

export const dynamic = 'force-dynamic';

/** The rooms to name. They come from the browser, so they prove nothing. */
async function readRooms(request: NextRequest): Promise<string[]> {
  if (request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as {
      rooms?: unknown;
    } | null;
    return Array.isArray(body?.rooms)
      ? body.rooms.filter((id): id is string => typeof id === 'string')
      : [];
  }
  return (
    request.nextUrl.searchParams.get('rooms')?.split(',').filter(Boolean) ?? []
  );
}

/** Names for rooms the member already has. Does not create channels. */
async function inboxContext(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const caller = await resolveMemberCaller(authToken);
    if (!caller?.person.id) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const context = await getMessageInboxContext(
      {
        memberId: caller.person.id,
        walletAddress: caller.person.address,
        joinedRoomIds: await readRooms(request),
        // Outside the member's own spaces, a label, a space name or a mark is
        // returned only for someone proven to be allowed it: someone who may
        // see the space, or someone their own chat session says is in the
        // room. Always brought; read only when membership leaves something
        // unproven.
        roomSpaceAccess: roomSpaceAccessFor(memberReadCtx(caller.person), {
          environments: matrixEnvironmentFallbackOrder(
            requestMatrixEnvironment(request.url),
          ),
        }),
      },
      { db: caller.db },
    );
    return NextResponse.json(context);
  } catch (error) {
    console.error('[message-inbox-context] lookup failed', error);
    return NextResponse.json(
      { error: 'Failed to load message context' },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  return inboxContext(request);
}

/** Room ids in the body — a query string drops them once the list is long. */
export async function POST(request: NextRequest) {
  return inboxContext(request);
}
