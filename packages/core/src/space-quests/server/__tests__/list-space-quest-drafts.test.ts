import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug: vi.fn(async () => ({ id: 3, slug: 'sandbox' })),
}));

import { findSpaceShellBySlug } from '../../../space/server/queries';
import {
  consumeSpaceQuestDraft,
  deleteSpaceQuestDraft,
  getSpaceQuestDraft,
  listSpaceQuestDrafts,
  questDraftVisibleToViewer,
} from '../drafts';
import type { DbConfig } from '../../../common/server/types';

const VIEWER = 7;
const AUTHOR = 8;
const OTHER = 9;
const HIDDEN_DRAFT_ID = 987_654_321;

function payload(overrides?: {
  members?: Array<{ personId: number | null; memberName: string }>;
  selectedLeadPersonId?: number | null;
  name?: string;
}) {
  return {
    draft: {
      name: overrides?.name ?? 'Garden',
      goal: 'Grow food',
      scopeIn: [],
      scopeOut: [],
      scopeInMarkdown: '',
      scopeOutMarkdown: '',
      successCriteria: '',
      rewards: [],
      milestones: [],
      leadName: '',
      selectedLeadPersonId: overrides?.selectedLeadPersonId ?? null,
      members: (overrides?.members ?? []).map((member) => ({
        personId: member.personId,
        memberName: member.memberName,
        responsibilities: [],
      })),
      targetDate: null,
    },
    messages: [],
    step: 0,
    pending: null,
  };
}

function row(input: {
  id: number;
  authorPersonId: number;
  name: string;
  payload: ReturnType<typeof payload>;
}) {
  return {
    id: input.id,
    uid: `quest_${input.id}`,
    name: input.name,
    updatedAt: new Date('2026-12-12T08:00:00.000Z'),
    authorPersonId: input.authorPersonId,
    chatRoomId: null,
    payload: input.payload,
    authorName: input.authorPersonId === VIEWER ? 'Ada' : 'Grace',
    authorSurname: input.authorPersonId === VIEWER ? 'Lovelace' : 'Hopper',
    authorNickname: null,
  };
}

const ownDraft = row({
  id: 4,
  authorPersonId: VIEWER,
  name: 'Own draft',
  payload: payload({ name: 'Own draft' }),
});

const sharedDraft = row({
  id: 5,
  authorPersonId: AUTHOR,
  name: 'Shared draft',
  payload: payload({
    name: 'Shared draft',
    members: [{ personId: VIEWER, memberName: 'Ada Lovelace' }],
  }),
});

const leadSharedDraft = row({
  id: 6,
  authorPersonId: AUTHOR,
  name: 'Lead shared',
  payload: payload({
    name: 'Lead shared',
    selectedLeadPersonId: VIEWER,
  }),
});

const unsharedDraft = row({
  id: HIDDEN_DRAFT_ID,
  authorPersonId: AUTHOR,
  name: 'Unshared draft',
  payload: payload({ name: 'Unshared draft' }),
});

function listDb(rows: unknown[]): DbConfig['db'] {
  return {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            orderBy: async () => rows,
          }),
        }),
      }),
    }),
  } as DbConfig['db'];
}

function getDb(found: unknown | undefined): DbConfig['db'] {
  return {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: async () => (found ? [found] : []),
          }),
        }),
      }),
    }),
  } as DbConfig['db'];
}

describe('questDraftVisibleToViewer', () => {
  it('the author sees their own draft', () => {
    expect(
      questDraftVisibleToViewer(VIEWER, {
        authorPersonId: VIEWER,
        payload: payload(),
      }),
    ).toBe(true);
  });

  it('a collaborator listed as a participant sees the shared draft', () => {
    expect(
      questDraftVisibleToViewer(VIEWER, {
        authorPersonId: AUTHOR,
        payload: payload({
          members: [{ personId: VIEWER, memberName: 'Ada Lovelace' }],
        }),
      }),
    ).toBe(true);
  });

  it('the selected lead sees the shared draft', () => {
    expect(
      questDraftVisibleToViewer(VIEWER, {
        authorPersonId: AUTHOR,
        payload: payload({ selectedLeadPersonId: VIEWER }),
      }),
    ).toBe(true);
  });

  it('another member does not see an unshared draft', () => {
    expect(
      questDraftVisibleToViewer(OTHER, {
        authorPersonId: AUTHOR,
        payload: payload({
          members: [{ personId: VIEWER, memberName: 'Ada Lovelace' }],
        }),
      }),
    ).toBe(false);
  });
});

describe('listSpaceQuestDrafts', () => {
  beforeEach(() => {
    vi.mocked(findSpaceShellBySlug).mockResolvedValue({
      id: 3,
      slug: 'sandbox',
    } as never);
  });

  it('the owner sees their own drafts and not an unshared draft', async () => {
    const drafts = await listSpaceQuestDrafts(
      { spaceSlug: 'sandbox', viewerPersonId: VIEWER },
      { db: listDb([ownDraft, unsharedDraft]) },
    );
    expect(drafts?.map((draft) => draft.id)).toEqual([4]);
    expect(drafts?.map((draft) => draft.uid)).toEqual(['quest_4']);
    expect(drafts?.some((draft) => draft.id === HIDDEN_DRAFT_ID)).toBe(false);
  });

  it('a collaborator sees a shared draft they were invited onto', async () => {
    const drafts = await listSpaceQuestDrafts(
      { spaceSlug: 'sandbox', viewerPersonId: VIEWER },
      { db: listDb([sharedDraft, leadSharedDraft, unsharedDraft]) },
    );
    expect(drafts?.map((draft) => draft.id).sort()).toEqual([5, 6]);
    expect(JSON.stringify(drafts)).not.toContain(String(HIDDEN_DRAFT_ID));
  });

  it('another member does not see an unshared draft', async () => {
    const drafts = await listSpaceQuestDrafts(
      { spaceSlug: 'sandbox', viewerPersonId: OTHER },
      { db: listDb([ownDraft, sharedDraft, unsharedDraft]) },
    );
    expect(drafts).toEqual([]);
  });
});

describe('getSpaceQuestDraft visibility', () => {
  beforeEach(() => {
    vi.mocked(findSpaceShellBySlug).mockResolvedValue({
      id: 3,
      slug: 'sandbox',
    } as never);
  });

  it('opens a shared draft for a collaborator and hides an unshared one', async () => {
    await expect(
      getSpaceQuestDraft(
        { spaceSlug: 'sandbox', draftId: 5, viewerPersonId: VIEWER },
        { db: getDb(sharedDraft) },
      ),
    ).resolves.toMatchObject({
      id: 5,
      uid: 'quest_5',
      name: 'Shared draft',
    });
    await expect(
      getSpaceQuestDraft(
        {
          spaceSlug: 'sandbox',
          draftId: HIDDEN_DRAFT_ID,
          viewerPersonId: OTHER,
        },
        { db: getDb(unsharedDraft) },
      ),
    ).resolves.toBeNull();
  });
});

function deleteDb(found: unknown | undefined) {
  const del = vi.fn(async () => undefined);
  return {
    db: {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => (found ? [found] : []),
          }),
        }),
      }),
      delete: vi.fn(() => ({
        where: del,
      })),
    } as DbConfig['db'],
    del,
  };
}

describe('deleteSpaceQuestDraft visibility', () => {
  beforeEach(() => {
    vi.mocked(findSpaceShellBySlug).mockResolvedValue({
      id: 3,
      slug: 'sandbox',
    } as never);
  });

  it('returns not_found when another member cannot see the draft', async () => {
    const { db, del } = deleteDb(unsharedDraft);
    await expect(
      deleteSpaceQuestDraft(
        {
          spaceSlug: 'sandbox',
          draftId: HIDDEN_DRAFT_ID,
          actorPersonId: OTHER,
        },
        { db },
      ),
    ).resolves.toEqual({ ok: false, error: 'not_found' });
    expect(del).not.toHaveBeenCalled();
  });

  it('returns forbidden when a collaborator can see the draft but is not the author', async () => {
    const { db, del } = deleteDb(sharedDraft);
    await expect(
      deleteSpaceQuestDraft(
        { spaceSlug: 'sandbox', draftId: 5, actorPersonId: VIEWER },
        { db },
      ),
    ).resolves.toEqual({ ok: false, error: 'forbidden' });
    expect(del).not.toHaveBeenCalled();
  });
});

describe('consumeSpaceQuestDraft', () => {
  const MATCHING_AT = '2026-12-12T08:00:00.000Z';

  function consumeDb(
    row: { chatRoomId: string | null; updatedAt: Date }[],
    deleted?: { chatRoomId: string | null }[],
  ) {
    const returning = vi.fn(
      async () =>
        deleted ?? (row[0] ? [{ chatRoomId: row[0].chatRoomId }] : []),
    );
    const where = vi.fn(() => ({ returning }));
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => row,
          }),
        }),
      }),
      delete: vi.fn(() => ({
        where,
      })),
    } as DbConfig['db'];
    return { db, where, returning };
  }

  it('deletes the row when the version still matches', async () => {
    const { db, where } = consumeDb([
      {
        chatRoomId: '!draft:example.org',
        updatedAt: new Date(MATCHING_AT),
      },
    ]);

    await expect(
      consumeSpaceQuestDraft(
        { spaceId: 3, draftId: 99, expectedUpdatedAt: MATCHING_AT },
        { db },
      ),
    ).resolves.toEqual({ chatRoomId: '!draft:example.org' });
    expect(where).toHaveBeenCalled();
  });

  it('returns the room stored on the deleted row, not the earlier SELECT', async () => {
    const { db } = consumeDb(
      [
        {
          chatRoomId: null,
          updatedAt: new Date(MATCHING_AT),
        },
      ],
      [{ chatRoomId: '!late:example.org' }],
    );

    await expect(
      consumeSpaceQuestDraft(
        { spaceId: 3, draftId: 99, expectedUpdatedAt: MATCHING_AT },
        { db },
      ),
    ).resolves.toEqual({ chatRoomId: '!late:example.org' });
  });

  it('leaves a newer revision in place', async () => {
    const { db, where } = consumeDb([
      {
        chatRoomId: '!draft:example.org',
        updatedAt: new Date('2026-12-12T09:00:00.000Z'),
      },
    ]);

    await expect(
      consumeSpaceQuestDraft(
        { spaceId: 3, draftId: 99, expectedUpdatedAt: MATCHING_AT },
        { db },
      ),
    ).resolves.toBeNull();
    expect(where).not.toHaveBeenCalled();
  });
});
