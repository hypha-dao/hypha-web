import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  checkRoomLink,
  getSpaceContextSection,
  isSpaceContextSectionKey,
  roomLinkRefusal,
  schemaPatchSpaceContextSection,
  setSpaceContextSectionChatRoom,
} from '@hypha-platform/core/server';
import { authorizeContextWrite } from '../../_lib';

type Params = { spaceSlug: string; sectionKey: string };

const schemaStoreRoom = schemaPatchSpaceContextSection
  .pick({ chatRoomId: true })
  .required();

/**
 * Stores the section's discussion room, only while the section has none: the
 * answer carries the room the section keeps (another member's, if theirs was
 * stored first). A member of the Space only, as for the section's other writes.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, sectionKey } = await params;
  if (!isSpaceContextSectionKey(sectionKey)) {
    return NextResponse.json({ error: 'Unknown section' }, { status: 400 });
  }

  try {
    const auth = await authorizeContextWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const parsed = schemaStoreRoom.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.message },
        { status: 400 },
      );
    }

    const db = connectionFor({
      actor: { kind: 'service', name: 'space-context-discussion' },
    });
    // The section rows are made on first read, so they exist before the check.
    await getSpaceContextSection({ spaceSlug, sectionKey }, { db });
    const check = await checkRoomLink(
      {
        roomId: parsed.data.chatRoomId,
        owner: { kind: 'context', spaceSlug, sectionKey },
        personId: auth.person.id,
      },
      { db },
    );
    const refusal = roomLinkRefusal(check);
    if (refusal) {
      return NextResponse.json(
        { error: refusal },
        { status: check === 'linked' ? 409 : 400 },
      );
    }
    const stored = await setSpaceContextSectionChatRoom(
      { spaceSlug, sectionKey, chatRoomId: parsed.data.chatRoomId },
      { db },
    );
    const detail = stored
      ? await getSpaceContextSection({ spaceSlug, sectionKey }, { db })
      : null;
    if (!detail) {
      return NextResponse.json({ error: 'Section not found' }, { status: 404 });
    }
    return NextResponse.json(detail.section);
  } catch (error) {
    console.error('[space-context.room] failed', error);
    return NextResponse.json(
      { error: 'Failed to store the section discussion' },
      { status: 500 },
    );
  }
}
