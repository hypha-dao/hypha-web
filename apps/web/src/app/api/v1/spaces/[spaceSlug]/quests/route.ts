import { NextRequest, NextResponse } from 'next/server';
import {
  appOrigin,
  createSpaceQuest,
  questSchemaErrorPayload,
  schemaCreateSpaceQuest,
  syncSpaceQuestProposalStatuses,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import {
  authorizeQuestRead,
  authorizeQuestWrite,
  questWriteErrorResponse,
} from './_lib';

type Params = { spaceSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const auth = await authorizeQuestRead(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const overview = await syncSpaceQuestProposalStatuses(
      { spaceSlug },
      { db },
    );
    if (!overview) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }
    return NextResponse.json(overview);
  } catch (error) {
    console.error('[space-quests.list] failed', error);
    return NextResponse.json(
      { error: 'Failed to load space quests' },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const auth = await authorizeQuestWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const parsed = schemaCreateSpaceQuest.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(questSchemaErrorPayload(parsed.error), {
        status: 400,
      });
    }

    const result = await createSpaceQuest(
      {
        spaceSlug,
        input: parsed.data,
        actor: auth.actor,
      },
      { db, origin: appOrigin() },
    );
    if (!result.ok) {
      if (result.error === 'conflict') {
        return NextResponse.json(
          {
            error: 'Quest draft was updated by someone else.',
            code: 'conflict',
            draft: result.draft,
          },
          { status: 409 },
        );
      }
      if (result.error === 'terms_mismatch') {
        return NextResponse.json(
          {
            error:
              'This quest changed since it was last saved. Save and try again.',
            code: 'terms_mismatch',
          },
          { status: 409 },
        );
      }
      return questWriteErrorResponse(result.error);
    }
    return NextResponse.json(result.quest, { status: 201 });
  } catch (error) {
    console.error('[space-quests.create] failed', error);
    return NextResponse.json(
      { error: 'Failed to create quest' },
      { status: 500 },
    );
  }
}
