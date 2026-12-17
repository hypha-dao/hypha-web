import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  authorizeQuestWrite: vi.fn(),
  listSpaceQuestDrafts: vi.fn(),
  saveSpaceQuestDraft: vi.fn(),
  getSpaceQuestDraft: vi.fn(),
  deleteSpaceQuestDraft: vi.fn(),
}));

vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));
vi.mock('@hypha-platform/core/server', async () => {
  const { z } = await import('zod');
  const payload = z.object({}).passthrough();
  return {
    listSpaceQuestDrafts: mocks.listSpaceQuestDrafts,
    saveSpaceQuestDraft: mocks.saveSpaceQuestDraft,
    getSpaceQuestDraft: mocks.getSpaceQuestDraft,
    deleteSpaceQuestDraft: mocks.deleteSpaceQuestDraft,
    schemaSaveQuestDraft: z.object({
      id: z.number().int().positive().optional(),
      expectedUpdatedAt: z.string().trim().min(1).max(40).optional(),
      payload,
    }),
  };
});
vi.mock('../../_lib', () => ({
  authorizeQuestWrite: mocks.authorizeQuestWrite,
}));

import { GET as listDrafts, POST as saveDraft } from '../route';
import { GET as getDraft, DELETE as deleteDraft } from '../[draftId]/route';

const payload = {
  draft: { name: 'Shared' },
  messages: [],
  step: 0,
  pending: null,
};

const draft = {
  id: 9,
  name: 'Shared',
  updatedAt: '2026-12-12T08:00:00.000Z',
  authorPersonId: 2,
  authorName: 'Ada Lovelace',
  chatRoomId: '!draft:example.org',
  payload,
};

const member = {
  ok: true as const,
  person: { id: 7, name: 'Grace', surname: 'Hopper' },
};

const denied = {
  ok: false as const,
  response: new Response(JSON.stringify({ error: 'Not a member.' }), {
    status: 403,
  }),
};

function request(
  path: string,
  init?: { method?: string; body?: unknown },
): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: 'Bearer token',
      'Content-Type': 'application/json',
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorizeQuestWrite.mockResolvedValue(member);
});

describe('space quest draft routes', () => {
  it('lists drafts visible to the signed-in viewer', async () => {
    mocks.listSpaceQuestDrafts.mockResolvedValueOnce([draft]);
    const res = await listDrafts(
      request('/api/v1/spaces/sandbox/quests/drafts'),
      { params: Promise.resolve({ spaceSlug: 'sandbox' }) },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ drafts: [draft] });
    expect(mocks.listSpaceQuestDrafts).toHaveBeenCalledWith(
      { spaceSlug: 'sandbox', viewerPersonId: 7 },
      { db: {} },
    );
  });

  it('does not list drafts for a signed-out visitor', async () => {
    mocks.authorizeQuestWrite.mockResolvedValueOnce({
      ok: false as const,
      response: new Response(
        JSON.stringify({ error: 'Authentication is required.' }),
        {
          status: 401,
        },
      ),
    });
    const res = await listDrafts(
      request('/api/v1/spaces/sandbox/quests/drafts'),
      { params: Promise.resolve({ spaceSlug: 'sandbox' }) },
    );
    expect(res.status).toBe(401);
    expect(mocks.listSpaceQuestDrafts).not.toHaveBeenCalled();
  });

  it('refuses list, save, get, and delete when the caller is not a member', async () => {
    mocks.authorizeQuestWrite.mockResolvedValue(denied);
    const params = { params: Promise.resolve({ spaceSlug: 'sandbox' }) };
    const draftParams = {
      params: Promise.resolve({ spaceSlug: 'sandbox', draftId: '9' }),
    };

    expect(
      (
        await listDrafts(
          request('/api/v1/spaces/sandbox/quests/drafts'),
          params,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await saveDraft(
          request('/api/v1/spaces/sandbox/quests/drafts', {
            method: 'POST',
            body: { payload },
          }),
          params,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await getDraft(
          request('/api/v1/spaces/sandbox/quests/drafts/9'),
          draftParams,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await deleteDraft(
          request('/api/v1/spaces/sandbox/quests/drafts/9', {
            method: 'DELETE',
          }),
          draftParams,
        )
      ).status,
    ).toBe(403);
    expect(mocks.listSpaceQuestDrafts).not.toHaveBeenCalled();
    expect(mocks.saveSpaceQuestDraft).not.toHaveBeenCalled();
    expect(mocks.getSpaceQuestDraft).not.toHaveBeenCalled();
    expect(mocks.deleteSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('lets a collaborating member save and returns 409 with the server draft on conflict', async () => {
    mocks.saveSpaceQuestDraft.mockResolvedValueOnce({
      ok: false,
      error: 'conflict',
      draft,
    });
    const res = await saveDraft(
      request('/api/v1/spaces/sandbox/quests/drafts', {
        method: 'POST',
        body: {
          id: 9,
          expectedUpdatedAt: '2026-12-12T07:59:00.000Z',
          payload,
        },
      }),
      { params: Promise.resolve({ spaceSlug: 'sandbox' }) },
    );
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({
      error: 'Quest draft was updated by someone else.',
      code: 'conflict',
      draft,
    });
    expect(mocks.saveSpaceQuestDraft).toHaveBeenCalledWith(
      {
        spaceSlug: 'sandbox',
        authorPersonId: 7,
        id: 9,
        expectedUpdatedAt: '2026-12-12T07:59:00.000Z',
        payload,
      },
      { db: {} },
    );
  });

  it('opens a collaborator draft by id for the signed-in viewer', async () => {
    mocks.getSpaceQuestDraft.mockResolvedValueOnce(draft);
    const res = await getDraft(
      request('/api/v1/spaces/sandbox/quests/drafts/9'),
      { params: Promise.resolve({ spaceSlug: 'sandbox', draftId: '9' }) },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(draft);
    expect(mocks.getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'sandbox', draftId: 9, viewerPersonId: 7 },
      { db: {} },
    );
  });

  it('does not open an unshared draft the viewer cannot see', async () => {
    mocks.getSpaceQuestDraft.mockResolvedValueOnce(null);
    const res = await getDraft(
      request('/api/v1/spaces/sandbox/quests/drafts/9'),
      { params: Promise.resolve({ spaceSlug: 'sandbox', draftId: '9' }) },
    );
    expect(res.status).toBe(404);
    expect(mocks.getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'sandbox', draftId: 9, viewerPersonId: 7 },
      { db: {} },
    );
  });

  it('lets only the author delete a draft', async () => {
    mocks.deleteSpaceQuestDraft.mockResolvedValueOnce({
      ok: false,
      error: 'forbidden',
    });
    const res = await deleteDraft(
      request('/api/v1/spaces/sandbox/quests/drafts/9', { method: 'DELETE' }),
      { params: Promise.resolve({ spaceSlug: 'sandbox', draftId: '9' }) },
    );
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({
      error: 'Only the draft author can delete this draft.',
      code: 'forbidden',
    });
    expect(mocks.deleteSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'sandbox', draftId: 9, actorPersonId: 7 },
      { db: {} },
    );
  });
});
