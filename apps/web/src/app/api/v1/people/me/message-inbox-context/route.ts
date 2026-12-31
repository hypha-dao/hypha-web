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

/**
 * The rooms to name, and whether the caller also wants the space that owns
 * each one (`roomSpaces`). Home asks for it; Messages does not, and so never
 * pays for the checks behind it.
 */
async function readQuery(
  request: NextRequest,
): Promise<{ rooms: string[]; roomSpaces: boolean }> {
  if (request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as {
      rooms?: unknown;
      roomSpaces?: unknown;
    } | null;
    return {
      rooms: Array.isArray(body?.rooms)
        ? body.rooms.filter((id): id is string => typeof id === 'string')
        : [],
      roomSpaces: body?.roomSpaces === true,
    };
  }
  const params = request.nextUrl.searchParams;
  return {
    rooms: params.get('rooms')?.split(',').filter(Boolean) ?? [],
    roomSpaces: params.get('roomSpaces') === '1',
  };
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
    const query = await readQuery(request);
    const context = await getMessageInboxContext(
      {
        memberId: caller.person.id,
        walletAddress: caller.person.address,
        joinedRoomIds: query.rooms,
        // The room ids come from the browser. The space of a room is named
        // only for someone proven to be allowed it: a member, someone who may
        // see the space, or someone their own chat session says is in the room.
        roomSpaceAccess: query.roomSpaces
          ? roomSpaceAccessFor(memberReadCtx(caller.person), {
              environments: matrixEnvironmentFallbackOrder(
                requestMatrixEnvironment(request.url),
              ),
            })
          : undefined,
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
