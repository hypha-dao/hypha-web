import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  saveQuestDraftRequest,
  SpaceQuestRequestError,
} from '../use-space-quests';

vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('swr')>();
  return { ...actual, mutate: vi.fn() };
});

const payload = {
  draft: {
    name: 'Shared',
    goal: 'Ship together',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    milestones: [],
    leadName: '',
    selectedLeadPersonId: null,
    members: [],
    targetDate: null,
  },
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('collaborative quest draft save', () => {
  it('sends the last loaded updatedAt so a stale write is refused', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify(draft), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await saveQuestDraftRequest({
      spaceSlug: 'sandbox',
      id: 9,
      payload,
      expectedUpdatedAt: '2026-12-12T07:59:00.000Z',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/spaces/sandbox/quests/drafts',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          id: 9,
          payload,
          expectedUpdatedAt: '2026-12-12T07:59:00.000Z',
        }),
      }),
    );
  });

  it('returns the server draft on a 409 conflict', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            error: 'Quest draft was updated by someone else.',
            code: 'conflict',
            draft,
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const error = await saveQuestDraftRequest({
      spaceSlug: 'sandbox',
      id: 9,
      payload,
      expectedUpdatedAt: '2026-12-12T07:59:00.000Z',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SpaceQuestRequestError);
    const conflict = error as SpaceQuestRequestError;
    expect(conflict.status).toBe(409);
    expect(conflict.code).toBe('conflict');
    expect(conflict.draft).toEqual(draft);
  });
});
