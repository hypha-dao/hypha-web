import 'server-only';

import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  coherences,
  deals,
  documents,
  matrixUserLinks,
  memberships,
  people,
  spaceContextSections,
  spaceQuestDrafts,
  spaceQuests,
  spaceQuestTasks,
  spaces,
} from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';
import { HYPHA_ROOM_TYPES, type HyphaRoomType } from '../room-types';

export type RoomRecordKind =
  | 'space'
  | 'signal'
  | 'proposal'
  | 'context'
  | 'quest'
  | 'questDraft'
  | 'questTask'
  | 'deal';

/** The `m.room.create` type a room of each kind of record carries. */
export const ROOM_TYPE_OF_RECORD: Record<RoomRecordKind, HyphaRoomType> = {
  space: HYPHA_ROOM_TYPES.space,
  signal: HYPHA_ROOM_TYPES.signal,
  proposal: HYPHA_ROOM_TYPES.proposal,
  context: HYPHA_ROOM_TYPES.context,
  quest: HYPHA_ROOM_TYPES.quest,
  questDraft: HYPHA_ROOM_TYPES.quest,
  questTask: HYPHA_ROOM_TYPES.questTask,
  deal: HYPHA_ROOM_TYPES.pipeline,
};

/**
 * The types a record's room may carry. A proposal shares the room of its quest or of its Compass
 * section, and each of those may hold the proposal's.
 */
export function roomTypesOfRecord(kind: RoomRecordKind): HyphaRoomType[] {
  const { proposal, quest, context } = HYPHA_ROOM_TYPES;
  if (kind === 'proposal') return [proposal, quest, context];
  if (kind === 'quest' || kind === 'questDraft') return [proposal, quest];
  if (kind === 'context') return [context, proposal];
  return [ROOM_TYPE_OF_RECORD[kind]];
}

/**
 * The records that may hold one and the same room: a quest, its draft and its proposal. A quest
 * that is proposed again brings another quest and proposal to the same room.
 */
export const QUEST_SHARING_KINDS: readonly RoomRecordKind[] = [
  'quest',
  'questDraft',
  'proposal',
];

/** The proposal and ratified agreement a Compass section is linked to. */
export async function findSectionDocumentIds(
  { sectionId }: { sectionId: number },
  { db }: DbConfig,
): Promise<number[]> {
  const [row] = await db
    .select({
      proposalId: spaceContextSections.proposalDocumentId,
      ratifiedId: spaceContextSections.ratifiedDocumentId,
    })
    .from(spaceContextSections)
    .where(eq(spaceContextSections.id, sectionId))
    .limit(1);
  return [row?.proposalId, row?.ratifiedId].filter(
    (id): id is number => id != null,
  );
}

/**
 * How many records of one sharing kind are read for a room. A room at the cap admits nobody, so it
 * is far above what a section or quest gathers: one proposal each time it is proposed again.
 */
export const SHARED_RECORD_CAP = 200;

/** One stored record that names a room as its own. */
export type RoomRecord = {
  kind: RoomRecordKind;
  id: number;
  spaceId: number | null;
  /** A quest's status; not read for other kinds. */
  status?: string;
};

/**
 * Every record that names this room. A room belongs to one record, to a quest with its draft
 * and its proposal, or to a Compass section with its proposals (all in one space); a caller that
 * gets any other mix must treat the room as belonging to none.
 */
export async function findRoomRecords(
  { roomId }: { roomId: string },
  { db }: DbConfig,
): Promise<RoomRecord[]> {
  const [
    spaceRows,
    signalRows,
    proposalRows,
    sectionRows,
    questRows,
    draftRows,
    taskRows,
    dealRows,
  ] = await Promise.all([
    db
      .select({ id: spaces.id, spaceId: spaces.id })
      .from(spaces)
      .where(sql`btrim(${spaces.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: coherences.id, spaceId: coherences.spaceId })
      .from(coherences)
      .where(sql`btrim(${coherences.roomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: documents.id, spaceId: documents.spaceId })
      .from(documents)
      .where(sql`btrim(${documents.chatRoomId}) = ${roomId}`)
      .limit(SHARED_RECORD_CAP),
    db
      .select({
        id: spaceContextSections.id,
        spaceId: spaceContextSections.spaceId,
      })
      .from(spaceContextSections)
      .where(sql`btrim(${spaceContextSections.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({
        id: spaceQuests.id,
        spaceId: spaceQuests.spaceId,
        status: spaceQuests.status,
      })
      .from(spaceQuests)
      .where(sql`btrim(${spaceQuests.chatRoomId}) = ${roomId}`)
      .limit(SHARED_RECORD_CAP),
    db
      .select({
        id: spaceQuestDrafts.id,
        spaceId: spaceQuestDrafts.spaceId,
      })
      .from(spaceQuestDrafts)
      .where(sql`btrim(${spaceQuestDrafts.chatRoomId}) = ${roomId}`)
      .limit(SHARED_RECORD_CAP),
    db
      .select({ id: spaceQuestTasks.id, spaceId: spaceQuests.spaceId })
      .from(spaceQuestTasks)
      .innerJoin(spaceQuests, eq(spaceQuests.id, spaceQuestTasks.questId))
      .where(sql`btrim(${spaceQuestTasks.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: deals.id, spaceId: deals.spaceId })
      .from(deals)
      .where(sql`btrim(${deals.chatRoomId}) = ${roomId}`)
      .limit(2),
  ]);
  const tagged = (
    kind: RoomRecordKind,
    rows: Array<Omit<RoomRecord, 'kind'>>,
  ): RoomRecord[] => rows.map((row) => ({ kind, ...row }));
  return [
    ...tagged('space', spaceRows),
    ...tagged('signal', signalRows),
    ...tagged('proposal', proposalRows),
    ...tagged('context', sectionRows),
    ...tagged('quest', questRows),
    ...tagged('questDraft', draftRows),
    ...tagged('questTask', taskRows),
    ...tagged('deal', dealRows),
  ];
}

/** Who wrote each of these quest drafts and whom they invited onto it. */
export async function findQuestDraftAudiences(
  { draftIds }: { draftIds: readonly number[] },
  { db }: DbConfig,
): Promise<Array<{ authorPersonId: number; payload: unknown }>> {
  if (draftIds.length === 0) return [];
  return db
    .select({
      authorPersonId: spaceQuestDrafts.authorPersonId,
      payload: spaceQuestDrafts.payload,
    })
    .from(spaceQuestDrafts)
    .where(inArray(spaceQuestDrafts.id, [...draftIds]));
}

export type LinkedPerson = {
  matrixUserId: string;
  personId: number;
  address: string | null;
};

/** The Hypha people behind these Matrix accounts, in any environment. */
export async function findPeopleByMatrixUserIds(
  { matrixUserIds }: { matrixUserIds: readonly string[] },
  { db }: DbConfig,
): Promise<LinkedPerson[]> {
  const ids = [...new Set(matrixUserIds)];
  if (ids.length === 0) return [];
  return db
    .select({
      matrixUserId: matrixUserLinks.matrixUserId,
      personId: people.id,
      address: people.address,
    })
    .from(matrixUserLinks)
    .innerJoin(people, eq(people.sub, matrixUserLinks.privyUserId))
    .where(inArray(matrixUserLinks.matrixUserId, ids));
}

/** Which of these people have a stored membership in any of these spaces. */
export async function findMemberPersonIds(
  {
    spaceIds,
    personIds,
  }: { spaceIds: readonly number[]; personIds: readonly number[] },
  { db }: DbConfig,
): Promise<number[]> {
  if (spaceIds.length === 0 || personIds.length === 0) return [];
  const rows = await db
    .select({ personId: memberships.personId })
    .from(memberships)
    .where(
      and(
        inArray(memberships.spaceId, [...spaceIds]),
        inArray(memberships.personId, [...personIds]),
      ),
    );
  return rows.map((row) => row.personId);
}

/** A space asking to join another is stored with its own id, not a person's, as the creator. */
const SPACE_MADE_PROPOSAL_TITLE = 'Invite Space';
const JOIN_REQUEST_LABEL = 'Invite';

/**
 * A proposal's space and the person who created it; no person when a space made it.
 * `joinRequest`: it asks for someone to become a member.
 */
export async function findProposalOwner(
  proposal: { documentSlug: string } | { documentId: number },
  { db }: DbConfig,
): Promise<{
  spaceId: number | null;
  creatorId: number | null;
  joinRequest: boolean;
} | null> {
  const [row] = await db
    .select({
      spaceId: documents.spaceId,
      creatorId: documents.creatorId,
      title: documents.title,
      label: documents.label,
    })
    .from(documents)
    .where(
      'documentId' in proposal
        ? eq(documents.id, proposal.documentId)
        : eq(documents.slug, proposal.documentSlug),
    )
    .limit(1);
  if (!row) return null;
  const joinRequest = row.label === JOIN_REQUEST_LABEL;
  const spaceMade = joinRequest && row.title === SPACE_MADE_PROPOSAL_TITLE;
  return {
    spaceId: row.spaceId,
    creatorId: spaceMade ? null : row.creatorId,
    joinRequest,
  };
}

export const ROOM_ALREADY_LINKED_MESSAGE =
  'This chat room is already used elsewhere.';
export const ROOM_NOT_LINKABLE_MESSAGE = 'This chat room cannot be used here.';

/** The record a browser is about to store a room on. */
export type RoomOwner =
  | { kind: 'space'; slug: string }
  | { kind: 'proposal'; slug: string }
  | { kind: 'context'; spaceSlug: string; sectionKey: string };

/** The owner's id, its space and the room it holds now; for a proposal also its label. */
export async function findRoomOwner(
  owner: RoomOwner,
  { db }: DbConfig,
): Promise<{
  id: number;
  spaceId: number | null;
  chatRoomId: string | null;
  label?: string | null;
} | null> {
  if (owner.kind === 'space') {
    const [row] = await db
      .select({ id: spaces.id, chatRoomId: spaces.chatRoomId })
      .from(spaces)
      .where(eq(spaces.slug, owner.slug))
      .limit(1);
    return row ? { ...row, spaceId: row.id } : null;
  }
  if (owner.kind === 'proposal') {
    const [row] = await db
      .select({
        id: documents.id,
        spaceId: documents.spaceId,
        chatRoomId: documents.chatRoomId,
        label: documents.label,
      })
      .from(documents)
      .where(eq(documents.slug, owner.slug))
      .limit(1);
    return row ?? null;
  }
  const [row] = await db
    .select({
      id: spaceContextSections.id,
      spaceId: spaceContextSections.spaceId,
      chatRoomId: spaceContextSections.chatRoomId,
    })
    .from(spaceContextSections)
    .innerJoin(spaces, eq(spaces.id, spaceContextSections.spaceId))
    .where(
      and(
        eq(spaces.slug, owner.spaceSlug),
        sql`${spaceContextSections.sectionKey} = ${owner.sectionKey}`,
      ),
    )
    .limit(1);
  return row ?? null;
}
