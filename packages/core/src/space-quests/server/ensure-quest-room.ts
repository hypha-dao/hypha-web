import 'server-only';

import { and, eq } from 'drizzle-orm';
import {
  documents,
  spaceQuestDrafts,
  spaceQuestMembers,
  spaceQuests,
} from '@hypha-platform/storage-postgres';

import {
  createBotOwnedRoom,
  joinMatrixUserToRoom,
} from '../../matrix/server/room-membership';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixSendStateEvent,
} from '../../matrix/server/matrix-http-client';
import { GROUP_ROOM_ARCHIVED_STATE } from '../../matrix/group-room';
import { resolvePersonMatrixUserId } from '../../matrix/server/person-matrix-user-id';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { DatabaseInstance } from '../../common/server/types';
import {
  isExpiredQuestRoomClaim,
  isLiveQuestRoomClaim,
  storedQuestChatRoomId,
} from '../quest-room-id';
import {
  linkDocumentChatRoomIfNone,
  linkQuestDraftRoomIfNone,
  linkQuestRoomIfNone,
  replaceExpiredQuestDraftRoomClaim,
  replaceExpiredQuestRoomClaim,
} from './link-quest-room';
import { findSpaceShellBySlug } from '../../space/server/queries';
import { questDraftVisibleToViewer } from './drafts';

export type EnsureQuestRoomResult =
  | { ok: true; roomId: string; created: boolean }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'admin_lookup_failed'
        | 'create_failed'
        | 'link_failed'
        | 'provisioning';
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
        await joinMatrixUserToRoom({ roomId: room, matrixUserId });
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
  return createBotOwnedRoom({
    title: title.trim() || 'Quest',
    grantPl100ToMatrixUserId: admin,
    roomType: HYPHA_ROOM_TYPES.quest,
  });
}

/** Best-effort archive of a room created in a lost first-writer race. */
export async function discardUnusedCreatedRoom({
  unusedRoomId,
  keptRoomId,
}: {
  unusedRoomId: string;
  keptRoomId: string | null;
}): Promise<void> {
  console.warn('[quest-room] unused created room left unlinked', {
    unusedRoomId,
    keptRoomId,
  });
  try {
    const homeserver = getMatrixHomeserverUrl();
    const botToken = getMatrixBotAsToken();
    if (!homeserver || !botToken) return;
    await matrixSendStateEvent(
      unusedRoomId,
      GROUP_ROOM_ARCHIVED_STATE,
      '',
      { archived: true, reason: 'unused_link_race', keptRoomId },
      botToken,
      homeserver,
    );
  } catch (error) {
    console.warn('[quest-room] unused created room was not archived', {
      unusedRoomId,
      keptRoomId,
      error: error instanceof Error ? error.message : error,
    });
  }
}

async function copyQuestRoomToDocument(
  { documentId, questRoomId }: { documentId: number; questRoomId: string },
  { db }: { db: DatabaseInstance },
): Promise<void> {
  const copy = await linkDocumentChatRoomIfNone(
    { documentId, roomId: questRoomId },
    { db },
  );
  const kept = storedQuestChatRoomId(copy.roomId);
  if (!copy.linked && kept && kept !== questRoomId) {
    console.warn('[quest-room] document already holds a different room', {
      documentId,
      questRoomId,
      documentRoomId: kept,
    });
  }
}

async function attachCreatedQuestRoom(
  {
    questId,
    spaceId,
    storedRaw,
    roomId,
  }: {
    questId: number;
    spaceId: number;
    storedRaw: string | null | undefined;
    roomId: string;
  },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  if (isExpiredQuestRoomClaim(storedRaw)) {
    return replaceExpiredQuestRoomClaim(
      {
        questId,
        spaceId,
        expiredClaim: storedRaw!.trim(),
        roomId,
      },
      { db },
    );
  }
  return linkQuestRoomIfNone({ questId, spaceId, roomId }, { db });
}

async function attachCreatedDraftRoom(
  {
    draftId,
    spaceId,
    storedRaw,
    roomId,
  }: {
    draftId: number;
    spaceId: number;
    storedRaw: string | null | undefined;
    roomId: string;
  },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  if (isExpiredQuestRoomClaim(storedRaw)) {
    return replaceExpiredQuestDraftRoomClaim(
      {
        draftId,
        spaceId,
        expiredClaim: storedRaw!.trim(),
        roomId,
      },
      { db },
    );
  }
  return linkQuestDraftRoomIfNone({ draftId, spaceId, roomId }, { db });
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
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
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
      await copyQuestRoomToDocument(
        { documentId: quest.proposalDocumentId, questRoomId: stored },
        { db },
      );
    }
    return { ok: true, roomId: stored, created: false };
  }

  if (isLiveQuestRoomClaim(quest.chatRoomId)) {
    return { ok: false, reason: 'provisioning' };
  }

  if (quest.proposalDocumentId != null) {
    const [doc] = await db
      .select({ chatRoomId: documents.chatRoomId })
      .from(documents)
      .where(eq(documents.id, quest.proposalDocumentId))
      .limit(1);
    const documentRoom = storedQuestChatRoomId(doc?.chatRoomId);
    if (documentRoom) {
      const link = isExpiredQuestRoomClaim(quest.chatRoomId)
        ? await replaceExpiredQuestRoomClaim(
            {
              questId: quest.id,
              spaceId: quest.spaceId,
              expiredClaim: quest.chatRoomId!.trim(),
              roomId: documentRoom,
            },
            { db },
          )
        : await linkQuestRoomIfNone(
            {
              questId: quest.id,
              spaceId: quest.spaceId,
              roomId: documentRoom,
            },
            { db },
          );
      if (link.linked) {
        return { ok: true, roomId: documentRoom, created: false };
      }
      const winner = storedQuestChatRoomId(link.roomId);
      if (winner) return { ok: true, roomId: winner, created: false };
      if (isLiveQuestRoomClaim(link.roomId)) {
        return { ok: false, reason: 'provisioning' };
      }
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
    link = await attachCreatedQuestRoom(
      {
        questId: quest.id,
        spaceId: quest.spaceId,
        storedRaw: quest.chatRoomId,
        roomId: created.roomId,
      },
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
    await discardUnusedCreatedRoom({
      unusedRoomId: created.roomId,
      keptRoomId: null,
    });
    return { ok: false, reason: 'link_failed' };
  }
  if (!link.linked && link.roomId !== created.roomId) {
    await discardUnusedCreatedRoom({
      unusedRoomId: created.roomId,
      keptRoomId: roomId,
    });
  }
  if (quest.proposalDocumentId != null) {
    await copyQuestRoomToDocument(
      { documentId: quest.proposalDocumentId, questRoomId: roomId },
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
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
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

  if (isLiveQuestRoomClaim(draft.chatRoomId)) {
    return { ok: false, reason: 'provisioning' };
  }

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
    link = await attachCreatedDraftRoom(
      {
        draftId: draft.id,
        spaceId: draft.spaceId,
        storedRaw: draft.chatRoomId,
        roomId: created.roomId,
      },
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
    await discardUnusedCreatedRoom({
      unusedRoomId: created.roomId,
      keptRoomId: null,
    });
    return { ok: false, reason: 'link_failed' };
  }
  if (!link.linked && link.roomId !== created.roomId) {
    await discardUnusedCreatedRoom({
      unusedRoomId: created.roomId,
      keptRoomId: roomId,
    });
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
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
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

/** Opens the draft room for a viewer who can see it, and invites the author and opener. */
export async function openQuestDraftDiscussionRoom(
  {
    spaceSlug,
    draftId,
    actorPersonId,
  }: { spaceSlug: string; draftId: number; actorPersonId?: number },
  { db }: { db: DatabaseInstance },
): Promise<EnsureQuestRoomResult> {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return { ok: false, reason: 'not_found' };
  const [draft] = await db
    .select({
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
  if (
    !draft ||
    actorPersonId == null ||
    !questDraftVisibleToViewer(actorPersonId, draft)
  ) {
    return { ok: false, reason: 'not_found' };
  }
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
  await inviteQuestChatMembers(
    {
      roomId: room.roomId,
      personIds: [draft.authorPersonId, actorPersonId],
    },
    { db },
  );
  return room;
}
