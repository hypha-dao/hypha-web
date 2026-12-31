import { NextRequest, NextResponse } from 'next/server';
import {
  findProposalDraft,
  removeProposalDraft,
  saveFormProposalDraft,
} from '@hypha-platform/core/server';
import {
  authorizeProposalDraftOwner,
  authorizeProposalDraftWrite,
  draftIdFrom,
  draftNotFound,
  readSaveBody,
  saveFailureResponse,
} from '../_lib';

type Params = { spaceSlug: string; draftId: string };

/** One of the signed-in person's own drafts in this space, with the form's values. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, draftId: rawId } = await params;
  const draftId = draftIdFrom(rawId);
  if (!draftId) return draftNotFound();
  try {
    const auth = await authorizeProposalDraftOwner(request, spaceSlug);
    if (!auth.ok) return auth.response;
    const draft = await findProposalDraft(
      { draftId, authorPersonId: auth.personId },
      { db: auth.db },
    );
    if (!draft || draft.spaceId !== auth.space.id) return draftNotFound();
    return NextResponse.json({ draft });
  } catch (error) {
    console.error('[proposal-drafts.get] failed', error);
    return NextResponse.json(
      { error: 'Failed to load proposal draft' },
      { status: 500 },
    );
  }
}

/**
 * Replaces the values of the signed-in person's own draft (the form's autosave). With
 * `expectedUpdatedAt` in the body, a draft saved since that moment is left as it is and the
 * answer is 409 with the stored draft.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, draftId: rawId } = await params;
  const draftId = draftIdFrom(rawId);
  if (!draftId) return draftNotFound();
  try {
    const auth = await authorizeProposalDraftWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;
    const body = await readSaveBody(request);
    if (!body.ok) return body.response;
    const saved = await saveFormProposalDraft(
      {
        spaceId: auth.space.id,
        authorPersonId: auth.personId,
        proposalType: body.proposalType,
        draftId,
        payload: body.payload,
        expectedUpdatedAt: body.expectedUpdatedAt,
      },
      { db: auth.db },
    );
    if (!saved.ok) return saveFailureResponse(saved);
    return NextResponse.json({ draft: saved.draft });
  } catch (error) {
    console.error('[proposal-drafts.update] failed', error);
    return NextResponse.json(
      { error: 'Failed to save proposal draft' },
      { status: 500 },
    );
  }
}

/**
 * Removes the signed-in person's own draft. The create form calls this once its proposal is
 * published, and the drafts list calls it for "Delete".
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, draftId: rawId } = await params;
  const draftId = draftIdFrom(rawId);
  if (!draftId) return draftNotFound();
  try {
    const auth = await authorizeProposalDraftOwner(request, spaceSlug);
    if (!auth.ok) return auth.response;
    const draft = await findProposalDraft(
      { draftId, authorPersonId: auth.personId },
      { db: auth.db },
    );
    if (!draft || draft.spaceId !== auth.space.id) return draftNotFound();
    const removed = await removeProposalDraft(
      { draftId, authorPersonId: auth.personId },
      { db: auth.db },
    );
    if (!removed) return draftNotFound();
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('[proposal-drafts.delete] failed', error);
    return NextResponse.json(
      { error: 'Failed to delete proposal draft' },
      { status: 500 },
    );
  }
}
