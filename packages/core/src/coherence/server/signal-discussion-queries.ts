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
  archived: boolean;
  /** The Matrix room of the discussion; null until someone opens it in the app. */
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
    archived: row.archived === true,
    roomId: row.roomId?.trim() || null,
  };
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
