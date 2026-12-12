import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  openQuestDraftDiscussionRoom,
} from '@hypha-platform/core/server';
import { authorizeQuestWrite } from '../../../_lib';

type Params = { spaceSlug: string; draftId: string };

function draftIdFrom(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/** Opens the draft's discussion room, creating and linking it when it has none. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, draftId: rawId } = await params;
  const draftId = draftIdFrom(rawId);
  if (!draftId) {
    return NextResponse.json(
      { error: 'Quest draft not found.', code: 'not_found' },
      { status: 404 },
    );
  }
  try {
    const auth = await authorizeQuestWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;
    const room = await openQuestDraftDiscussionRoom(
      { spaceSlug, draftId, actorPersonId: auth.person.id },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'quest-draft-discussion' },
        }),
      },
    );
    if (!room.ok && room.reason === 'not_found') {
      return NextResponse.json(
        { error: 'Quest draft not found.', code: 'not_found' },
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
    console.error('[space-quest-drafts.room] failed', error);
    return NextResponse.json(
      { error: 'Failed to open the discussion' },
      { status: 500 },
    );
  }
}
