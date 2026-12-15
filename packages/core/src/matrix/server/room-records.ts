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
  spaceQuests,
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
  | 'deal';

/** The `m.room.create` type a room of each kind of record carries. */
export const ROOM_TYPE_OF_RECORD: Record<RoomRecordKind, HyphaRoomType> = {
  space: HYPHA_ROOM_TYPES.space,
  signal: HYPHA_ROOM_TYPES.signal,
  proposal: HYPHA_ROOM_TYPES.proposal,
  context: HYPHA_ROOM_TYPES.context,
  quest: HYPHA_ROOM_TYPES.quest,
  deal: HYPHA_ROOM_TYPES.pipeline,
};

/** One stored record that names a room as its own. */
export type RoomRecord = {
  kind: RoomRecordKind;
  id: number;
  spaceId: number | null;
};

/**
 * Every record that names this room. A room belongs to exactly one record, so a caller that gets
 * more than one must treat the room as belonging to none.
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
      .limit(2),
    db
      .select({
        id: spaceContextSections.id,
        spaceId: spaceContextSections.spaceId,
      })
      .from(spaceContextSections)
      .where(sql`btrim(${spaceContextSections.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: spaceQuests.id, spaceId: spaceQuests.spaceId })
      .from(spaceQuests)
      .where(sql`btrim(${spaceQuests.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: deals.id, spaceId: deals.spaceId })
      .from(deals)
      .where(sql`btrim(${deals.chatRoomId}) = ${roomId}`)
      .limit(2),
  ]);
  const tagged = (
    kind: RoomRecordKind,
    rows: Array<{ id: number; spaceId: number | null }>,
  ): RoomRecord[] => rows.map((row) => ({ kind, ...row }));
  return [
    ...tagged('space', spaceRows),
    ...tagged('signal', signalRows),
    ...tagged('proposal', proposalRows),
    ...tagged('context', sectionRows),
    ...tagged('quest', questRows),
    ...tagged('deal', dealRows),
  ];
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

/** A proposal's space and creator, by document slug. */
export async function findProposalOwner(
  { documentSlug }: { documentSlug: string },
  { db }: DbConfig,
): Promise<{ spaceId: number | null; creatorId: number } | null> {
  const [row] = await db
    .select({ spaceId: documents.spaceId, creatorId: documents.creatorId })
    .from(documents)
    .where(eq(documents.slug, documentSlug))
    .limit(1);
  return row ?? null;
}

export const ROOM_ALREADY_LINKED_MESSAGE =
  'This chat room is already used elsewhere.';

/** The record a browser is about to store a room on. */
export type RoomOwner =
  | { kind: 'space'; slug: string }
  | { kind: 'proposal'; slug: string }
  | { kind: 'context'; spaceSlug: string; sectionKey: string };

async function findOwnerId(owner: RoomOwner, { db }: DbConfig) {
  if (owner.kind === 'space') {
    const [row] = await db
      .select({ id: spaces.id })
      .from(spaces)
      .where(eq(spaces.slug, owner.slug))
      .limit(1);
    return row?.id;
  }
  if (owner.kind === 'proposal') {
    const [row] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.slug, owner.slug))
      .limit(1);
    return row?.id;
  }
  const [row] = await db
    .select({ id: spaceContextSections.id })
    .from(spaceContextSections)
    .innerJoin(spaces, eq(spaces.id, spaceContextSections.spaceId))
    .where(
      and(
        eq(spaces.slug, owner.spaceSlug),
        sql`${spaceContextSections.sectionKey} = ${owner.sectionKey}`,
      ),
    )
    .limit(1);
  return row?.id;
}

/** True when a record other than `owner` already names this room. */
export async function isRoomLinkedElsewhere(
  { roomId, owner }: { roomId: string; owner: RoomOwner },
  { db }: DbConfig,
): Promise<boolean> {
  const records = await findRoomRecords({ roomId: roomId.trim() }, { db });
  if (records.length === 0) return false;
  const ownerId = await findOwnerId(owner, { db });
  return records.some(
    (record) => record.kind !== owner.kind || record.id !== ownerId,
  );
}
