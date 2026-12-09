import { NextRequest, NextResponse } from 'next/server';
import {
  assistSpaceQuestDraft,
  questDraftAssistRequestSchema,
} from '@hypha-platform/chat-server';
import { questSchemaErrorPayload } from '@hypha-platform/core/server';
import { WL_SPACE_HEADER } from '@web/lib/white-label/constants';
import { isQuestHelperOn } from '@web/lib/white-label/quest-helper';
import { authorizeQuestWrite } from '../_lib';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

type Params = { spaceSlug: string };

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  // A request that came through a white-label host carries the Space header
  // (set by middleware, never by the caller). The helper is on there only
  // with the opt-in switch; the main app never reads it.
  if (request.headers.get(WL_SPACE_HEADER) && !isQuestHelperOn()) {
    return NextResponse.json(
      { error: 'The quest helper is not available here.' },
      { status: 404 },
    );
  }
  const auth = await authorizeQuestWrite(request, spaceSlug);
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = questDraftAssistRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(questSchemaErrorPayload(parsed.error), {
      status: 400,
    });
  }

  const result = await assistSpaceQuestDraft({
    spaceSlug,
    input: parsed.data,
    actor: auth.actor,
  });
  return NextResponse.json(result);
}
