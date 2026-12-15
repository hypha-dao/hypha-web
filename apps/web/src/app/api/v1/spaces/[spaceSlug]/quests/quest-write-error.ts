import { NextResponse } from 'next/server';

type QuestWriteErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'lead_only'
  | 'archived'
  | 'delete_blocked_ratified'
  | 'not_active'
  | 'invalid_input';

const WRITE_ERRORS: Record<
  QuestWriteErrorCode,
  { status: number; message: string }
> = {
  not_found: { status: 404, message: 'Quest not found.' },
  forbidden: {
    status: 403,
    message: 'Only Quest members can edit this Quest.',
  },
  lead_only: {
    status: 403,
    message: 'Only the Quest Lead can perform this action.',
  },
  archived: {
    status: 409,
    message: 'Archived Quests are read-only.',
  },
  delete_blocked_ratified: {
    status: 409,
    message:
      'Cannot delete a Quest that has ratified agreements depending on it.',
  },
  not_active: {
    status: 409,
    message: 'This Quest is not active yet.',
  },
  invalid_input: {
    status: 400,
    message: 'Invalid Quest data.',
  },
};

export const QUEST_ROSTER_UNAVAILABLE_MESSAGE =
  'The space members could not be read right now. Try again later.';

export function questWriteErrorResponse(
  error: QuestWriteErrorCode,
  reason?: string,
) {
  if (reason === 'roster_unavailable') {
    return NextResponse.json(
      {
        error: QUEST_ROSTER_UNAVAILABLE_MESSAGE,
        code: 'roster_unavailable',
      },
      { status: 503 },
    );
  }
  const { status, message } = WRITE_ERRORS[error];
  return NextResponse.json({ error: message, code: error }, { status });
}
