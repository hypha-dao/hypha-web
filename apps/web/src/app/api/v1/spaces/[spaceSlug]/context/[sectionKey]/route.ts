import { NextRequest, NextResponse } from 'next/server';
import {
  discardSpaceContextSectionSuggestion,
  getSpaceContextSection,
  checkRoomLink,
  isSpaceContextSectionKey,
  roomLinkRefusal,
  saveSpaceContextSectionDraft,
  schemaPatchSpaceContextSection,
  setSpaceContextSectionChatRoom,
  setSpaceContextSectionRemovalSuggested,
  syncSpaceContextProposalStatuses,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { WL_SPACE_HEADER } from '@web/lib/white-label/constants';
import {
  authorizeContextRead,
  authorizeContextWrite,
  contextWriteErrorResponse,
} from '../_lib';

type Params = { spaceSlug: string; sectionKey: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, sectionKey } = await params;
  if (!isSpaceContextSectionKey(sectionKey)) {
    return NextResponse.json({ error: 'Unknown section' }, { status: 400 });
  }

  try {
    const auth = await authorizeContextRead(request, spaceSlug);
    if (!auth.ok) return auth.response;

    // The open discussion shows the same status chip as the card. Sync here
    // too, so a passed vote updates the panel on the same refresh.
    await syncSpaceContextProposalStatuses({ spaceSlug }, { db });

    const detail = await getSpaceContextSection(
      { spaceSlug, sectionKey },
      { db },
    );
    if (!detail) {
      return NextResponse.json({ error: 'Section not found' }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (error) {
    console.error('[space-context.section] failed', error);
    return NextResponse.json(
      { error: 'Failed to load context section' },
      { status: 500 },
    );
  }
}

export async function PATCH(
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

    const body = await request.json();
    const parsed = schemaPatchSpaceContextSection.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.message },
        { status: 400 },
      );
    }

    const { chatRoomId, markdown, pendingChange } = parsed.data;
    // A request through a white-label host carries the Space header (set by
    // middleware, never by the caller). A host stores the discussion room
    // through the section's `room` route only, never here.
    if (chatRoomId && request.headers.get(WL_SPACE_HEADER)) {
      return NextResponse.json(
        { error: 'The section discussion is not available here.' },
        { status: 400 },
      );
    }
    if (pendingChange !== undefined && markdown != null) {
      return NextResponse.json(
        { error: 'Send a removal suggestion and a draft as separate requests' },
        { status: 400 },
      );
    }
    // The section rows are made on first read, so they exist before the check.
    if (chatRoomId)
      await getSpaceContextSection({ spaceSlug, sectionKey }, { db });
    const check = chatRoomId
      ? await checkRoomLink(
          {
            roomId: chatRoomId,
            owner: { kind: 'context', spaceSlug, sectionKey },
            personId: auth.person.id,
          },
          { db },
        )
      : 'ok';
    const refusal = roomLinkRefusal(check);
    if (refusal) {
      return NextResponse.json(
        { error: refusal },
        { status: check === 'linked' ? 409 : 400 },
      );
    }
    if (chatRoomId) {
      const stored = await setSpaceContextSectionChatRoom(
        { spaceSlug, sectionKey, chatRoomId },
        { db },
      );
      if (!stored) {
        return NextResponse.json(
          { error: 'Section not found' },
          { status: 404 },
        );
      }
    }

    if (pendingChange !== undefined) {
      const result = await setSpaceContextSectionRemovalSuggested(
        {
          spaceSlug,
          sectionKey,
          suggested: pendingChange === 'remove',
          personId: auth.person.id,
        },
        { db },
      );
      if (!result.ok) return contextWriteErrorResponse(result.error);
      if (markdown == null) return NextResponse.json(result.section);
    }

    if (markdown != null) {
      const result = await saveSpaceContextSectionDraft(
        { spaceSlug, sectionKey, markdown, personId: auth.person.id },
        { db },
      );
      if (!result.ok) return contextWriteErrorResponse(result.error);
      return NextResponse.json(result.section);
    }

    const detail = await getSpaceContextSection(
      { spaceSlug, sectionKey },
      { db },
    );
    if (!detail) {
      return NextResponse.json({ error: 'Section not found' }, { status: 404 });
    }
    return NextResponse.json(detail.section);
  } catch (error) {
    console.error('[space-context.patch] failed', error);
    return NextResponse.json(
      { error: 'Failed to update context section' },
      { status: 500 },
    );
  }
}

/** Withdraw a suggested section before it is proposed. */
export async function DELETE(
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

    const result = await discardSpaceContextSectionSuggestion(
      { spaceSlug, sectionKey },
      { db },
    );
    if (!result.ok) return contextWriteErrorResponse(result.error);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[space-context.discard] failed', error);
    return NextResponse.json(
      { error: 'Failed to withdraw the suggestion' },
      { status: 500 },
    );
  }
}
