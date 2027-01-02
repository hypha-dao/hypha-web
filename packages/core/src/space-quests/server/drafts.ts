import { and, desc, eq } from 'drizzle-orm';
import { people, spaceQuestDrafts } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { findSpaceShellBySlug } from '../../space/server/queries';
import {
  schemaQuestCreateDraftPayload,
  type schemaSaveQuestDraft,
} from '../validation';
import { newQuestUid } from '../quest-uid';
import { storedQuestChatRoomId } from '../quest-room-id';
import type { z } from 'zod';

export type QuestDraftListItem = {
  id: number;
  /** Permanent quest id, shared with the first quest made from this draft. */
  uid: string;
  name: string;
  updatedAt: string;
  authorPersonId: number;
  authorName: string;
  chatRoomId: string | null;
};

export type QuestDraftRecord = QuestDraftListItem & {
  payload: z.infer<typeof schemaQuestCreateDraftPayload>;
};

export type SaveQuestDraftResult =
  | { ok: true; draft: QuestDraftRecord }
  | {
      ok: false;
      error: 'not_found' | 'conflict' | 'invalid_input';
      draft?: QuestDraftRecord;
    };

export type DeleteQuestDraftResult =
  | { ok: true }
  | { ok: false; error: 'not_found' | 'forbidden' };

/**
 * A draft is listed for the person who created it and for space members they
 * invited onto it (participants / selected lead). Unshared drafts stay private.
 */
export function questDraftVisibleToViewer(
  viewerPersonId: number,
  draft: {
    authorPersonId: number;
    payload?: unknown;
  },
): boolean {
  if (draft.authorPersonId === viewerPersonId) return true;
  const parsed = schemaQuestCreateDraftPayload.safeParse(draft.payload);
  if (!parsed.success) return false;
  if (parsed.data.draft.selectedLeadPersonId === viewerPersonId) return true;
  return parsed.data.draft.members.some(
    (member) => member.personId === viewerPersonId,
  );
}

function authorDisplayName(row: {
  authorName: string | null;
  authorSurname: string | null;
  authorNickname: string | null;
}): string {
  const full = [row.authorName, row.authorSurname]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' ');
  return full || row.authorNickname?.trim() || 'Space Member';
}

function listItem(row: {
  id: number;
  uid: string;
  name: string;
  updatedAt: Date;
  authorPersonId: number;
  authorName: string | null;
  authorSurname: string | null;
  authorNickname: string | null;
  chatRoomId: string | null;
}): QuestDraftListItem {
  return {
    id: row.id,
    uid: row.uid,
    name: row.name,
    updatedAt: row.updatedAt.toISOString(),
    authorPersonId: row.authorPersonId,
    authorName: authorDisplayName(row),
    chatRoomId: storedQuestChatRoomId(row.chatRoomId),
  };
}

function recordFromRow(
  row: {
    id: number;
    uid: string;
    name: string;
    updatedAt: Date;
    authorPersonId: number;
    chatRoomId: string | null;
    payload: unknown;
  },
  peopleRow: {
    name: string | null;
    surname: string | null;
    nickname: string | null;
  } | null,
  payload: z.infer<typeof schemaQuestCreateDraftPayload>,
): QuestDraftRecord {
  return {
    ...listItem({
      id: row.id,
      uid: row.uid,
      name: row.name,
      updatedAt: row.updatedAt,
      authorPersonId: row.authorPersonId,
      authorName: peopleRow?.name ?? null,
      authorSurname: peopleRow?.surname ?? null,
      authorNickname: peopleRow?.nickname ?? null,
      chatRoomId: row.chatRoomId,
    }),
    payload,
  };
}

const draftSelect = {
  id: spaceQuestDrafts.id,
  uid: spaceQuestDrafts.uid,
  name: spaceQuestDrafts.name,
  updatedAt: spaceQuestDrafts.updatedAt,
  authorPersonId: spaceQuestDrafts.authorPersonId,
  chatRoomId: spaceQuestDrafts.chatRoomId,
  payload: spaceQuestDrafts.payload,
  authorName: people.name,
  authorSurname: people.surname,
  authorNickname: people.nickname,
};

export async function listSpaceQuestDrafts(
  { spaceSlug, viewerPersonId }: { spaceSlug: string; viewerPersonId: number },
  { db }: DbConfig,
): Promise<QuestDraftListItem[] | null> {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return null;
  const rows = await db
    .select({
      id: spaceQuestDrafts.id,
      uid: spaceQuestDrafts.uid,
      name: spaceQuestDrafts.name,
      updatedAt: spaceQuestDrafts.updatedAt,
      authorPersonId: spaceQuestDrafts.authorPersonId,
      chatRoomId: spaceQuestDrafts.chatRoomId,
      payload: spaceQuestDrafts.payload,
      authorName: people.name,
      authorSurname: people.surname,
      authorNickname: people.nickname,
    })
    .from(spaceQuestDrafts)
    .innerJoin(people, eq(people.id, spaceQuestDrafts.authorPersonId))
    .where(eq(spaceQuestDrafts.spaceId, space.id))
    .orderBy(desc(spaceQuestDrafts.updatedAt));
  return rows
    .filter((row) =>
      questDraftVisibleToViewer(viewerPersonId, {
        authorPersonId: row.authorPersonId,
        payload: row.payload,
      }),
    )
    .map(listItem);
}

export async function getSpaceQuestDraft(
  {
    spaceSlug,
    draftId,
    viewerPersonId,
  }: { spaceSlug: string; draftId: number; viewerPersonId?: number },
  { db, forUpdate }: DbConfig & { forUpdate?: boolean },
): Promise<QuestDraftRecord | null> {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return null;
  const query = db
    .select(draftSelect)
    .from(spaceQuestDrafts)
    .innerJoin(people, eq(people.id, spaceQuestDrafts.authorPersonId))
    .where(
      and(
        eq(spaceQuestDrafts.id, draftId),
        eq(spaceQuestDrafts.spaceId, space.id),
      ),
    )
    .limit(1);
  const [row] = forUpdate ? await query.for('update') : await query;
  if (!row) return null;
  const payload = schemaQuestCreateDraftPayload.safeParse(row.payload);
  if (!payload.success) return null;
  const record = recordFromRow(
    row,
    {
      name: row.authorName,
      surname: row.authorSurname,
      nickname: row.authorNickname,
    },
    payload.data,
  );
  if (
    viewerPersonId != null &&
    !questDraftVisibleToViewer(viewerPersonId, record)
  ) {
    return null;
  }
  return record;
}

export async function saveSpaceQuestDraft(
  {
    spaceSlug,
    authorPersonId,
    id,
    payload,
    expectedUpdatedAt,
  }: {
    spaceSlug: string;
    authorPersonId: number;
    id?: number;
    payload: z.infer<typeof schemaSaveQuestDraft>['payload'];
    expectedUpdatedAt?: string;
  },
  { db }: DbConfig,
): Promise<SaveQuestDraftResult> {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return { ok: false, error: 'not_found' };
  const name = payload.draft.name.trim().slice(0, 160);
  const now = new Date();
  if (id) {
    const [current] = await db
      .select()
      .from(spaceQuestDrafts)
      .where(
        and(
          eq(spaceQuestDrafts.id, id),
          eq(spaceQuestDrafts.spaceId, space.id),
        ),
      )
      .limit(1);
    if (!current) return { ok: false, error: 'not_found' };
    if (!questDraftVisibleToViewer(authorPersonId, current)) {
      return { ok: false, error: 'not_found' };
    }
    if (!expectedUpdatedAt) {
      return { ok: false, error: 'invalid_input' };
    }
    if (current.updatedAt.toISOString() !== expectedUpdatedAt) {
      const parsed = schemaQuestCreateDraftPayload.safeParse(current.payload);
      if (!parsed.success) return { ok: false, error: 'not_found' };
      const [author] = await db
        .select({
          name: people.name,
          surname: people.surname,
          nickname: people.nickname,
        })
        .from(people)
        .where(eq(people.id, current.authorPersonId))
        .limit(1);
      return {
        ok: false,
        error: 'conflict',
        draft: recordFromRow(current, author ?? null, parsed.data),
      };
    }
    const updateFilter = and(
      eq(spaceQuestDrafts.id, id),
      eq(spaceQuestDrafts.spaceId, space.id),
      eq(spaceQuestDrafts.updatedAt, current.updatedAt),
    );
    const nextUpdatedAt = new Date(
      Math.max(now.getTime(), current.updatedAt.getTime() + 1),
    );
    const [updated] = await db
      .update(spaceQuestDrafts)
      .set({
        name,
        payload: payload as Record<string, unknown>,
        updatedAt: nextUpdatedAt,
      })
      .where(updateFilter)
      .returning();
    if (!updated) {
      const latest = await getSpaceQuestDraft(
        { spaceSlug, draftId: id, viewerPersonId: authorPersonId },
        { db },
      );
      if (!latest) return { ok: false, error: 'not_found' };
      return { ok: false, error: 'conflict', draft: latest };
    }
    const [author] = await db
      .select({
        name: people.name,
        surname: people.surname,
        nickname: people.nickname,
      })
      .from(people)
      .where(eq(people.id, updated.authorPersonId))
      .limit(1);
    return { ok: true, draft: recordFromRow(updated, author ?? null, payload) };
  }
  const [created] = await db
    .insert(spaceQuestDrafts)
    .values({
      uid: newQuestUid(),
      spaceId: space.id,
      authorPersonId,
      name,
      payload: payload as Record<string, unknown>,
      updatedAt: now,
    })
    .returning();
  if (!created) return { ok: false, error: 'not_found' };
  const [author] = await db
    .select({
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
    })
    .from(people)
    .where(eq(people.id, created.authorPersonId))
    .limit(1);
  return { ok: true, draft: recordFromRow(created, author ?? null, payload) };
}

export async function deleteSpaceQuestDraft(
  {
    spaceSlug,
    draftId,
    actorPersonId,
  }: { spaceSlug: string; draftId: number; actorPersonId: number },
  { db }: DbConfig,
): Promise<DeleteQuestDraftResult | null> {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return null;
  const [current] = await db
    .select({
      id: spaceQuestDrafts.id,
      authorPersonId: spaceQuestDrafts.authorPersonId,
      payload: spaceQuestDrafts.payload,
    })
    .from(spaceQuestDrafts)
    .where(
      and(
        eq(spaceQuestDrafts.id, draftId),
        eq(spaceQuestDrafts.spaceId, space.id),
      ),
    )
    .limit(1);
  if (!current) return { ok: false, error: 'not_found' };
  if (current.authorPersonId !== actorPersonId) {
    if (!questDraftVisibleToViewer(actorPersonId, current)) {
      return { ok: false, error: 'not_found' };
    }
    return { ok: false, error: 'forbidden' };
  }
  await db
    .delete(spaceQuestDrafts)
    .where(
      and(
        eq(spaceQuestDrafts.id, draftId),
        eq(spaceQuestDrafts.spaceId, space.id),
        eq(spaceQuestDrafts.authorPersonId, actorPersonId),
      ),
    );
  return { ok: true };
}

/**
 * Removes the draft the publisher saw. Returns its stored room, if any.
 * A newer revision is left in place (`null`).
 */
export async function consumeSpaceQuestDraft(
  {
    spaceId,
    draftId,
    expectedUpdatedAt,
  }: { spaceId: number; draftId: number; expectedUpdatedAt: string },
  { db }: DbConfig,
): Promise<{ chatRoomId: string | null } | null> {
  const [current] = await db
    .select({
      chatRoomId: spaceQuestDrafts.chatRoomId,
      updatedAt: spaceQuestDrafts.updatedAt,
    })
    .from(spaceQuestDrafts)
    .where(
      and(
        eq(spaceQuestDrafts.id, draftId),
        eq(spaceQuestDrafts.spaceId, spaceId),
      ),
    )
    .limit(1);
  if (!current) return null;
  if (current.updatedAt.toISOString() !== expectedUpdatedAt) return null;
  // DatabaseInstance is a driver union; Drizzle drops `.returning(fields)`.
  const deleted = await (
    db
      .delete(spaceQuestDrafts)
      .where(
        and(
          eq(spaceQuestDrafts.id, draftId),
          eq(spaceQuestDrafts.spaceId, spaceId),
          eq(spaceQuestDrafts.updatedAt, current.updatedAt),
        ),
      ) as unknown as {
      returning(fields: {
        chatRoomId: typeof spaceQuestDrafts.chatRoomId;
      }): Promise<Array<{ chatRoomId: string | null }>>;
    }
  ).returning({ chatRoomId: spaceQuestDrafts.chatRoomId });
  if (!deleted[0]) return null;
  return { chatRoomId: storedQuestChatRoomId(deleted[0].chatRoomId) };
}
