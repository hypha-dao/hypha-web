import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  createQuestTask,
  getSpaceQuestBySlug,
  listQuestTasksForQuest,
  questSchemaErrorPayload,
  schemaCreateQuestTask,
} from '@hypha-platform/core/server';
import {
  authorizeQuestRead,
  authorizeQuestWrite,
  questWriteErrorResponse,
} from '../../_lib';

const db = connectionFor({
  actor: { kind: 'service', name: 'space-quest-tasks' },
});

type Params = { spaceSlug: string; questSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, questSlug } = await params;
  try {
    const auth = await authorizeQuestRead(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const quest = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
    if (!quest) {
      return NextResponse.json({ error: 'Quest not found' }, { status: 404 });
    }
    const tasks = await listQuestTasksForQuest({ questId: quest.id }, { db });
    return NextResponse.json({ tasks });
  } catch (error) {
    console.error('[space-quest-tasks.list] failed', error);
    return NextResponse.json(
      { error: 'Failed to load quest tasks' },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, questSlug } = await params;
  try {
    const auth = await authorizeQuestWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const parsed = schemaCreateQuestTask.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(questSchemaErrorPayload(parsed.error), {
        status: 400,
      });
    }

    const result = await createQuestTask(
      {
        spaceSlug,
        questSlug,
        input: parsed.data,
        actor: auth.actor,
      },
      { db },
    );
    if (!result.ok) {
      return questWriteErrorResponse(result.error, result.reason);
    }
    return NextResponse.json(result.task, { status: 201 });
  } catch (error) {
    console.error('[space-quest-tasks.create] failed', error);
    return NextResponse.json(
      { error: 'Failed to create task' },
      { status: 500 },
    );
  }
}
