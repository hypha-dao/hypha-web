import { and, count, desc, eq, sql } from 'drizzle-orm';
import { spaceQuestDrafts } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { newQuestUid } from '../quest-uid';

/**
 * The quest-draft write of an AI client (#2610 batch 4b). The app's own draft save
 * (`saveSpaceQuestDraft`) is left unchanged; this path adds what an AI client needs and the app
 * does not have: a repeated call with the same content returns the first draft, and a person's
 * drafts in one space are capped.
 */
const QUEST_DRAFT_CREATE_LOCK_NAMESPACE = 2610;

export type NewQuestDraft = {
  spaceId: number;
  authorPersonId: number;
  /** The draft's title as the list shows it (the app keeps 160 characters). */
  name: string;
  /** The same payload shape the app's create form saves and reads back. */
  payload: Record<string, unknown>;
};

export type QuestDraftWriteRule = {
  /** A draft of this person and space created this recently with the same content is returned. */
  windowSeconds: number;
  sameContent: (row: { name: string; payload: unknown }) => boolean;
  /** At most this many drafts per person and space; a new one past it is refused. */
  maxDrafts: number;
};

export type QuestDraftWriteResult =
  | { kind: 'created'; id: number }
  | { kind: 'duplicate'; id: number }
  | { kind: 'limit' };

/**
 * Create the draft unless the same person already has a draft with the same content in the same
 * space from within the window (then return that one), or already has `maxDrafts` drafts there.
 * Writes of one person in one space are serialised by a transaction-scoped advisory lock, so two
 * identical calls that arrive together make one draft and the cap cannot be passed by racing.
 */
export async function createQuestDraftUnlessDuplicate(
  draft: NewQuestDraft,
  rule: QuestDraftWriteRule,
  { db }: DbConfig,
): Promise<QuestDraftWriteResult> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${QUEST_DRAFT_CREATE_LOCK_NAMESPACE}, hashtext(${`${draft.spaceId}:${draft.authorPersonId}`}))`,
    );

    const mine = and(
      eq(spaceQuestDrafts.spaceId, draft.spaceId),
      eq(spaceQuestDrafts.authorPersonId, draft.authorPersonId),
    );

    const recent = await tx
      .select({
        id: spaceQuestDrafts.id,
        name: spaceQuestDrafts.name,
        payload: spaceQuestDrafts.payload,
      })
      .from(spaceQuestDrafts)
      .where(
        and(
          mine,
          sql`${spaceQuestDrafts.createdAt} >= now() - make_interval(secs => ${rule.windowSeconds})`,
        ),
      )
      // No row cap: the rate limit and the window keep the candidates few.
      .orderBy(desc(spaceQuestDrafts.createdAt));
    const existing = recent.find((row) => rule.sameContent(row));
    if (existing) return { kind: 'duplicate', id: existing.id };

    const [held] = await tx
      .select({ n: count() })
      .from(spaceQuestDrafts)
      .where(mine);
    if ((held?.n ?? 0) >= rule.maxDrafts) return { kind: 'limit' };

    // Values listed one by one: nothing a caller adds to the input reaches the insert.
    const [row] = await tx
      .insert(spaceQuestDrafts)
      .values({
        uid: newQuestUid(),
        spaceId: draft.spaceId,
        authorPersonId: draft.authorPersonId,
        name: draft.name,
        payload: draft.payload,
        updatedAt: new Date(),
      })
      .returning();
    if (!row) throw new Error('The new quest draft was not stored');
    return { kind: 'created', id: row.id };
  });
}
