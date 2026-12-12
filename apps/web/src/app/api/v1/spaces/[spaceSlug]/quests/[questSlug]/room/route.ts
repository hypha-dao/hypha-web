import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  openQuestDiscussionRoom,
} from '@hypha-platform/core/server';
import { authorizeQuestWrite } from '../../_lib';

type Params = { spaceSlug: string; questSlug: string };

/** Opens the quest's discussion room, creating and linking it when it has none. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, questSlug } = await params;
  try {
    const auth = await authorizeQuestWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;
    const room = await openQuestDiscussionRoom(
      {
        spaceSlug,
        questSlug: questSlug.trim(),
        actorPersonId: auth.person.id,
      },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'quest-discussion' },
        }),
      },
    );
    if (!room.ok && room.reason === 'not_found') {
      return NextResponse.json(
        { error: 'Quest not found.', code: 'not_found' },
        { status: 404 },
      );
    }
    if (!room.ok && room.reason === 'provisioning') {
      return NextResponse.json(
        {
          error: 'The discussion room is being created.',
          code: 'provisioning',
          retryAfterMs: 2000,
        },
        { status: 409, headers: { 'Retry-After': '2' } },
      );
    }
    if (!room.ok) {
      return NextResponse.json(
        { error: 'The discussion room is not available' },
        { status: 503 },
      );
    }
    return NextResponse.json({ roomId: room.roomId, created: room.created });
  } catch (error) {
    console.error('[space-quests.room] failed', error);
    return NextResponse.json(
      { error: 'Failed to open the discussion' },
      { status: 500 },
    );
  }
}
