import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { QUEST_ROSTER_UNAVAILABLE_MESSAGE } from '../../quest-write-error';

const mocks = vi.hoisted(() => ({
  authorizeQuestWrite: vi.fn(),
  createQuestTask: vi.fn(),
  updateQuestTask: vi.fn(),
}));

vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));
vi.mock('@hypha-platform/core/server', async () => {
  const { z } = await import('zod');
  return {
    connectionFor: () => ({}),
    createQuestTask: mocks.createQuestTask,
    updateQuestTask: mocks.updateQuestTask,
    getSpaceQuestBySlug: vi.fn(),
    listQuestTasksForQuest: vi.fn(),
    getQuestTaskBySlug: vi.fn(),
    ensureQuestTaskChatRoom: vi.fn(),
    questSchemaErrorPayload: () => ({ error: 'Invalid input' }),
    schemaCreateQuestTask: z
      .object({
        title: z.string(),
        milestoneId: z.number(),
        assigneeIds: z.array(z.number()).optional(),
      })
      .passthrough(),
    schemaPatchQuestTask: z
      .object({
        assigneeIds: z.array(z.number()).optional(),
      })
      .passthrough(),
  };
});
vi.mock('../../_lib', async () => {
  const { questWriteErrorResponse, QUEST_ROSTER_UNAVAILABLE_MESSAGE } =
    await import('../../quest-write-error');
  return {
    authorizeQuestWrite: mocks.authorizeQuestWrite,
    questWriteErrorResponse,
    QUEST_ROSTER_UNAVAILABLE_MESSAGE,
  };
});

import { POST } from '../tasks/route';
import { PATCH } from '../tasks/[taskSlug]/route';

const actor = {
  ok: true as const,
  actor: { id: 7, name: 'Ada Lovelace', avatarUrl: null },
};

function request(
  path: string,
  init: { method: string; body: unknown },
): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: init.method,
    headers: {
      Authorization: 'Bearer token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(init.body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorizeQuestWrite.mockResolvedValue(actor);
});

describe('quest task write routes', () => {
  it('returns 503 when create cannot read the space roster', async () => {
    mocks.createQuestTask.mockResolvedValueOnce({
      ok: false,
      error: 'invalid_input',
      reason: 'roster_unavailable',
    });

    const res = await POST(
      request('/api/v1/spaces/sandbox/quests/garden/tasks', {
        method: 'POST',
        body: { title: 'Write the brief', milestoneId: 1, assigneeIds: [22] },
      }),
      {
        params: Promise.resolve({
          spaceSlug: 'sandbox',
          questSlug: 'garden',
        }),
      },
    );

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({
      error: QUEST_ROSTER_UNAVAILABLE_MESSAGE,
      code: 'roster_unavailable',
    });
  });

  it('returns 503 when patch cannot read the space roster', async () => {
    mocks.updateQuestTask.mockResolvedValueOnce({
      ok: false,
      error: 'invalid_input',
      reason: 'roster_unavailable',
    });

    const res = await PATCH(
      request('/api/v1/spaces/sandbox/quests/garden/tasks/write-brief', {
        method: 'PATCH',
        body: { assigneeIds: [22] },
      }),
      {
        params: Promise.resolve({
          spaceSlug: 'sandbox',
          questSlug: 'garden',
          taskSlug: 'write-brief',
        }),
      },
    );

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({
      error: QUEST_ROSTER_UNAVAILABLE_MESSAGE,
      code: 'roster_unavailable',
    });
  });

  it('still returns 400 for an ordinary invalid assignee', async () => {
    mocks.createQuestTask.mockResolvedValueOnce({
      ok: false,
      error: 'invalid_input',
      reason: 'assignees',
    });

    const res = await POST(
      request('/api/v1/spaces/sandbox/quests/garden/tasks', {
        method: 'POST',
        body: { title: 'Write the brief', milestoneId: 1, assigneeIds: [99] },
      }),
      {
        params: Promise.resolve({
          spaceSlug: 'sandbox',
          questSlug: 'garden',
        }),
      },
    );

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      code: 'invalid_input',
    });
  });
});
