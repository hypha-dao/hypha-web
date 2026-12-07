import { NextRequest, NextResponse } from 'next/server';

import {
  getMessageInboxContext,
  resolveMemberCaller,
} from '@hypha-platform/core/server';

export const dynamic = 'force-dynamic';

async function readJoinedRoomIds(request: NextRequest): Promise<string[]> {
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
        joinedRoomIds: await readJoinedRoomIds(request),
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
