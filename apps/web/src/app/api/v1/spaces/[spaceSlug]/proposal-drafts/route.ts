import { NextRequest, NextResponse } from 'next/server';
import {
  findProposalDrafts,
  saveFormProposalDraft,
} from '@hypha-platform/core/server';
import {
  authorizeProposalDraftOwner,
  authorizeProposalDraftWrite,
  proposalTypeFrom,
  readSaveBody,
  saveFailureResponse,
} from './_lib';

type Params = { spaceSlug: string };

/** The signed-in person's own proposal drafts in this space, newest first. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const auth = await authorizeProposalDraftOwner(request, spaceSlug);
    if (!auth.ok) return auth.response;
    const rawType = request.nextUrl.searchParams.get('type');
    const proposalType =
      rawType === null ? undefined : proposalTypeFrom(rawType);
    if (proposalType === null) return NextResponse.json({ drafts: [] });
    const drafts = await findProposalDrafts(
      { authorPersonId: auth.personId, spaceId: auth.space.id, proposalType },
      { db: auth.db },
    );
    return NextResponse.json({ drafts });
  } catch (error) {
    console.error('[proposal-drafts.list] failed', error);
    return NextResponse.json(
      { error: 'Failed to load proposal drafts' },
      { status: 500 },
    );
  }
}

/** Saves the form's values as a new draft of the signed-in person. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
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
        payload: body.payload,
      },
      { db: auth.db },
    );
    if (!saved.ok) return saveFailureResponse(saved);
    return NextResponse.json({ draft: saved.draft }, { status: 201 });
  } catch (error) {
    console.error('[proposal-drafts.create] failed', error);
    return NextResponse.json(
      { error: 'Failed to save proposal draft' },
      { status: 500 },
    );
  }
}
