import 'server-only';

import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  coherences,
  deals,
  documents,
  matrixUserLinks,
  people,
  spaceContextSections,
  spaceQuestDrafts,
  spaceQuests,
  spaces,
} from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';

/** What a discussion read or comment needs from the signal row. */
export type SignalRoom = {
  id: number;
  slug: string;
  /** The name a new discussion room gets, as in the app. */
  title: string;
  creatorId: number | null;
  archived: boolean;
  /** The Matrix room of the discussion; null until one is created. */
  roomId: string | null;
};

/** One signal of one checked space; null when the slug is not a signal of that space. */
export async function findSignalRoom(
  { spaceId, slug }: { spaceId: number; slug: string },
  { db }: DbConfig,
): Promise<SignalRoom | null> {
  const [row] = await db
    .select({
      id: coherences.id,
      slug: coherences.slug,
      title: coherences.title,
      creatorId: coherences.creatorId,
      archived: coherences.archived,
      roomId: coherences.roomId,
    })
    .from(coherences)
    .where(and(eq(coherences.spaceId, spaceId), eq(coherences.slug, slug)))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug ?? '',
    title: row.title,
    creatorId: row.creatorId,
    archived: row.archived === true,
    roomId: row.roomId?.trim() || null,
  };
}

/** The records that point at a room. */
export type RoomBindings = {
  /** Signals, archived ones included (at most two are listed). */
  signalIds: number[];
  /** Compass (Space Context) sections that point at it. */
  sectionIds: number[];
  /** Governance documents (proposal overlay) that point at it. */
  documentIds: number[];
  /**
   * Whether a space, a quest, a draft or a Pipeline deal points at it. Context
   * sections are `sectionIds` and proposals are `documentIds`, not this flag, so
   * a Compass room can be shared with the proposal that carries the same discussion.
   */
  elsewhere: boolean;
};

/** Which records point at a room. A signal's own room has that signal and nothing else. */
export async function findRoomBindings(
  { roomId }: { roomId: string },
  { db }: DbConfig,
): Promise<RoomBindings> {
  const [
    signalRows,
    spaceRows,
    proposalRows,
    sectionRows,
    questRows,
    draftRows,
    dealRows,
  ] = await Promise.all([
    db
      .select({ id: coherences.id })
      .from(coherences)
      .where(sql`btrim(${coherences.roomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: spaces.id })
      .from(spaces)
      .where(sql`btrim(${spaces.chatRoomId}) = ${roomId}`)
      .limit(1),
    db
      .select({ id: documents.id })
      .from(documents)
      .where(sql`btrim(${documents.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: spaceContextSections.id })
      .from(spaceContextSections)
      .where(sql`btrim(${spaceContextSections.chatRoomId}) = ${roomId}`)
      .limit(2),
    db
      .select({ id: spaceQuests.id })
      .from(spaceQuests)
      .where(sql`btrim(${spaceQuests.chatRoomId}) = ${roomId}`)
      .limit(1),
    db
      .select({ id: spaceQuestDrafts.id })
      .from(spaceQuestDrafts)
      .where(sql`btrim(${spaceQuestDrafts.chatRoomId}) = ${roomId}`)
      .limit(1),
    db
      .select({ id: deals.id })
      .from(deals)
      .where(sql`btrim(${deals.chatRoomId}) = ${roomId}`)
      .limit(1),
  ]);
  return {
    signalIds: signalRows.map((row) => row.id),
    sectionIds: sectionRows.map((row) => row.id),
    documentIds: proposalRows.map((row) => row.id),
    elsewhere:
      spaceRows.length + questRows.length + draftRows.length + dealRows.length >
      0,
  };
}

/**
 * Which of these rooms any record points at: the same tables as `findRoomBindings`, in one round of
 * queries for all of them.
 */
export async function findBoundRoomIds(
  { roomIds }: { roomIds: readonly string[] },
  { db }: DbConfig,
): Promise<Set<string>> {
  if (roomIds.length === 0) return new Set();
  const rows = await Promise.all(
    [
      { table: coherences, column: coherences.roomId },
      { table: spaces, column: spaces.chatRoomId },
      { table: documents, column: documents.chatRoomId },
      { table: spaceContextSections, column: spaceContextSections.chatRoomId },
      { table: spaceQuests, column: spaceQuests.chatRoomId },
      { table: spaceQuestDrafts, column: spaceQuestDrafts.chatRoomId },
      { table: deals, column: deals.chatRoomId },
    ].map(({ table, column }) => {
      const roomId = sql<string>`btrim(${column})`;
      return db
        .selectDistinct({ roomId })
        .from(table)
        .where(inArray(roomId, [...roomIds]));
    }),
  );
  return new Set(rows.flat().map((row) => row.roomId));
}

export type PersonMatrixLink = {
  environment: string;
  matrixUserId: string;
  encryptedAccessToken: string;
};

/**
 * Every Matrix account linked to one person, in all environments. By person id: the link table is
 * keyed by `people.sub`, which the domain `Person` never carries (`mapToDomainPerson` sets it to
 * undefined on purpose), so the join happens here and the account id stays inside the data layer.
 */
export async function findPersonMatrixLinks(
  { personId }: { personId: number },
  { db }: DbConfig,
): Promise<PersonMatrixLink[]> {
  return db
    .select({
      environment: matrixUserLinks.environment,
      matrixUserId: matrixUserLinks.matrixUserId,
      encryptedAccessToken: matrixUserLinks.encryptedAccessToken,
    })
    .from(people)
    .innerJoin(matrixUserLinks, eq(matrixUserLinks.privyUserId, people.sub))
    .where(eq(people.id, personId));
}

/**
 * The Matrix account of one person in one environment (the signal creator's, for full rights in
 * a new discussion room); null when the person has no link there. Lookup by the account id until
 * #2809.
 */
export async function findPersonMatrixAccount(
  { personId, environment }: { personId: number; environment: string | null },
  { db }: DbConfig,
): Promise<string | null> {
  const env = matrixUserLinks.environment.enumValues.find(
    (value) => value === environment,
  );
  if (!env) return null;
  const [row] = await db
    .select({ matrixUserId: matrixUserLinks.matrixUserId })
    .from(people)
    .innerJoin(matrixUserLinks, eq(matrixUserLinks.privyUserId, people.sub))
    .where(and(eq(people.id, personId), eq(matrixUserLinks.environment, env)))
    .limit(1);
  return row?.matrixUserId ?? null;
}

/**
 * Profile names of Matrix accounts. A linked account whose profile has no name maps to null; an
 * account with no link is absent. Lookup by the account id until #2809.
 */
export async function selectMatrixAccountNames(
  { matrixUserIds }: { matrixUserIds: string[] },
  { db }: DbConfig,
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (matrixUserIds.length === 0) return out;
  const rows = await db
    .select({
      matrixUserId: matrixUserLinks.matrixUserId,
      name: people.name,
      surname: people.surname,
    })
    .from(matrixUserLinks)
    .innerJoin(people, eq(people.sub, matrixUserLinks.privyUserId))
    .where(inArray(matrixUserLinks.matrixUserId, matrixUserIds));
  for (const row of rows) {
    const fullName = [row.name, row.surname]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' ');
    out.set(row.matrixUserId, fullName || null);
  }
  return out;
}

/** Profile name and handle of a Matrix account. An account with no link is absent. */
export type MatrixAccountPerson = {
  name: string | null;
  surname: string | null;
  nickname: string | null;
  slug: string | null;
};

/**
 * Profile fields of Matrix accounts, for naming people in Messages. Lookup by the account id
 * until #2809. An account with no link is absent.
 */
export async function selectMatrixAccountPeople(
  { matrixUserIds }: { matrixUserIds: string[] },
  { db }: DbConfig,
): Promise<Map<string, MatrixAccountPerson>> {
  const out = new Map<string, MatrixAccountPerson>();
  if (matrixUserIds.length === 0) return out;
  const rows = await db
    .select({
      matrixUserId: matrixUserLinks.matrixUserId,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      slug: people.slug,
    })
    .from(matrixUserLinks)
    .innerJoin(people, eq(people.sub, matrixUserLinks.privyUserId))
    .where(inArray(matrixUserLinks.matrixUserId, matrixUserIds));
  for (const row of rows) {
    out.set(row.matrixUserId, {
      name: row.name,
      surname: row.surname,
      nickname: row.nickname,
      slug: row.slug,
    });
  }
  return out;
}
