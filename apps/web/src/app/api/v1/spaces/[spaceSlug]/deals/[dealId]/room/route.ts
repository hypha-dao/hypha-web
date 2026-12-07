import { NextRequest, NextResponse } from 'next/server';
import {
  assertPipelineWriteAccess,
  openPipelineDealDiscussion,
  resolvePipelineSpace,
} from '../../_shared';

type Params = { spaceSlug: string; dealId: string };

function parseDealId(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Opens the item's discussion room, creating and linking it when it has none. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, dealId: dealIdRaw } = await params;
  try {
    const { space, error } = await resolvePipelineSpace(spaceSlug);
    if (error || !space) return error!;

    const write = await assertPipelineWriteAccess(spaceSlug, request);
    if (write.error) return write.error;

    const dealId = parseDealId(dealIdRaw);
    if (!dealId) {
      return NextResponse.json({ error: 'Invalid deal id' }, { status: 400 });
    }

    const opened = await openPipelineDealDiscussion({
      spaceId: space.id,
      dealId,
    });
    if (!opened.deal) {
      return NextResponse.json({ error: 'Deal not found' }, { status: 404 });
    }

    const room = opened.room;
    if (!room || !room.ok) {
      return NextResponse.json(
        { error: 'The discussion room is not available' },
        { status: 503 },
      );
    }

    return NextResponse.json({ roomId: room.roomId, created: room.created });
  } catch (err) {
    console.error('[POST deal room]', err);
    return NextResponse.json(
      { error: 'Failed to open the discussion' },
      { status: 500 },
    );
  }
}
