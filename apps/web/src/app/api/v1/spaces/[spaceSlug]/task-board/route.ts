import { NextRequest, NextResponse } from 'next/server';
import { connectionFor, loadSpaceTaskBoard } from '@hypha-platform/core/server';
import { authorizeQuestRead } from '../quests/_lib';

const db = connectionFor({
  actor: { kind: 'service', name: 'space-task-board' },
});

type Params = { spaceSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const auth = await authorizeQuestRead(request, spaceSlug);
    if (!auth.ok) return auth.response;
    if (!auth.space.taskBoardEnabled) {
      return NextResponse.json(
        { error: 'Task Board is not enabled for this space' },
        { status: 404 },
      );
    }

    const board = await loadSpaceTaskBoard(
      { spaceId: auth.space.id, spaceSlug },
      { db },
    );
    if (!board) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }
    return NextResponse.json(board);
  } catch (error) {
    console.error('[space-task-board] failed', error);
    return NextResponse.json(
      { error: 'Failed to load the task board' },
      { status: 500 },
    );
  }
}
