import 'server-only';

import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  coherences,
  documents,
  matrixUserLinks,
  people,
  spaceContextSections,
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

/**
 * Link a discussion room to a signal only if it has none (#2610 batch 4a): one conditional update,
 * so of two requests at once exactly one links its room and the other finds it. An archived
 * signal gets none. `updated_at` is left alone: a room is no edit of the signal. Returns whether
 * this call linked `roomId`, and the room the signal has now (null when it still has none).
 */
export async function linkSignalRoomIfNone(
  {
    signalId,
    spaceId,
    roomId,
  }: { signalId: number; spaceId: number; roomId: string },
  { db }: DbConfig,
): Promise<{ linked: boolean; roomId: string | null }> {
  const [row] = await db
    .update(coherences)
    .set({ roomId })
    .where(
      and(
        eq(coherences.id, signalId),
        eq(coherences.spaceId, spaceId),
        sql`coalesce(${coherences.archived}, false) = false`,
        sql`(${coherences.roomId} is null or btrim(${coherences.roomId}) = '')`,
      ),
    )
    .returning();
  if (row) return { linked: true, roomId };
  const [current] = await db
    .select({ roomId: coherences.roomId })
    .from(coherences)
    .where(and(eq(coherences.id, signalId), eq(coherences.spaceId, spaceId)))
    .limit(1);
  return { linked: false, roomId: current?.roomId?.trim() || null };
}

/** The records that point at a room. */
export type RoomBindings = {
  /** Signals, archived ones included (at most two are listed). */
  signalIds: number[];
  /** Whether a space, a proposal, a context section or a quest points at it. */
  elsewhere: boolean;
};

/** Which records point at a room. A signal's own room has that signal and nothing else. */
export async function findRoomBindings(
  { roomId }: { roomId: string },
  { db }: DbConfig,
): Promise<RoomBindings> {
  const [signalRows, spaceRows, proposalRows, sectionRows, questRows] =
    await Promise.all([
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
        .limit(1),
      db
        .select({ id: spaceContextSections.id })
        .from(spaceContextSections)
        .where(sql`btrim(${spaceContextSections.chatRoomId}) = ${roomId}`)
        .limit(1),
      db
        .select({ id: spaceQuests.id })
        .from(spaceQuests)
        .where(sql`btrim(${spaceQuests.chatRoomId}) = ${roomId}`)
        .limit(1),
    ]);
  return {
    signalIds: signalRows.map((row) => row.id),
    elsewhere:
      spaceRows.length +
        proposalRows.length +
        sectionRows.length +
        questRows.length >
      0,
  };
}

export type PersonMatrixLink = {
  environment: string;
  matrixUserId: string;
  encryptedAccessToken: string;
};

/**
 * Every Matrix account linked to one person, in all environments.
 * Lookup by the account id until #2809 (`matrix_user_links` is keyed by `people.sub`).
 */
export async function findPersonMatrixLinks(
  { sub }: { sub: string },
  { db }: DbConfig,
): Promise<PersonMatrixLink[]> {
  return db
    .select({
      environment: matrixUserLinks.environment,
      matrixUserId: matrixUserLinks.matrixUserId,
      encryptedAccessToken: matrixUserLinks.encryptedAccessToken,
    })
    .from(matrixUserLinks)
    .where(eq(matrixUserLinks.privyUserId, sub));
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
