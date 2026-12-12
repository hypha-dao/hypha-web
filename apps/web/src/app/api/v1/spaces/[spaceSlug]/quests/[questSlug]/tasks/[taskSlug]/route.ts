import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  ensureQuestTaskChatRoom,
  getQuestTaskBySlug,
  getSpaceQuestBySlug,
  questSchemaErrorPayload,
  schemaPatchQuestTask,
  updateQuestTask,
} from '@hypha-platform/core/server';
import {
  authorizeQuestRead,
  authorizeQuestWrite,
  questWriteErrorResponse,
} from '../../../_lib';

const db = connectionFor({
  actor: { kind: 'service', name: 'space-quest-tasks' },
});

type Params = { spaceSlug: string; questSlug: string; taskSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, questSlug, taskSlug } = await params;
  try {
    const auth = await authorizeQuestRead(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const quest = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
    if (!quest) {
      return NextResponse.json({ error: 'Quest not found' }, { status: 404 });
    }
    const task = await getQuestTaskBySlug(
      { questId: quest.id, taskSlug },
      { db },
    );
    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }
    if (!task.chatRoomId) {
      const roomId = await ensureQuestTaskChatRoom(
        { spaceSlug, questSlug, taskSlug },
        { db },
      );
      if (roomId) {
        return NextResponse.json({ ...task, chatRoomId: roomId });
      }
    }
    return NextResponse.json(task);
  } catch (error) {
    console.error('[space-quest-tasks.detail] failed', error);
    return NextResponse.json({ error: 'Failed to load task' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, questSlug, taskSlug } = await params;
  try {
    const auth = await authorizeQuestWrite(request, spaceSlug);
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const parsed = schemaPatchQuestTask.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(questSchemaErrorPayload(parsed.error), {
        status: 400,
      });
    }

    const result = await updateQuestTask(
      {
        spaceSlug,
        questSlug,
        taskSlug,
        patch: parsed.data,
        actor: auth.actor,
      },
      { db },
    );
    if (!result.ok) {
      return questWriteErrorResponse(result.error, result.reason);
    }
    return NextResponse.json(result.task);
  } catch (error) {
    console.error('[space-quest-tasks.patch] failed', error);
    return NextResponse.json(
      { error: 'Failed to update task' },
      { status: 500 },
    );
  }
}
