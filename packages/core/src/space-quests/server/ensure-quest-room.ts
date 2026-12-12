import 'server-only';

import { and, eq } from 'drizzle-orm';
import {
  documents,
  spaceQuestDrafts,
  spaceQuestMembers,
  spaceQuests,
} from '@hypha-platform/storage-postgres';

import {
  createBotOwnedRoomAction,
  ensureMemberJoinedRoomAction,
} from '../../matrix/server/actions';
import { resolvePersonMatrixUserId } from '../../matrix/server/person-matrix-user-id';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { DatabaseInstance } from '../../server';
import { storedQuestChatRoomId } from '../quest-room-id';
import {
  linkDocumentChatRoomIfNone,
  linkQuestDraftRoomIfNone,
  linkQuestRoomIfNone,
} from './link-quest-room';
import { findSpaceBySlug } from '../../space/server/queries';

export type EnsureQuestRoomResult =
  | { ok: true; roomId: string; created: boolean }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'admin_lookup_failed'
        | 'create_failed'
        | 'link_failed';
    };

async function inviteQuestChatMembers(
  { roomId, personIds }: { roomId: string; personIds: readonly number[] },
  { db }: { db: DatabaseInstance },
): Promise<void> {
  const room = roomId.trim();
  if (!room) return;
  const ids = [
    ...new Set(personIds.filter((id) => Number.isInteger(id) && id > 0)),
  ];
  await Promise.all(
    ids.map(async (personId) => {
      try {
        const matrixUserId = await resolvePersonMatrixUserId(
          { personId },
          { db },
        );
        if (!matrixUserId) return;
        await ensureMemberJoinedRoomAction({ roomId: room, matrixUserId });
      } catch (error) {
        console.warn('[quest-room] member was not added', {
          personId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }),
  );
}

async function createQuestTypedRoom(
  title: string,
  admin: string | undefined,
): Promise<{ roomId: string } | null> {
  return createBotOwnedRoomAction({
    title: title.trim() || 'Quest',
    grantPl100ToMatrixUserId: admin,
    roomType: HYPHA_ROOM_TYPES.quest,
  });
}

/**
 * The discussion room of one quest. Returns the stored room when there is one.
 * Otherwise the bot creates a quest room and it is linked only if the quest
 * still has none. A proposal document that already has a room is reused.
 */
export async function ensureQuestRoom(
  {
    spaceSlug,
    questSlug,
    resolveAdmin,
  }: {
    spaceSlug: string;
    questSlug: string;
    resolveAdmin?: (quest: {
      creatorPersonId: number | null;
      leadPersonId: number | null;
    }) => Promise<string | null | undefined>;
  },
  { db }: { db: DatabaseInstance },
): Promise<EnsureQuestRoomResult> {
  const space = await findSpaceBySlug({ slug: spaceSlug }, { db });
  if (!space) return { ok: false, reason: 'not_found' };

  const [quest] = await db
    .select({
      id: spaceQuests.id,
      spaceId: spaceQuests.spaceId,
      name: spaceQuests.name,
      chatRoomId: spaceQuests.chatRoomId,
      proposalDocumentId: spaceQuests.proposalDocumentId,
      creatorPersonId: spaceQuests.creatorPersonId,
      leadPersonId: spaceQuests.leadPersonId,
    })
    .from(spaceQuests)
    .where(
      and(eq(spaceQuests.spaceId, space.id), eq(spaceQuests.slug, questSlug)),
    )
    .limit(1);
  if (!quest) return { ok: false, reason: 'not_found' };

  const stored = storedQuestChatRoomId(quest.chatRoomId);
  if (stored) {
    if (quest.proposalDocumentId != null) {
      await linkDocumentChatRoomIfNone(
        { documentId: quest.proposalDocumentId, roomId: stored },
        { db },
      );
    }
    return { ok: true, roomId: stored, created: false };
  }

  if (quest.proposalDocumentId != null) {
    const [doc] = await db
      .select({ chatRoomId: documents.chatRoomId })
      .from(documents)
      .where(eq(documents.id, quest.proposalDocumentId))
      .limit(1);
    const documentRoom = storedQuestChatRoomId(doc?.chatRoomId);
    if (documentRoom) {
      const link = await linkQuestRoomIfNone(
        { questId: quest.id, spaceId: quest.spaceId, roomId: documentRoom },
        { db },
      );
      const roomId = storedQuestChatRoomId(link.roomId) ?? documentRoom;
      return { ok: true, roomId, created: false };
    }
  }

  let admin: string | undefined;
  try {
    const account = await resolveAdmin?.({
      creatorPersonId: quest.creatorPersonId,
      leadPersonId: quest.leadPersonId,
    });
    admin = account?.trim() || undefined;
  } catch (error) {
    console.warn('[quest-room] admin account lookup failed', {
      questId: quest.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'admin_lookup_failed' };
  }

  const created = await createQuestTypedRoom(quest.name, admin);
  if (!created) {
    console.warn('[quest-room] room not created', { questId: quest.id });
    return { ok: false, reason: 'create_failed' };
  }

  let link: Awaited<ReturnType<typeof linkQuestRoomIfNone>>;
  try {
    link = await linkQuestRoomIfNone(
      { questId: quest.id, spaceId: quest.spaceId, roomId: created.roomId },
      { db },
    );
  } catch (error) {
    console.warn('[quest-room] link not confirmed', {
      questId: quest.id,
      createdRoomId: created.roomId,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'link_failed' };
  }
  const roomId = storedQuestChatRoomId(link.roomId);
  if (!roomId) {
    console.warn('[quest-room] room not linked: quest gone', {
      questId: quest.id,
      unusedRoomId: created.roomId,
    });
    return { ok: false, reason: 'link_failed' };
  }
  if (quest.proposalDocumentId != null) {
    await linkDocumentChatRoomIfNone(
      { documentId: quest.proposalDocumentId, roomId },
      { db },
    );
  }
  return { ok: true, roomId, created: link.linked };
}

/** The discussion room of one quest draft. */
export async function ensureQuestDraftRoom(
  {
    spaceSlug,
    draftId,
    resolveAdmin,
  }: {
    spaceSlug: string;
    draftId: number;
    resolveAdmin?: (draft: {
      authorPersonId: number;
    }) => Promise<string | null | undefined>;
  },
  { db }: { db: DatabaseInstance },
): Promise<EnsureQuestRoomResult> {
  const space = await findSpaceBySlug({ slug: spaceSlug }, { db });
  if (!space) return { ok: false, reason: 'not_found' };

  const [draft] = await db
    .select({
      id: spaceQuestDrafts.id,
      spaceId: spaceQuestDrafts.spaceId,
      name: spaceQuestDrafts.name,
      chatRoomId: spaceQuestDrafts.chatRoomId,
      authorPersonId: spaceQuestDrafts.authorPersonId,
    })
    .from(spaceQuestDrafts)
    .where(
      and(
        eq(spaceQuestDrafts.id, draftId),
        eq(spaceQuestDrafts.spaceId, space.id),
      ),
    )
    .limit(1);
  if (!draft) return { ok: false, reason: 'not_found' };

  const stored = storedQuestChatRoomId(draft.chatRoomId);
  if (stored) return { ok: true, roomId: stored, created: false };

  let admin: string | undefined;
  try {
    const account = await resolveAdmin?.({
      authorPersonId: draft.authorPersonId,
    });
    admin = account?.trim() || undefined;
  } catch (error) {
    console.warn('[quest-draft-room] admin account lookup failed', {
      draftId: draft.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'admin_lookup_failed' };
  }

  const created = await createQuestTypedRoom(
    draft.name.trim() || 'Quest draft',
    admin,
  );
  if (!created) {
    console.warn('[quest-draft-room] room not created', { draftId: draft.id });
    return { ok: false, reason: 'create_failed' };
  }

  let link: Awaited<ReturnType<typeof linkQuestDraftRoomIfNone>>;
  try {
    link = await linkQuestDraftRoomIfNone(
      { draftId: draft.id, spaceId: draft.spaceId, roomId: created.roomId },
      { db },
    );
  } catch (error) {
    console.warn('[quest-draft-room] link not confirmed', {
      draftId: draft.id,
      createdRoomId: created.roomId,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'link_failed' };
  }
  const roomId = storedQuestChatRoomId(link.roomId);
  if (!roomId) {
    console.warn('[quest-draft-room] room not linked: draft gone', {
      draftId: draft.id,
      unusedRoomId: created.roomId,
    });
    return { ok: false, reason: 'link_failed' };
  }
  return { ok: true, roomId, created: link.linked };
}

/** Opens the quest room for a space member and invites lead + members. */
export async function openQuestDiscussionRoom(
  {
    spaceSlug,
    questSlug,
    actorPersonId,
  }: { spaceSlug: string; questSlug: string; actorPersonId?: number },
  { db }: { db: DatabaseInstance },
): Promise<EnsureQuestRoomResult> {
  const room = await ensureQuestRoom(
    {
      spaceSlug,
      questSlug,
      resolveAdmin: ({ creatorPersonId, leadPersonId }) =>
        resolvePersonMatrixUserId(
          { personId: creatorPersonId ?? leadPersonId ?? 0 },
          { db },
        ),
    },
    { db },
  );
  if (!room.ok) return room;
  const space = await findSpaceBySlug({ slug: spaceSlug }, { db });
  if (!space) return room;
  const [quest] = await db
    .select({
      id: spaceQuests.id,
      leadPersonId: spaceQuests.leadPersonId,
      creatorPersonId: spaceQuests.creatorPersonId,
    })
    .from(spaceQuests)
    .where(
      and(eq(spaceQuests.spaceId, space.id), eq(spaceQuests.slug, questSlug)),
    )
    .limit(1);
  if (quest) {
    const members = await db
      .select({ personId: spaceQuestMembers.personId })
      .from(spaceQuestMembers)
      .where(eq(spaceQuestMembers.questId, quest.id));
    await inviteQuestChatMembers(
      {
        roomId: room.roomId,
        personIds: [
          quest.leadPersonId ?? 0,
          quest.creatorPersonId ?? 0,
          actorPersonId ?? 0,
          ...members.map((member) => member.personId ?? 0),
        ],
      },
      { db },
    );
  }
  return room;
}

/** Opens the draft room for a space member and invites the author and opener. */
export async function openQuestDraftDiscussionRoom(
  {
    spaceSlug,
    draftId,
    actorPersonId,
  }: { spaceSlug: string; draftId: number; actorPersonId?: number },
  { db }: { db: DatabaseInstance },
): Promise<EnsureQuestRoomResult> {
  const room = await ensureQuestDraftRoom(
    {
      spaceSlug,
      draftId,
      resolveAdmin: ({ authorPersonId }) =>
        resolvePersonMatrixUserId({ personId: authorPersonId }, { db }),
    },
    { db },
  );
  if (!room.ok) return room;
  const space = await findSpaceBySlug({ slug: spaceSlug }, { db });
  if (!space) return room;
  const [draft] = await db
    .select({ authorPersonId: spaceQuestDrafts.authorPersonId })
    .from(spaceQuestDrafts)
    .where(
      and(
        eq(spaceQuestDrafts.id, draftId),
        eq(spaceQuestDrafts.spaceId, space.id),
      ),
    )
    .limit(1);
  if (draft) {
    await inviteQuestChatMembers(
      {
        roomId: room.roomId,
        personIds: [draft.authorPersonId, actorPersonId ?? 0],
      },
      { db },
    );
  }
  return room;
}
