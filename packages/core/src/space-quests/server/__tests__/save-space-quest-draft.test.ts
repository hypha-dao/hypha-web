import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceBySlug: vi.fn(async () => ({ id: 3, slug: 'sandbox' })),
}));

import { saveSpaceQuestDraft } from '../drafts';
import type { DbConfig } from '../../../common/server/types';

const payload = {
  draft: {
    name: 'Garden',
    goal: 'Grow food',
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

describe('saveSpaceQuestDraft concurrency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses to update an existing draft without expectedUpdatedAt', async () => {
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: 9,
                spaceId: 3,
                updatedAt: new Date('2026-12-12T08:00:00.000Z'),
                authorPersonId: 2,
                payload,
                name: 'Garden',
                chatRoomId: null,
              },
            ],
          }),
        }),
      }),
      update: vi.fn(),
    };
    const result = await saveSpaceQuestDraft(
      {
        spaceSlug: 'sandbox',
        authorPersonId: 7,
        id: 9,
        payload,
      },
      { db } as DbConfig,
    );
    expect(result).toEqual({ ok: false, error: 'invalid_input' });
    expect(db.update).not.toHaveBeenCalled();
  });

  it('returns conflict with the latest draft when the token does not match', async () => {
    const current = {
      id: 9,
      spaceId: 3,
      updatedAt: new Date('2026-12-12T08:00:00.000Z'),
      authorPersonId: 2,
      payload,
      name: 'Garden',
      chatRoomId: null,
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [current],
          }),
        }),
      }),
      update: vi.fn(),
    };
    const result = await saveSpaceQuestDraft(
      {
        spaceSlug: 'sandbox',
        authorPersonId: 7,
        id: 9,
        expectedUpdatedAt: '2026-12-12T07:00:00.000Z',
        payload,
      },
      { db } as DbConfig,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('conflict');
      expect(result.draft?.id).toBe(9);
      expect(result.draft?.updatedAt).toBe('2026-12-12T08:00:00.000Z');
    }
    expect(db.update).not.toHaveBeenCalled();
  });

  it('advances updatedAt by at least 1ms when now equals the current token', async () => {
    const currentAt = new Date('2026-12-12T08:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(currentAt);
    let setPatch: Record<string, unknown> | undefined;
    const current = {
      id: 9,
      spaceId: 3,
      updatedAt: currentAt,
      authorPersonId: 2,
      payload,
      name: 'Garden',
      chatRoomId: null,
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [current],
          }),
        }),
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => {
          setPatch = patch;
          return {
            where: () => ({
              returning: async () => [
                {
                  ...current,
                  updatedAt: patch.updatedAt,
                },
              ],
            }),
          };
        },
      }),
    };
    try {
      const result = await saveSpaceQuestDraft(
        {
          spaceSlug: 'sandbox',
          authorPersonId: 7,
          id: 9,
          expectedUpdatedAt: currentAt.toISOString(),
          payload,
        },
        { db } as DbConfig,
      );
      expect(result.ok).toBe(true);
      expect(setPatch?.updatedAt).toBeInstanceOf(Date);
      expect((setPatch?.updatedAt as Date).getTime()).toBe(
        currentAt.getTime() + 1,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
