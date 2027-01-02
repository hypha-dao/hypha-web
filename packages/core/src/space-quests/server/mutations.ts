import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  documents,
  matrixUserLinks,
  memberships,
  people,
  spaceQuestDeliverables,
  spaceQuestMembers,
  spaceQuestMilestones,
  spaceQuests,
  spaceQuestUpdates,
  type QuestUpdateChangePayload,
} from '@hypha-platform/storage-postgres';
import type {
  DbConfig,
  TransactionalDatabase,
} from '../../common/server/types';
import {
  attachProposalStatusToDocument,
  fetchProposalOutcomeSetsForSpace,
} from '../../governance/server/resolve-document-proposal-status';
import type { Document } from '../../governance/types';
import { computeSpaceMemberEntries } from '../../space/server/get-space-members-roster';
import { findSpaceShellBySlug } from '../../space/server/queries';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixCreateRoom,
  matrixInviteUser,
  matrixKickUser,
  matrixSendTextMessage,
} from '../../matrix/server/matrix-http-client';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import {
  QUEST_DOCUMENT_LABEL,
  RESERVED_QUEST_SLUGS,
  type QuestStatus,
} from '../constants';
import { questChannelOpenedNotice } from '../quest-channel-notice';
import { QUEST_PROPOSAL_ACCEPTED_TEXT } from '../quest-update-author';
import { NEW_QUEST_HEALTH_RECORD } from '../health-display';
import {
  bulletsToMarkdownList,
  canMemberEditQuest,
  claimedProposedQuestActivation,
  embeddedQuestProposalMatchesQuest,
  isViewerQuestLead,
  parseQuestProposalFromDescription,
  slugifyQuestName,
  splitMarkdownLinesToBullets,
  submittedPublicationTermsMatch,
  withoutPlaceholderLeadDuplicates,
} from '../markdown';
import { offRosterQuestPersonIds } from '../roster';
import {
  questDeliverableChange,
  questGoalChange,
  questLeadChange,
  questMemberChange,
  questMilestoneChange,
  questNameChange,
  questRewardChange,
  questScopeChange,
  questScopeChangeText,
  questStatusChange,
  questSuccessChange,
  questChangeIsVisible,
  questTargetDateChange,
  questDomainChange,
} from '../quest-edit-change';
import type { QuestRecord } from '../types';
import type {
  schemaCreateSpaceQuest,
  schemaPatchSpaceQuest,
  schemaPostQuestUpdate,
} from '../validation';
import type { z } from 'zod';
import { getSpaceQuestBySlug } from './queries';
import { insertDraftTasksForMilestones } from './task-mutations';
import { originToColumns, type Origin } from '../../origin';
import {
  consumeSpaceQuestDraft,
  getSpaceQuestDraft,
  type QuestDraftRecord,
} from './drafts';
import {
  linkDocumentChatRoomIfNone,
  linkQuestRoomIfNone,
  replaceDocumentChatRoom,
  replaceExpiredQuestRoomClaim,
  replaceQuestChatRoom,
} from './link-quest-room';
import { isEmptyLeftoverDiscussionRoom } from './empty-leftover-discussion-room';
import { isUniqueViolation } from '../../common/server/unique-violation';
import {
  QUEST_ROOM_CLAIM_PREFIX,
  isExpiredQuestRoomClaim,
  storedQuestChatRoomId,
} from '../quest-room-id';
import { newQuestUid } from '../quest-uid';

/** Every quest writer takes the origin of the path that called it; it never comes from input. */
export type QuestWriteConfig = DbConfig & { origin: Origin };

export type SpaceQuestWriteError =
  | 'not_found'
  | 'forbidden'
  | 'lead_only'
  | 'archived'
  | 'delete_blocked_ratified'
  | 'not_active'
  | 'invalid_input';

export type SpaceQuestWriteResult =
  | { ok: true; quest: QuestRecord; draftConsumed?: boolean }
  | { ok: false; error: SpaceQuestWriteError };

export type CreateSpaceQuestResult =
  | SpaceQuestWriteResult
  | { ok: false; error: 'conflict'; draft: QuestDraftRecord }
  | { ok: false; error: 'terms_mismatch' };

const PROPOSAL_LINK_PATCH_KEYS = new Set([
  'proposalDocumentId',
  'draftId',
  'expectedUpdatedAt',
]);

function isProposalDocumentLinkPatch(
  patch: z.infer<typeof schemaPatchSpaceQuest>,
): patch is z.infer<typeof schemaPatchSpaceQuest> & {
  proposalDocumentId: number;
} {
  return (
    patch.proposalDocumentId != null &&
    Object.keys(patch).every((key) => PROPOSAL_LINK_PATCH_KEYS.has(key))
  );
}

const QUEST_ROOM_HANDOFF_UNCONFIRMED = 'quest-room-handoff-unconfirmed';

/** Partial unique index: one proposed quest per source draft per space. */
const SOURCE_DRAFT_PROPOSED_UNIQUE =
  'space_quests_source_draft_proposed_unique';

function roomHandoffConfirmed(
  result: { linked: boolean; roomId: string | null },
  written: string,
): boolean {
  if (result.linked) return true;
  return (
    storedQuestChatRoomId(result.roomId) === storedQuestChatRoomId(written)
  );
}

async function confirmQuestRoomHandoff(
  {
    questId,
    spaceId,
    roomId,
  }: { questId: number; spaceId: number; roomId: string },
  { db }: DbConfig,
): Promise<void> {
  const result = await linkQuestRoomIfNone(
    { questId, spaceId, roomId },
    { db },
  );
  if (!roomHandoffConfirmed(result, roomId)) {
    throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
  }
}

async function confirmDocumentRoomHandoff(
  { documentId, roomId }: { documentId: number; roomId: string },
  { db }: DbConfig,
): Promise<void> {
  const result = await linkDocumentChatRoomIfNone(
    { documentId, roomId },
    { db },
  );
  if (!roomHandoffConfirmed(result, roomId)) {
    throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
  }
}

async function replaceStoredRoomIfEmptyLeftover(
  storedRoom: string,
  replace: () => Promise<{ roomId: string | null }>,
  draftRoom: string,
): Promise<void> {
  if (!(await isEmptyLeftoverDiscussionRoom(storedRoom))) {
    throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
  }
  const replaced = await replace();
  if (storedQuestChatRoomId(replaced.roomId) !== draftRoom) {
    throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
  }
}

/** Place the draft discussion on the quest and proposal, replacing empty leftovers only. */
async function adoptDraftDiscussionRoom(
  {
    questId,
    spaceId,
    documentId,
    draftRoom,
    questRoom,
    documentRoom,
  }: {
    questId: number;
    spaceId: number;
    documentId?: number | null;
    draftRoom: string;
    questRoom: string | null;
    documentRoom: string | null;
  },
  { db }: DbConfig,
): Promise<void> {
  if (questRoom !== draftRoom) {
    if (questRoom) {
      await replaceStoredRoomIfEmptyLeftover(
        questRoom,
        () =>
          replaceQuestChatRoom({ questId, spaceId, roomId: draftRoom }, { db }),
        draftRoom,
      );
    } else {
      await confirmQuestRoomHandoff(
        { questId, spaceId, roomId: draftRoom },
        { db },
      );
    }
  }
  if (documentId == null) return;
  if (documentRoom === draftRoom) return;
  if (documentRoom) {
    await replaceStoredRoomIfEmptyLeftover(
      documentRoom,
      () => replaceDocumentChatRoom({ documentId, roomId: draftRoom }, { db }),
      draftRoom,
    );
    return;
  }
  await confirmDocumentRoomHandoff({ documentId, roomId: draftRoom }, { db });
}

async function lockStoredChatRoomId(
  {
    table,
    id,
  }: {
    table: typeof spaceQuests | typeof documents;
    id: number;
  },
  { db }: DbConfig,
): Promise<string | null> {
  const [row] = await db
    .select({ chatRoomId: table.chatRoomId })
    .from(table)
    .where(eq(table.id, id))
    .limit(1)
    .for('update');
  return storedQuestChatRoomId(row?.chatRoomId);
}

async function syncQuestAndDocumentRooms(
  {
    spaceId,
    questId,
    documentId,
  }: {
    spaceId: number;
    questId: number;
    documentId: number;
  },
  { db }: DbConfig,
): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      const txDb = tx as DbConfig['db'];
      const questRoom = await lockStoredChatRoomId(
        { table: spaceQuests, id: questId },
        { db: txDb },
      );
      const documentRoom = await lockStoredChatRoomId(
        { table: documents, id: documentId },
        { db: txDb },
      );
      if (questRoom && !documentRoom) {
        await confirmDocumentRoomHandoff(
          { documentId, roomId: questRoom },
          { db: txDb },
        );
      } else if (documentRoom && !questRoom) {
        await confirmQuestRoomHandoff(
          { questId, spaceId, roomId: documentRoom },
          { db: txDb },
        );
      }
      const questAfter = await lockStoredChatRoomId(
        { table: spaceQuests, id: questId },
        { db: txDb },
      );
      const documentAfter = await lockStoredChatRoomId(
        { table: documents, id: documentId },
        { db: txDb },
      );
      if (questAfter || documentAfter) {
        if (questAfter !== documentAfter) {
          throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
        }
      }
    });
    return true;
  } catch {
    return false;
  }
}

async function consumeSourceDraftIfUnchanged(
  {
    spaceId,
    spaceSlug,
    actorPersonId,
    draftId,
    sourceDraftId,
    sourceDraftUpdatedAt,
    questId,
    documentId,
  }: {
    spaceId: number;
    spaceSlug: string;
    actorPersonId: number | null;
    draftId?: number;
    sourceDraftId?: number | null;
    sourceDraftUpdatedAt?: string | null;
    questId: number;
    documentId?: number | null;
  },
  { db }: DbConfig,
): Promise<boolean> {
  if (
    actorPersonId == null ||
    draftId == null ||
    sourceDraftId == null ||
    draftId !== sourceDraftId ||
    !sourceDraftUpdatedAt
  ) {
    return false;
  }
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as DbConfig['db'];
      const questRoom = await lockStoredChatRoomId(
        { table: spaceQuests, id: questId },
        { db: txDb },
      );
      const documentRoom =
        documentId != null
          ? await lockStoredChatRoomId(
              { table: documents, id: documentId },
              { db: txDb },
            )
          : null;
      const visible = await getSpaceQuestDraft(
        { spaceSlug, draftId, viewerPersonId: actorPersonId },
        { db: txDb, forUpdate: true },
      );
      if (!visible) return false;
      const draftRoom = storedQuestChatRoomId(visible.chatRoomId);
      if (draftRoom) {
        // Empty overlay leftovers may be replaced even when a later autosave
        // moved `updatedAt` and consume itself cannot run. A non-empty stored
        // room is never replaced.
        await adoptDraftDiscussionRoom(
          {
            questId,
            spaceId,
            documentId,
            draftRoom,
            questRoom,
            documentRoom,
          },
          { db: txDb },
        );
      } else if (documentId != null) {
        const synced = await syncQuestAndDocumentRooms(
          { spaceId, questId, documentId },
          { db: txDb },
        );
        if (!synced) return false;
      }
      if (visible.updatedAt !== sourceDraftUpdatedAt) return false;
      if (draftRoom) {
        const questAfter = await lockStoredChatRoomId(
          { table: spaceQuests, id: questId },
          { db: txDb },
        );
        const documentAfter =
          documentId != null
            ? await lockStoredChatRoomId(
                { table: documents, id: documentId },
                { db: txDb },
              )
            : questAfter;
        if (questAfter !== draftRoom) {
          throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
        }
        if (documentId != null && documentAfter !== draftRoom) {
          throw new Error(QUEST_ROOM_HANDOFF_UNCONFIRMED);
        }
      }
      const consumed = await consumeSpaceQuestDraft(
        {
          spaceId,
          draftId,
          expectedUpdatedAt: sourceDraftUpdatedAt,
        },
        { db: txDb },
      );
      if (!consumed) throw new Error('quest-consume-aborted');
      return true;
    });
  } catch {
    return false;
  }
}

async function syncProposalRoomsAndConsumeDraft(
  {
    current,
    spaceSlug,
    actorPersonId,
    patch,
    documentId,
  }: {
    current: QuestRecord;
    spaceSlug: string;
    actorPersonId: number | null;
    patch: z.infer<typeof schemaPatchSpaceQuest>;
    documentId: number | null;
  },
  { db }: DbConfig,
): Promise<boolean> {
  const draftConsumed = await consumeSourceDraftIfUnchanged(
    {
      spaceId: current.spaceId,
      spaceSlug,
      actorPersonId,
      draftId: patch.draftId,
      sourceDraftId: current.sourceDraftId ?? null,
      sourceDraftUpdatedAt: current.sourceDraftUpdatedAt ?? null,
      questId: current.id,
      documentId,
    },
    { db },
  );
  if (documentId != null) {
    const synced = await syncQuestAndDocumentRooms(
      {
        spaceId: current.spaceId,
        questId: current.id,
        documentId,
      },
      { db },
    );
    if (!synced && !draftConsumed) return false;
  }
  return draftConsumed;
}

async function resolveUniqueQuestSlug(
  spaceId: number,
  name: string,
  db: DbConfig['db'],
): Promise<string> {
  const base = slugifyQuestName(name);
  const existing = await db
    .select({ slug: spaceQuests.slug })
    .from(spaceQuests)
    .where(eq(spaceQuests.spaceId, spaceId));
  // Static routes under `/quests/` (`new`) and the drafts API names.
  const taken = new Set([
    ...RESERVED_QUEST_SLUGS,
    ...existing.map((r) => r.slug.toLowerCase()),
  ]);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

async function matrixUserIdsForPeople(
  personIds: Array<number | null | undefined>,
  db: DbConfig['db'],
): Promise<Set<string>> {
  const ids = [
    ...new Set(
      personIds.filter((id): id is number => typeof id === 'number' && id > 0),
    ),
  ];
  if (ids.length === 0) return new Set();
  const personRows = await db
    .select({ sub: people.sub })
    .from(people)
    .where(inArray(people.id, ids));
  const subs = personRows
    .map((p) => p.sub?.trim())
    .filter((s): s is string => Boolean(s));
  if (subs.length === 0) return new Set();
  const links = await db
    .select({ matrixUserId: matrixUserLinks.matrixUserId })
    .from(matrixUserLinks)
    .where(inArray(matrixUserLinks.privyUserId, subs));
  return new Set(
    links
      .map((link) => link.matrixUserId?.trim())
      .filter((mxid): mxid is string => Boolean(mxid)),
  );
}

/** Invite added and remove dropped Quest people from the Quest channel. */
async function reconcileQuestChannelMembers({
  roomId,
  beforePersonIds,
  afterPersonIds,
  db,
}: {
  roomId: string;
  beforePersonIds: Array<number | null | undefined>;
  afterPersonIds: Array<number | null | undefined>;
  db: DbConfig['db'];
}): Promise<void> {
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  if (!homeserver || !botToken) return;
  try {
    const [before, after] = await Promise.all([
      matrixUserIdsForPeople(beforePersonIds, db),
      matrixUserIdsForPeople(afterPersonIds, db),
    ]);
    for (const mxid of after) {
      if (before.has(mxid)) continue;
      await matrixInviteUser(roomId, mxid, botToken, homeserver).catch(
        () => undefined,
      );
    }
    for (const mxid of before) {
      if (after.has(mxid)) continue;
      await matrixKickUser(roomId, mxid, botToken, homeserver).catch(
        () => undefined,
      );
    }
  } catch (error) {
    console.warn(
      '[space-quests] Matrix quest channel membership sync skipped:',
      error instanceof Error ? error.message : error,
    );
  }
}

async function invitePeopleToQuestRoom({
  roomId,
  personIds,
  db,
}: {
  roomId: string;
  personIds: Array<number | null | undefined>;
  db: DbConfig['db'];
}): Promise<void> {
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  if (!homeserver || !botToken) return;
  const mxids = await matrixUserIdsForPeople(personIds, db);
  for (const mxid of mxids) {
    await matrixInviteUser(roomId, mxid, botToken, homeserver).catch(
      () => undefined,
    );
  }
}

/**
 * Provision a Matrix quest channel (`kind: quest`) when a Quest proposal is accepted
 * and the quest still has no room (legacy rows). A room carried from the draft or
 * proposal is reused: members are invited, and no second room is created.
 */
async function provisionQuestChannelOnAccept({
  questId,
  currentChatRoomId,
  questName,
  leadPersonId,
  leadName,
  memberPersonIds,
  memberNames,
  db,
}: {
  questId: number;
  currentChatRoomId?: string | null;
  questName: string;
  leadPersonId: number | null;
  leadName: string;
  memberPersonIds: number[];
  memberNames: string[];
  db: DbConfig['db'];
}): Promise<string | null> {
  const existing = storedQuestChatRoomId(currentChatRoomId);
  if (existing) {
    await invitePeopleToQuestRoom({
      roomId: existing,
      personIds: [leadPersonId, ...memberPersonIds],
      db,
    });
    return existing;
  }

  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  if (!homeserver || !botToken) return null;

  if (currentChatRoomId && !isExpiredQuestRoomClaim(currentChatRoomId)) {
    return null;
  }

  const claimToken = `${QUEST_ROOM_CLAIM_PREFIX}${Date.now()}:${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const claimed = await db
    .update(spaceQuests)
    .set({ chatRoomId: claimToken })
    .where(
      and(
        eq(spaceQuests.id, questId),
        currentChatRoomId
          ? eq(spaceQuests.chatRoomId, currentChatRoomId)
          : isNull(spaceQuests.chatRoomId),
      ),
    )
    .returning();
  if (claimed.length === 0) return null;

  try {
    const roomId = await matrixCreateRoom(
      questName,
      botToken,
      homeserver,
      HYPHA_ROOM_TYPES.quest,
    );

    const stored = await db
      .update(spaceQuests)
      .set({ chatRoomId: roomId })
      .where(
        and(
          eq(spaceQuests.id, questId),
          eq(spaceQuests.chatRoomId, claimToken),
        ),
      )
      .returning();
    if (stored.length === 0) {
      console.warn(
        '[space-quests] Quest room claim was lost; orphaned room:',
        roomId,
      );
      return null;
    }

    // Notify ONLY Quest members (Lead + QuestMembers) by inviting only their Matrix accounts
    const mxids = await matrixUserIdsForPeople(
      [leadPersonId, ...memberPersonIds],
      db,
    );
    for (const mxid of mxids) {
      await matrixInviteUser(roomId, mxid, botToken, homeserver).catch(
        () => undefined,
      );
    }

    const acceptedDate = new Date().toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const notice = questChannelOpenedNotice({
      acceptedDate,
      leadName,
      memberNames,
    });
    await matrixSendTextMessage(
      roomId,
      notice.body,
      botToken,
      homeserver,
      notice.extraContent,
    ).catch(() => undefined);

    return roomId;
  } catch (error) {
    try {
      await db
        .update(spaceQuests)
        .set({ chatRoomId: null })
        .where(
          and(
            eq(spaceQuests.id, questId),
            eq(spaceQuests.chatRoomId, claimToken),
          ),
        );
    } catch {
      // Best-effort release; TTL expires stale claims otherwise.
    }
    console.warn(
      '[space-quests] Matrix quest channel provisioning skipped:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

export async function createSpaceQuest(
  {
    spaceSlug,
    input,
    actor,
  }: {
    spaceSlug: string;
    input: z.infer<typeof schemaCreateSpaceQuest>;
    actor?: {
      id?: number | null;
      name?: string | null;
      avatarUrl?: string | null;
    } | null;
  },
  { db, origin }: QuestWriteConfig,
): Promise<CreateSpaceQuestResult> {
  // Checked before anything else: no origin, no write.
  const originColumns = originToColumns(origin);
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return { ok: false, error: 'not_found' };

  const slug = await resolveUniqueQuestSlug(space.id, input.name, db);
  const scopeIn =
    input.scopeIn.length > 0
      ? input.scopeIn
      : splitMarkdownLinesToBullets(input.scopeInMarkdown ?? '');
  const scopeOut =
    input.scopeOut.length > 0
      ? input.scopeOut
      : splitMarkdownLinesToBullets(input.scopeOutMarkdown ?? '');
  const scopeInMarkdown =
    input.scopeInMarkdown?.trim() || bulletsToMarkdownList(scopeIn);
  const scopeOutMarkdown =
    input.scopeOutMarkdown?.trim() || bulletsToMarkdownList(scopeOut);

  const actorName = actor?.name?.trim() || 'Space Member';
  const leadName = input.leadName?.trim() || actorName;
  const leadPersonId =
    input.leadPersonId ?? (leadName === actorName ? actor?.id ?? null : null);
  if (leadPersonId == null) {
    return { ok: false, error: 'invalid_input' };
  }

  if (input.draftId && !input.expectedUpdatedAt) {
    return { ok: false, error: 'invalid_input' };
  }

  const rosterError = await assertPersonIdsAreSpaceMembers({
    spaceSlug,
    spaceId: space.id,
    personIds: [
      leadPersonId,
      ...input.members.map((member) => member.personId),
      ...uniquePositiveIds(
        input.milestones.flatMap((milestone) =>
          (milestone.tasks ?? []).map((task) => task.assigneePersonId),
        ),
      ),
    ],
    actorId: actor?.id ?? null,
    db,
  });
  if (rosterError) return { ok: false, error: rosterError };

  const membersForPublication = withoutPlaceholderLeadDuplicates(
    input.members.length > 0
      ? input.members
      : [
          {
            personId: leadPersonId,
            memberName: leadName,
            memberAvatarUrl: actor?.avatarUrl ?? null,
            roleLabel: 'Lead',
            responsibilities: [],
          },
        ],
  );
  const submittedTerms = {
    name: input.name.trim(),
    goal: input.goal.trim(),
    scopeIn,
    scopeOut,
    scopeInMarkdown,
    scopeOutMarkdown,
    successCriteria: input.successCriteria.trim(),
    rewards: input.rewards.filter(
      (reward) =>
        reward.amount.trim().length > 0 && reward.token.trim().length > 0,
    ),
    targetDate: input.targetDate?.trim() || null,
    leadPersonId,
    leadName,
    members: membersForPublication,
    milestones: input.milestones,
    deliverables: input.deliverables ?? [],
  };

  let createdSlug: string | null = null;
  let createdId: number | null = null;
  let reusedExisting = false;
  let inheritedRoomId: string | null = null;
  let writeError: SpaceQuestWriteError | null = null;
  let writeConflictDraft: QuestDraftRecord | null = null;
  let uniqueRace = false;
  await db
    .transaction(async (tx) => {
      let questUid = newQuestUid();
      let sourceDraftId: number | null = null;
      let sourceDraftUpdatedAt: Date | null = null;
      if (input.draftId) {
        const draft = await getSpaceQuestDraft(
          {
            spaceSlug,
            draftId: input.draftId,
            viewerPersonId: actor?.id ?? undefined,
          },
          { db: tx as DbConfig['db'], forUpdate: true },
        );
        if (!draft) {
          writeError = 'not_found';
          throw new Error('quest-create-aborted');
        }
        if (draft.updatedAt !== input.expectedUpdatedAt) {
          writeConflictDraft = draft;
          throw new Error('quest-create-aborted');
        }
        inheritedRoomId = storedQuestChatRoomId(draft.chatRoomId);
        sourceDraftId = draft.id;
        sourceDraftUpdatedAt = new Date(draft.updatedAt);
        // Resume any unpublished quest from this draft, even if an autosave
        // moved `updatedAt` after the first POST 201. Do not rewrite
        // `sourceDraftUpdatedAt` — consume must still match the published
        // revision.
        const existingForDraft = await tx
          .select({
            id: spaceQuests.id,
            slug: spaceQuests.slug,
            chatRoomId: spaceQuests.chatRoomId,
            sourceDraftUpdatedAt: spaceQuests.sourceDraftUpdatedAt,
            creatorPersonId: spaceQuests.creatorPersonId,
            leadPersonId: spaceQuests.leadPersonId,
          })
          .from(spaceQuests)
          .where(
            and(
              eq(spaceQuests.spaceId, space.id),
              eq(spaceQuests.sourceDraftId, draft.id),
              eq(spaceQuests.status, 'proposed'),
            ),
          );
        const existing =
          existingForDraft.find(
            (row) =>
              row.sourceDraftUpdatedAt?.toISOString() === draft.updatedAt,
          ) ?? existingForDraft[0];
        if (existing) {
          const memberRows = await tx
            .select({
              personId: spaceQuestMembers.personId,
              roleLabel: spaceQuestMembers.roleLabel,
            })
            .from(spaceQuestMembers)
            .where(eq(spaceQuestMembers.questId, existing.id));
          if (
            !actorMayResumeProposedQuest(actor, {
              creatorPersonId: existing.creatorPersonId,
              leadPersonId: existing.leadPersonId,
              members: memberRows,
            })
          ) {
            writeError = 'forbidden';
            throw new Error('quest-create-aborted');
          }
          createdSlug = existing.slug;
          createdId = existing.id;
          reusedExisting = true;
          if (
            inheritedRoomId &&
            storedQuestChatRoomId(existing.chatRoomId) !== inheritedRoomId
          ) {
            const txDb = tx as DbConfig['db'];
            await adoptDraftDiscussionRoom(
              {
                questId: existing.id,
                spaceId: space.id,
                draftRoom: inheritedRoomId,
                questRoom: storedQuestChatRoomId(existing.chatRoomId),
                documentRoom: null,
              },
              { db: txDb },
            );
          }
          return;
        }
        // The quest takes the draft's id, unless an earlier quest from this draft already has it
        // (a draft edited while it was being published stays and can be published again). The
        // draft row is locked above, so no other request can take the id in between.
        const [holder] = await tx
          .select({ uid: spaceQuests.uid })
          .from(spaceQuests)
          .where(eq(spaceQuests.uid, draft.uid))
          .limit(1);
        if (!holder) questUid = draft.uid;
      }
      const [created] = await tx
        .insert(spaceQuests)
        .values({
          uid: questUid,
          spaceId: space.id,
          slug,
          name: input.name.trim(),
          goal: input.goal.trim(),
          scopeIn,
          scopeOut,
          scopeInMarkdown,
          scopeOutMarkdown,
          successCriteria: input.successCriteria.trim(),
          rewards: input.rewards.filter(
            (r) => r.amount.trim().length > 0 && r.token.trim().length > 0,
          ),
          status: 'proposed',
          domain: input.domain?.trim() || null,
          targetDate: input.targetDate?.trim() || null,
          leadPersonId,
          leadName,
          creatorPersonId: actor?.id ?? null,
          proposalDocumentId: null,
          sourceDraftId,
          sourceDraftUpdatedAt,
          chatRoomId: inheritedRoomId,
          healthState: NEW_QUEST_HEALTH_RECORD.healthState,
          healthMarker: NEW_QUEST_HEALTH_RECORD.healthMarker,
          healthSummary: NEW_QUEST_HEALTH_RECORD.healthSummary,
          healthUpdatedAt: new Date(),
          deliverablesEnabled: (input.deliverables ?? []).some(
            (item) => item.name.trim().length > 0,
          ),
          ...originColumns,
        })
        .returning();

      if (!created) {
        writeError = 'invalid_input';
        throw new Error('quest-create-aborted');
      }
      createdSlug = created.slug;
      createdId = created.id;

      const deliverables = input.deliverables ?? [];
      if (deliverables.length > 0) {
        await tx.insert(spaceQuestDeliverables).values(
          deliverables.map((item, idx) => ({
            questId: created.id,
            order: idx + 1,
            name: item.name.trim(),
            url: item.url?.trim() || null,
            note: item.note?.trim() || null,
            updatedByPersonId: actor?.id ?? null,
            updatedByName: actorName,
          })),
        );
      }

      if (input.milestones.length > 0) {
        const insertedMilestones = await tx
          .insert(spaceQuestMilestones)
          .values(
            input.milestones.map((m, idx) => ({
              questId: created.id,
              order: idx + 1,
              name: m.name.trim(),
              description: m.description ?? '',
              dueDate: m.dueDate?.trim() || null,
              ownerPersonId: m.ownerPersonId ?? null,
              ownerName: m.ownerName?.trim() || null,
              status: m.status ?? 'not_started',
            })),
          )
          .returning();
        await insertDraftTasksForMilestones({
          questId: created.id,
          milestones: insertedMilestones.map((row) => ({
            id: row.id,
            order: row.order,
            tasks: input.milestones[row.order - 1]?.tasks,
          })),
          actor: actor ?? {},
          db: tx as DbConfig['db'],
        });
      }

      await tx.insert(spaceQuestMembers).values(
        membersForPublication.map((m, idx) => ({
          questId: created.id,
          personId: m.personId ?? null,
          memberName: m.memberName.trim(),
          memberAvatarUrl: m.memberAvatarUrl ?? null,
          roleLabel:
            m.roleLabel?.trim() || (idx === 0 ? 'Lead' : 'Participant'),
          responsibilities: (m.responsibilities ?? [])
            .map((r) => r.trim())
            .filter(Boolean),
          order: idx + 1,
        })),
      );

      await tx.insert(spaceQuestUpdates).values({
        questId: created.id,
        authorPersonId: actor?.id ?? null,
        authorName: leadName,
        authorAvatarUrl: actor?.avatarUrl ?? null,
        kind: 'post',
        milestoneOrder: null,
        milestoneLabel: null,
        text:
          created.status === 'proposed'
            ? 'proposed, waiting for votes'
            : 'created the quest',
        links: [],
        ...originColumns,
      });
    })
    .catch((error: unknown) => {
      if (writeError || writeConflictDraft) return;
      if (isUniqueViolation(error, SOURCE_DRAFT_PROPOSED_UNIQUE)) {
        uniqueRace = true;
        return;
      }
      throw error;
    });
  if (writeConflictDraft) {
    return { ok: false, error: 'conflict', draft: writeConflictDraft };
  }
  if (writeError) return { ok: false, error: writeError };
  if (uniqueRace && input.draftId) {
    const raced = await db
      .select({
        id: spaceQuests.id,
        slug: spaceQuests.slug,
        creatorPersonId: spaceQuests.creatorPersonId,
        leadPersonId: spaceQuests.leadPersonId,
      })
      .from(spaceQuests)
      .where(
        and(
          eq(spaceQuests.spaceId, space.id),
          eq(spaceQuests.sourceDraftId, input.draftId),
          eq(spaceQuests.status, 'proposed'),
        ),
      )
      .limit(1);
    if (raced[0]) {
      createdSlug = raced[0].slug;
      createdId = raced[0].id;
      reusedExisting = true;
    }
  }
  if (!createdSlug || createdId == null) {
    return { ok: false, error: 'invalid_input' };
  }

  let quest = await getSpaceQuestBySlug(
    { spaceSlug, questSlug: createdSlug },
    { db },
  );
  if (!quest) return { ok: false, error: 'not_found' };
  if (reusedExisting) {
    if (!actorMayResumeProposedQuest(actor, quest)) {
      return { ok: false, error: 'forbidden' };
    }
    if (
      inheritedRoomId &&
      storedQuestChatRoomId(quest.chatRoomId) !== inheritedRoomId
    ) {
      await adoptDraftDiscussionRoom(
        {
          questId: quest.id,
          spaceId: space.id,
          draftRoom: inheritedRoomId,
          questRoom: storedQuestChatRoomId(quest.chatRoomId),
          documentRoom: null,
        },
        { db },
      );
      quest = { ...quest, chatRoomId: inheritedRoomId };
    }
    if (!submittedPublicationTermsMatch(quest, submittedTerms)) {
      return { ok: false, error: 'terms_mismatch' };
    }
    if (quest.proposalDocumentId != null && quest.proposalSlug) {
      return { ok: true, quest };
    }
    const resumeProposal = await findUnlinkedQuestProposalDocument(
      {
        spaceId: space.id,
        quest,
        actorPersonId: actor?.id ?? null,
      },
      { db },
    );
    if (resumeProposal) {
      return {
        ok: true,
        quest: {
          ...quest,
          proposalDocumentId: resumeProposal.id,
          proposalSlug: resumeProposal.slug,
        },
      };
    }
  }
  return { ok: true, quest };
}

async function findUnlinkedQuestProposalDocument(
  {
    spaceId,
    quest,
    actorPersonId,
  }: {
    spaceId: number;
    quest: QuestRecord;
    actorPersonId: number | null;
  },
  { db }: DbConfig,
): Promise<{ id: number; slug: string } | null> {
  if (actorPersonId == null) return null;
  const rows = await db
    .select({
      id: documents.id,
      slug: documents.slug,
      description: documents.description,
      label: documents.label,
      spaceId: documents.spaceId,
    })
    .from(documents)
    .where(eq(documents.spaceId, spaceId));
  for (const row of rows) {
    if (row.label !== QUEST_DOCUMENT_LABEL) continue;
    const parsed = parseQuestProposalFromDescription(row.description);
    if (!parsed || parsed.questSlug !== quest.slug) continue;
    if (!embeddedQuestProposalMatchesQuest(parsed, quest)) continue;
    const [linked] = await db
      .select({ id: spaceQuests.id })
      .from(spaceQuests)
      .where(eq(spaceQuests.proposalDocumentId, row.id))
      .limit(1);
    if (linked && linked.id !== quest.id) continue;
    const slug = row.slug?.trim();
    if (!slug) continue;
    return { id: row.id, slug };
  }
  return null;
}

function hasInvalidIds(
  rows: { id?: number }[],
  owned: { id: number }[],
): boolean {
  const available = new Set(owned.map((row) => row.id));
  return rows.some(({ id }) => id !== undefined && !available.delete(id));
}

function uniquePositiveIds(
  personIds: Array<number | null | undefined>,
): number[] {
  return [
    ...new Set(
      personIds.filter((id): id is number => typeof id === 'number' && id > 0),
    ),
  ];
}

/**
 * Members-tab roster check: only space members may be stored as new lead/member
 * person IDs (and later invited to the Quest Matrix room). Already-saved IDs
 * are preserved so an outsider who remains on the quest is not blocked.
 */
async function assertPersonIdsAreSpaceMembers({
  spaceSlug,
  spaceId,
  personIds,
  actorId,
  preservedIds,
  db,
}: {
  spaceSlug: string;
  spaceId: number;
  personIds: Array<number | null | undefined>;
  actorId?: number | null;
  preservedIds?: ReadonlySet<number>;
  db: DbConfig['db'];
}): Promise<SpaceQuestWriteError | null> {
  const preserved = preservedIds ?? new Set<number>();
  if (offRosterQuestPersonIds(personIds, new Set(), preserved).length === 0) {
    return null;
  }

  const rosterIds = new Set<number>();
  if (typeof actorId === 'number' && actorId > 0) {
    rosterIds.add(actorId);
  }

  try {
    const computed = await computeSpaceMemberEntries(spaceSlug, { db });
    if (!computed.found) return 'not_found';
    for (const entry of computed.entries) {
      if (entry.member_kind === 'person') {
        rosterIds.add(entry.person.id);
      }
    }
  } catch (error) {
    console.warn(
      '[space-quests] space roster lookup skipped:',
      error instanceof Error ? error.message : error,
    );
  }

  const membershipRows = await db
    .select({ personId: memberships.personId })
    .from(memberships)
    .where(eq(memberships.spaceId, spaceId));
  for (const row of membershipRows) {
    rosterIds.add(row.personId);
  }

  return offRosterQuestPersonIds(personIds, rosterIds, preserved).length > 0
    ? 'invalid_input'
    : null;
}

function actorMayResumeProposedQuest(
  actor: { id?: number | null } | null | undefined,
  quest: {
    creatorPersonId: number | null;
    leadPersonId: number | null;
    members?: Array<{
      personId: number | null;
      roleLabel?: string | null;
      isLead?: boolean;
    }>;
  },
): boolean {
  return documentCreatorIsQuestCreatorOrLead(actor?.id ?? null, {
    creatorPersonId: quest.creatorPersonId,
    leadPersonId: quest.leadPersonId,
    members: quest.members ?? [],
  });
}

function documentCreatorIsQuestCreatorOrLead(
  creatorId: number | null | undefined,
  quest: {
    creatorPersonId: number | null;
    leadPersonId: number | null;
    members: Array<{
      personId: number | null;
      roleLabel?: string | null;
      isLead?: boolean;
    }>;
  },
): boolean {
  if (creatorId == null) return false;
  if (quest.creatorPersonId === creatorId) return true;
  if (quest.leadPersonId === creatorId) return true;
  return quest.members.some(
    (member) =>
      member.personId === creatorId &&
      (member.isLead === true ||
        member.roleLabel?.trim().toLowerCase() === 'lead'),
  );
}

export async function updateSpaceQuest(
  {
    spaceSlug,
    questSlug,
    patch,
    actor,
  }: {
    spaceSlug: string;
    questSlug: string;
    patch: z.infer<typeof schemaPatchSpaceQuest>;
    actor: {
      id?: number | null;
      name?: string | null;
      avatarUrl?: string | null;
    };
  },
  { db, origin }: QuestWriteConfig,
): Promise<SpaceQuestWriteResult> {
  // The quest keeps the origin it was created with; this one goes on the update rows written here.
  const originColumns = originToColumns(origin);
  const current = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  if (!current) return { ok: false, error: 'not_found' };

  // Link proposalDocumentId right after CREATE QUEST submits the proposal
  if (isProposalDocumentLinkPatch(patch)) {
    const isCreator = actor.id != null && current.creatorPersonId === actor.id;
    if (!isCreator && !isViewerQuestLead(actor, current)) {
      return { ok: false, error: 'lead_only' };
    }
    if (current.status !== 'proposed') {
      return { ok: false, error: 'invalid_input' };
    }
    if (current.proposalDocumentId != null) {
      if (current.proposalDocumentId !== patch.proposalDocumentId) {
        return { ok: false, error: 'invalid_input' };
      }
      const [linkedDoc] = await db
        .select({
          id: documents.id,
          chatRoomId: documents.chatRoomId,
        })
        .from(documents)
        .where(eq(documents.id, current.proposalDocumentId))
        .limit(1);
      const draftConsumed = await syncProposalRoomsAndConsumeDraft(
        {
          current,
          spaceSlug,
          actorPersonId: actor.id ?? null,
          patch,
          documentId: linkedDoc?.id ?? current.proposalDocumentId,
        },
        { db },
      );
      const refreshed = await getSpaceQuestBySlug(
        { spaceSlug, questSlug },
        { db },
      );
      return refreshed
        ? { ok: true, quest: refreshed, draftConsumed }
        : { ok: true, quest: current, draftConsumed };
    }
    const [doc] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, patch.proposalDocumentId))
      .limit(1);
    const [linked] = await db
      .select({ id: spaceQuests.id })
      .from(spaceQuests)
      .where(eq(spaceQuests.proposalDocumentId, patch.proposalDocumentId))
      .limit(1);
    // First-link: the actor authored the document, or this is a resume of
    // an unlinked quest whose document was created by the quest's creator
    // or a lead. Matching Quest label / terms / unlinked still required.
    const actorAuthored = actor.id != null && doc?.creatorId === actor.id;
    const isResume =
      current.sourceDraftId != null && current.proposalDocumentId == null;
    const resumeByQuestLead =
      isResume && documentCreatorIsQuestCreatorOrLead(doc?.creatorId, current);
    if (
      !doc ||
      doc.spaceId !== current.spaceId ||
      doc.label !== QUEST_DOCUMENT_LABEL ||
      linked ||
      (!actorAuthored && !resumeByQuestLead)
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
    const outcomes =
      space?.web3SpaceId != null
        ? await fetchProposalOutcomeSetsForSpace(space.web3SpaceId, {
            blockTag: 'latest',
          })
        : null;
    const withStatus = attachProposalStatusToDocument(
      doc as Document,
      outcomes,
    );
    const parsed = parseQuestProposalFromDescription(doc.description);
    if (
      withStatus.status !== 'onVoting' ||
      !parsed ||
      !embeddedQuestProposalMatchesQuest(parsed, current)
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    // DatabaseInstance is a driver union; Drizzle drops `.returning(fields)`.
    const [linkedRow] = await (
      db
        .update(spaceQuests)
        .set({
          proposalDocumentId: patch.proposalDocumentId,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(spaceQuests.id, current.id),
            isNull(spaceQuests.proposalDocumentId),
          ),
        ) as unknown as {
        returning(fields: {
          id: typeof spaceQuests.id;
        }): Promise<Array<{ id: number }>>;
      }
    ).returning({ id: spaceQuests.id });
    let linkedQuest = current;
    if (!linkedRow) {
      const reloaded = await getSpaceQuestBySlug(
        { spaceSlug, questSlug },
        { db },
      );
      if (!reloaded) return { ok: false, error: 'not_found' };
      if (reloaded.proposalDocumentId !== patch.proposalDocumentId) {
        return { ok: false, error: 'invalid_input' };
      }
      linkedQuest = reloaded;
    }
    const draftConsumed = await syncProposalRoomsAndConsumeDraft(
      {
        current: linkedQuest,
        spaceSlug,
        actorPersonId: actor.id ?? null,
        patch,
        documentId: doc.id,
      },
      { db },
    );
    const refreshed = await getSpaceQuestBySlug(
      { spaceSlug, questSlug },
      { db },
    );
    return refreshed
      ? { ok: true, quest: refreshed, draftConsumed }
      : { ok: false, error: 'not_found' };
  }

  if (
    current.status === 'archived' &&
    (patch.status === undefined || patch.status === current.status)
  ) {
    return { ok: false, error: 'archived' };
  }
  // Create is the only path to proposed; never demote an accepted quest.
  if ((patch.status as QuestStatus | undefined) === 'proposed') {
    return { ok: false, error: 'invalid_input' };
  }
  // Voters approve the proposed terms; edits and activation wait for the vote.
  if (current.status === 'proposed') {
    return { ok: false, error: 'not_active' };
  }

  // Permission enforcement (SPEC §5):
  // - Lead-only: status change, lead transfer
  // - Any Quest member: content edits (name, goal, scope, success, milestones, members, deliverables, targetDate, rewards, domain)
  const isMember = canMemberEditQuest(actor, current);
  const isLead = isViewerQuestLead(actor, current);

  const isLeadOnlyChange =
    (patch.status !== undefined && patch.status !== current.status) ||
    (patch.leadName !== undefined &&
      patch.leadName.trim() !== current.leadName.trim()) ||
    (patch.leadPersonId !== undefined &&
      patch.leadPersonId !== current.leadPersonId);

  if (isLeadOnlyChange && !isLead) {
    return { ok: false, error: 'lead_only' };
  }
  if (!isMember && !isLead) {
    return { ok: false, error: 'forbidden' };
  }

  const preservedIds = new Set(
    uniquePositiveIds([
      current.leadPersonId,
      ...current.members.map((member) => member.personId),
    ]),
  );
  const rosterError = await assertPersonIdsAreSpaceMembers({
    spaceSlug,
    spaceId: current.spaceId,
    personIds: [
      patch.leadPersonId,
      ...(patch.members ?? []).map((member) => member.personId),
    ],
    actorId: actor.id ?? null,
    preservedIds,
    db,
  });
  if (rosterError) return { ok: false, error: rosterError };

  const now = new Date();
  const actorName = actor.name?.trim() || current.leadName || 'Quest Member';
  const editEvents: Array<{
    text: string;
    change: QuestUpdateChangePayload;
  }> = [];

  const updateFields: Record<string, unknown> = {
    updatedAt: now,
  };

  if (patch.name !== undefined && patch.name.trim() !== current.name) {
    updateFields.name = patch.name.trim();
    editEvents.push({
      text: `Updated quest name to “${patch.name.trim()}”.`,
      change: questNameChange(current.name, patch.name.trim()),
    });
  }

  if (patch.goal !== undefined && patch.goal.trim() !== current.goal.trim()) {
    updateFields.goal = patch.goal.trim();
    editEvents.push({
      text: 'Updated Goal.',
      change: questGoalChange(current.goal, patch.goal.trim()),
    });
  }

  if (
    patch.scopeIn !== undefined ||
    patch.scopeOut !== undefined ||
    patch.scopeInMarkdown !== undefined ||
    patch.scopeOutMarkdown !== undefined
  ) {
    const nextScopeIn =
      patch.scopeIn ??
      (patch.scopeInMarkdown !== undefined
        ? splitMarkdownLinesToBullets(patch.scopeInMarkdown)
        : current.scopeIn);
    const nextScopeOut =
      patch.scopeOut ??
      (patch.scopeOutMarkdown !== undefined
        ? splitMarkdownLinesToBullets(patch.scopeOutMarkdown)
        : current.scopeOut);
    updateFields.scopeIn = nextScopeIn;
    updateFields.scopeOut = nextScopeOut;
    updateFields.scopeInMarkdown =
      patch.scopeInMarkdown?.trim() ?? bulletsToMarkdownList(nextScopeIn);
    updateFields.scopeOutMarkdown =
      patch.scopeOutMarkdown?.trim() ?? bulletsToMarkdownList(nextScopeOut);
    editEvents.push({
      text: 'Updated Scope.',
      change: questScopeChange(
        questScopeChangeText(current),
        questScopeChangeText({
          scopeInMarkdown: String(updateFields.scopeInMarkdown ?? ''),
          scopeOutMarkdown: String(updateFields.scopeOutMarkdown ?? ''),
          scopeIn: nextScopeIn,
          scopeOut: nextScopeOut,
        }),
      ),
    });
  }

  if (
    patch.successCriteria !== undefined &&
    patch.successCriteria.trim() !== current.successCriteria.trim()
  ) {
    updateFields.successCriteria = patch.successCriteria.trim();
    editEvents.push({
      text: 'Updated Success criteria.',
      change: questSuccessChange(
        current.successCriteria,
        patch.successCriteria.trim(),
      ),
    });
  }

  if (patch.rewards !== undefined) {
    const cleaned = patch.rewards.filter(
      (r) => r.amount.trim().length > 0 && r.token.trim().length > 0,
    );
    updateFields.rewards = cleaned;
    editEvents.push({
      text: `Updated Quest Reward (${
        cleaned.map((r) => `${r.amount} ${r.token}`).join(', ') || 'none'
      }).`,
      change: questRewardChange(current.rewards, cleaned),
    });
  }

  if (
    patch.targetDate !== undefined &&
    (patch.targetDate ?? null) !== current.targetDate
  ) {
    updateFields.targetDate = patch.targetDate?.trim() || null;
    editEvents.push({
      text: `Updated Target date to ${patch.targetDate?.trim() || '—'}.`,
      change: questTargetDateChange(
        current.targetDate,
        patch.targetDate?.trim() || null,
      ),
    });
  }

  if (
    patch.domain !== undefined &&
    (patch.domain?.trim() || null) !== (current.domain ?? null)
  ) {
    const nextDomain = patch.domain?.trim() || null;
    updateFields.domain = nextDomain;
    editEvents.push({
      text: `Updated Domain to ${nextDomain ?? '—'}.`,
      change: questDomainChange(current.domain, nextDomain),
    });
  }

  const leadNameChanged =
    patch.leadName !== undefined &&
    patch.leadName.trim() !== current.leadName.trim();
  if (
    patch.leadPersonId === null ||
    (leadNameChanged && patch.leadPersonId == null)
  ) {
    return { ok: false, error: 'invalid_input' };
  }

  if (leadNameChanged) {
    updateFields.leadName = patch.leadName!.trim();
    editEvents.push({
      text: `Transferred Quest Lead to ${patch.leadName!.trim()}.`,
      change: questLeadChange(current.leadName, patch.leadName!.trim()),
    });
  }

  if (
    patch.leadPersonId != null &&
    patch.leadPersonId !== current.leadPersonId
  ) {
    updateFields.leadPersonId = patch.leadPersonId;
  }

  if (patch.status !== undefined && patch.status !== current.status) {
    updateFields.status = patch.status;
    if (patch.status === 'active' && !current.acceptedAt) {
      updateFields.acceptedAt = now;
    }
    editEvents.push({
      text: `Changed Quest status from ${current.status} to ${patch.status}.`,
      change: questStatusChange(current.status, patch.status),
    });
  }

  if (patch.stewardHealthSummaries !== undefined) {
    updateFields.stewardHealthSummaries = patch.stewardHealthSummaries;
  }
  if (patch.memberUpdateAlerts !== undefined) {
    updateFields.memberUpdateAlerts = patch.memberUpdateAlerts;
  }
  if (patch.deliverablesEnabled !== undefined) {
    updateFields.deliverablesEnabled = patch.deliverablesEnabled;
  }
  if ((patch.deliverables?.length ?? 0) > 0) {
    updateFields.deliverablesEnabled = true;
  }
  if (patch.healthState !== undefined) {
    updateFields.healthState = patch.healthState;
    updateFields.healthUpdatedAt = now;
  }
  if (patch.healthMarker !== undefined) {
    updateFields.healthMarker = patch.healthMarker;
    updateFields.healthUpdatedAt = now;
  }
  if (patch.healthSummary !== undefined) {
    updateFields.healthSummary = patch.healthSummary;
    updateFields.healthUpdatedAt = now;
  }

  let writeError: SpaceQuestWriteError | null = null;
  await db.transaction(async (tx) => {
    await tx
      .select({ id: spaceQuests.id })
      .from(spaceQuests)
      .where(eq(spaceQuests.id, current.id))
      .limit(1)
      .for('update');

    if (patch.milestoneStatusChange !== undefined) {
      const change = patch.milestoneStatusChange;
      const before = current.milestones.find(
        (milestone) => milestone.id === change.id,
      );
      // DatabaseInstance is a driver union; Drizzle drops `.returning(fields)`.
      const changed = (await tx
        .update(spaceQuestMilestones)
        .set({ status: change.status })
        .where(
          and(
            eq(spaceQuestMilestones.id, change.id),
            eq(spaceQuestMilestones.questId, current.id),
          ),
        )
        .returning()) as Array<{ id: number }>;
      if (!changed[0]?.id) {
        writeError = 'invalid_input';
        return;
      }
      if (before && before.status !== change.status) {
        editEvents.push({
          text: `Updated milestone status to “${change.status}”.`,
          change: questMilestoneChange(current.milestones, [
            ...current.milestones.map((milestone) =>
              milestone.id === change.id
                ? { ...milestone, status: change.status }
                : milestone,
            ),
          ]),
        });
      }
      // Status-only path: skip the full milestones rewrite below.
    } else if (patch.milestones !== undefined) {
      const ownedMilestones = await tx
        .select({ id: spaceQuestMilestones.id })
        .from(spaceQuestMilestones)
        .where(eq(spaceQuestMilestones.questId, current.id));
      if (hasInvalidIds(patch.milestones, ownedMilestones)) {
        writeError = 'invalid_input';
        return;
      }
    }
    if (patch.members !== undefined) {
      const ownedMembers = await tx
        .select({ id: spaceQuestMembers.id })
        .from(spaceQuestMembers)
        .where(eq(spaceQuestMembers.questId, current.id));
      if (hasInvalidIds(patch.members, ownedMembers)) {
        writeError = 'invalid_input';
        return;
      }
    }

    await tx
      .update(spaceQuests)
      .set(updateFields)
      .where(eq(spaceQuests.id, current.id));

    if (patch.milestones !== undefined) {
      const ownedMilestoneRows = await tx
        .select({ id: spaceQuestMilestones.id })
        .from(spaceQuestMilestones)
        .where(eq(spaceQuestMilestones.questId, current.id));
      const incomingIds = new Set(
        patch.milestones
          .map((milestone) => milestone.id)
          .filter((id): id is number => typeof id === 'number'),
      );
      const removedIds = ownedMilestoneRows
        .map((row) => row.id)
        .filter((id) => !incomingIds.has(id));
      if (removedIds.length > 0) {
        await tx
          .delete(spaceQuestMilestones)
          .where(inArray(spaceQuestMilestones.id, removedIds));
      }
      for (const [idx, milestone] of patch.milestones.entries()) {
        const values = {
          questId: current.id,
          order: idx + 1,
          name: milestone.name.trim(),
          description: milestone.description ?? '',
          dueDate: milestone.dueDate?.trim() || null,
          ownerPersonId: milestone.ownerPersonId ?? null,
          ownerName: milestone.ownerName?.trim() || null,
          status: milestone.status ?? 'not_started',
        };
        if (typeof milestone.id === 'number') {
          await tx
            .update(spaceQuestMilestones)
            .set(values)
            .where(eq(spaceQuestMilestones.id, milestone.id));
        } else {
          await tx.insert(spaceQuestMilestones).values(values);
        }
      }
      editEvents.push({
        text: `Updated Milestones (${patch.milestones.length} milestone${
          patch.milestones.length === 1 ? '' : 's'
        }).`,
        change: questMilestoneChange(current.milestones, patch.milestones),
      });
    }

    if (patch.members !== undefined) {
      await tx
        .delete(spaceQuestMembers)
        .where(eq(spaceQuestMembers.questId, current.id));
      if (patch.members.length > 0) {
        await tx.insert(spaceQuestMembers).values(
          patch.members.map((m, idx) => ({
            ...(typeof m.id === 'number' ? { id: m.id } : {}),
            questId: current.id,
            personId: m.personId ?? null,
            memberName: m.memberName.trim(),
            memberAvatarUrl: m.memberAvatarUrl ?? null,
            roleLabel: m.roleLabel?.trim() || null,
            responsibilities: (m.responsibilities ?? [])
              .map((r) => r.trim())
              .filter(Boolean),
            order: idx + 1,
          })),
        );
      }
      editEvents.push({
        text: `Updated Participants (${patch.members.length} participant${
          patch.members.length === 1 ? '' : 's'
        }).`,
        change: questMemberChange(current.members, patch.members),
      });
    }

    if (patch.deliverables !== undefined) {
      await tx
        .delete(spaceQuestDeliverables)
        .where(eq(spaceQuestDeliverables.questId, current.id));
      if (patch.deliverables.length > 0) {
        await tx.insert(spaceQuestDeliverables).values(
          patch.deliverables.map((dItem, idx) => ({
            questId: current.id,
            order: idx + 1,
            name: dItem.name.trim(),
            url: dItem.url?.trim() || null,
            note: dItem.note?.trim() || null,
            updatedByPersonId: actor.id ?? null,
            updatedByName: actorName,
          })),
        );
      }
      editEvents.push({
        text: `Updated Deliverables (${patch.deliverables.length} item${
          patch.deliverables.length === 1 ? '' : 's'
        }).`,
        change: questDeliverableChange(
          current.deliverables,
          patch.deliverables,
        ),
      });
    }

    // Every post-pass edit writes an edit_event to Updates (who changed what)
    const visibleEdits = editEvents.filter((ev) =>
      questChangeIsVisible(ev.change),
    );
    if (visibleEdits.length > 0) {
      await tx.insert(spaceQuestUpdates).values(
        visibleEdits.map((ev) => ({
          questId: current.id,
          authorPersonId: actor.id ?? null,
          authorName: actorName,
          authorAvatarUrl: actor.avatarUrl ?? null,
          kind: 'edit_event',
          milestoneOrder: null,
          milestoneLabel: null,
          text: ev.text,
          links: [],
          change: ev.change,
          ...originColumns,
        })),
      );
    }
  });

  if (writeError) {
    return { ok: false, error: writeError };
  }

  const leadChanged = updateFields.leadPersonId !== undefined;
  if (current.chatRoomId && (patch.members !== undefined || leadChanged)) {
    await reconcileQuestChannelMembers({
      roomId: current.chatRoomId,
      beforePersonIds: [
        current.leadPersonId,
        ...current.members.map((m) => m.personId),
      ],
      afterPersonIds: [
        leadChanged
          ? (updateFields.leadPersonId as number | null)
          : current.leadPersonId,
        ...(patch.members ?? current.members).map((m) => m.personId),
      ],
      db,
    });
  }

  const updated = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  return updated
    ? { ok: true, quest: updated }
    : { ok: false, error: 'not_found' };
}

export async function postSpaceQuestUpdate(
  {
    spaceSlug,
    questSlug,
    input,
    actor,
  }: {
    spaceSlug: string;
    questSlug: string;
    input: z.infer<typeof schemaPostQuestUpdate>;
    actor: {
      id?: number | null;
      name?: string | null;
      avatarUrl?: string | null;
    };
  },
  { db, origin }: QuestWriteConfig,
): Promise<SpaceQuestWriteResult> {
  const originColumns = originToColumns(origin);
  const current = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  if (!current) return { ok: false, error: 'not_found' };
  if (current.status === 'archived') {
    return { ok: false, error: 'archived' };
  }
  if (current.status !== 'active' && current.status !== 'paused') {
    return { ok: false, error: 'not_active' };
  }
  if (!canMemberEditQuest(actor, current)) {
    return { ok: false, error: 'forbidden' };
  }

  const actorName = actor.name?.trim() || current.leadName || 'Quest Member';
  const milestoneLabel =
    input.milestoneLabel?.trim() ||
    (input.milestoneOrder ? `M${input.milestoneOrder}` : null);

  await db.insert(spaceQuestUpdates).values({
    questId: current.id,
    authorPersonId: actor.id ?? null,
    authorName: actorName,
    authorAvatarUrl: actor.avatarUrl ?? null,
    kind: 'post',
    milestoneOrder: input.milestoneOrder ?? null,
    milestoneLabel,
    text: input.text.trim(),
    links: input.links ?? [],
    ...originColumns,
  });

  await db
    .update(spaceQuests)
    .set({ updatedAt: new Date(), healthUpdatedAt: new Date() })
    .where(eq(spaceQuests.id, current.id));

  const updated = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  return updated
    ? { ok: true, quest: updated }
    : { ok: false, error: 'not_found' };
}

export async function deleteSpaceQuest(
  {
    spaceSlug,
    questSlug,
    actor,
  }: {
    spaceSlug: string;
    questSlug: string;
    actor: { id?: number | null; name?: string | null };
  },
  { db }: DbConfig,
): Promise<{ ok: true } | { ok: false; error: SpaceQuestWriteError }> {
  const current = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  if (!current) return { ok: false, error: 'not_found' };

  const isCreator = actor.id != null && current.creatorPersonId === actor.id;
  if (
    !isViewerQuestLead(actor, current) &&
    !(current.status === 'proposed' && isCreator)
  ) {
    return { ok: false, error: 'lead_only' };
  }

  if (current.acceptedAt != null || current.proposalStatus === 'accepted') {
    return { ok: false, error: 'delete_blocked_ratified' };
  }

  await db.delete(spaceQuests).where(eq(spaceQuests.id, current.id));
  return { ok: true };
}

function personDisplayName(
  person: { name?: string | null; surname?: string | null } | undefined,
  fallback: string,
): string {
  const full = [person?.name, person?.surname]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' ');
  return full || fallback;
}

/**
 * The acceptance post is written from the proposal webhook, which has no
 * executing user. The proposal document's creator started the activation.
 * The quest creator, then the lead, are only used when that id is missing.
 */
async function acceptanceUpdateAuthor(
  row: {
    proposalDocumentId: number | null;
    creatorPersonId: number | null;
    leadPersonId: number | null;
    leadName: string | null;
  },
  db: TransactionalDatabase,
): Promise<{ id: number | null; name: string; avatarUrl: string | null }> {
  let preferredId: number | null = null;
  if (typeof row.proposalDocumentId === 'number') {
    const [doc] = await db
      .select({ creatorId: documents.creatorId })
      .from(documents)
      .where(eq(documents.id, row.proposalDocumentId))
      .limit(1);
    if (typeof doc?.creatorId === 'number' && doc.creatorId > 0) {
      preferredId = doc.creatorId;
    }
  }
  if (
    preferredId == null &&
    typeof row.creatorPersonId === 'number' &&
    row.creatorPersonId > 0
  ) {
    preferredId = row.creatorPersonId;
  }
  if (
    preferredId == null &&
    typeof row.leadPersonId === 'number' &&
    row.leadPersonId > 0
  ) {
    preferredId = row.leadPersonId;
  }

  const [person] =
    preferredId == null
      ? []
      : await db
          .select({
            name: people.name,
            surname: people.surname,
            avatarUrl: people.avatarUrl,
          })
          .from(people)
          .where(eq(people.id, preferredId))
          .limit(1);
  const leadName = row.leadName?.trim() || 'Operations Lead';
  return {
    id: preferredId,
    name: personDisplayName(
      person,
      preferredId != null && preferredId === row.leadPersonId
        ? leadName
        : 'Proposal creator',
    ),
    avatarUrl: person?.avatarUrl?.trim() || null,
  };
}

/**
 * Activate a Quest when its Agreements proposal passes.
 * Also provisions the Quest channel (`kind: quest`) in Matrix and invites
 * ONLY the Quest members (so only Quest members receive the new-channel notification).
 */
export async function activateSpaceQuestByDocumentId(
  {
    documentId,
    web3ProposalId,
  }: { documentId?: number; web3ProposalId?: number },
  { db, origin }: { db: TransactionalDatabase; origin: Origin },
): Promise<number> {
  const originColumns = originToColumns(origin);
  let targetDocId = documentId;
  if (targetDocId == null && web3ProposalId != null) {
    const [doc] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.web3ProposalId, web3ProposalId))
      .limit(1);
    targetDocId = doc?.id;
  }
  if (targetDocId == null) return 0;

  const matching = await db
    .select()
    .from(spaceQuests)
    .where(eq(spaceQuests.proposalDocumentId, targetDocId));
  if (matching.length === 0) return 0;

  const now = new Date();
  let activatedCount = 0;

  for (const row of matching) {
    let justActivated = false;
    if (row.status === 'proposed') {
      const author = await acceptanceUpdateAuthor(row, db);
      const claimed = await db.transaction(async (tx) => {
        const updated = await tx
          .update(spaceQuests)
          .set({
            status: 'active',
            acceptedAt: now,
            updatedAt: now,
            healthUpdatedAt: now,
          })
          .where(
            and(eq(spaceQuests.id, row.id), eq(spaceQuests.status, 'proposed')),
          )
          .returning();

        if (!claimedProposedQuestActivation(updated.length)) {
          return false;
        }

        await tx.insert(spaceQuestUpdates).values({
          questId: row.id,
          authorPersonId: author.id,
          authorName: author.name,
          authorAvatarUrl: author.avatarUrl,
          kind: 'post',
          text: QUEST_PROPOSAL_ACCEPTED_TEXT,
          links: [],
          ...originColumns,
        });

        return true;
      });

      if (claimed) {
        justActivated = true;
        activatedCount += 1;
      }
    }

    if (row.status === 'archived') continue;

    const hadStoredRoom = storedQuestChatRoomId(row.chatRoomId);
    let currentRoom = hadStoredRoom;
    let linkedDocumentRoom = false;
    if (!currentRoom && row.proposalDocumentId != null) {
      const [doc] = await db
        .select({ chatRoomId: documents.chatRoomId })
        .from(documents)
        .where(eq(documents.id, row.proposalDocumentId))
        .limit(1);
      const documentRoom = storedQuestChatRoomId(doc?.chatRoomId);
      if (documentRoom) {
        const link = isExpiredQuestRoomClaim(row.chatRoomId)
          ? await replaceExpiredQuestRoomClaim(
              {
                questId: row.id,
                spaceId: row.spaceId,
                expiredClaim: row.chatRoomId!.trim(),
                roomId: documentRoom,
              },
              { db },
            )
          : await linkQuestRoomIfNone(
              {
                questId: row.id,
                spaceId: row.spaceId,
                roomId: documentRoom,
              },
              { db },
            );
        if (link.linked) {
          currentRoom = documentRoom;
          linkedDocumentRoom = true;
        } else {
          currentRoom = storedQuestChatRoomId(link.roomId);
        }
      }
    }

    const members = await db
      .select()
      .from(spaceQuestMembers)
      .where(eq(spaceQuestMembers.questId, row.id));
    const memberPersonIds = members
      .map((m) => m.personId)
      .filter((id): id is number => typeof id === 'number');

    if (currentRoom) {
      if (justActivated || !hadStoredRoom) {
        await invitePeopleToQuestRoom({
          roomId: currentRoom,
          personIds: [row.leadPersonId, ...memberPersonIds],
          db,
        });
      }
      if (!hadStoredRoom && row.proposalDocumentId != null) {
        await linkDocumentChatRoomIfNone(
          { documentId: row.proposalDocumentId, roomId: currentRoom },
          { db },
        );
      }
      if (!hadStoredRoom && linkedDocumentRoom && row.status !== 'proposed') {
        activatedCount += 1;
      }
      continue;
    }

    if (!row.chatRoomId || isExpiredQuestRoomClaim(row.chatRoomId)) {
      const roomId = await provisionQuestChannelOnAccept({
        questId: row.id,
        currentChatRoomId: row.chatRoomId,
        questName: row.name,
        leadPersonId: row.leadPersonId ?? null,
        leadName: row.leadName || 'Lead',
        memberPersonIds,
        memberNames: members.map((m) => m.memberName),
        db,
      });
      if (roomId && row.status !== 'proposed') {
        activatedCount += 1;
      }
      if (roomId && row.proposalDocumentId != null) {
        await linkDocumentChatRoomIfNone(
          { documentId: row.proposalDocumentId, roomId },
          { db },
        );
      }
    }
  }

  return activatedCount;
}
