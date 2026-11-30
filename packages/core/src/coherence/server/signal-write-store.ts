import 'server-only';

import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { coherences, spaces } from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';
import type { CoherenceSignalType } from '../coherence-types';
import {
  normalizeSignalWorkflowConfig,
  resolveDefaultBoard,
  resolveDefaultProgressStatus,
} from '../signal-workflow';
import {
  originToColumns,
  originViewFromColumns,
  type Origin,
  type OriginView,
} from '../../origin';

/**
 * The data layer of signal creation for AI clients (#2744): its own insert, not the app's
 * `createCoherence`. It writes what a signal is (space, creator, type, title, description, tags)
 * plus the origin, and nothing a caller chooses beyond that.
 *
 * Legacy task fields are still set to the same defaults the app uses (default status and board
 * from the space's workflow, the creator as assignee), so the signal shows in every view exactly
 * like one created in the app without those choices. They are compatibility, not part of what a
 * signal is, and the space's workflow config is only read here, never written.
 */

/** Two-key advisory lock namespace for signal creation (the issue number, like `2515`). */
const SIGNAL_CREATE_LOCK_NAMESPACE = 2744;

export type NewSignal = {
  spaceId: number;
  creatorId: number;
  type: CoherenceSignalType;
  title: string;
  description: string;
  tags: string[];
  /**
   * A board slug the caller chose (already checked by the feature against the space's active
   * boards). Absent: the space's default board, as in the app. Checked again here, in the same
   * transaction that reads the workflow, so a board archived meanwhile is never written.
   */
  board?: string;
};

/** Thrown when the chosen board is no longer an active board of the space. */
export class UnknownBoardError extends Error {
  constructor() {
    super('The board is not an active board of this space');
    this.name = 'UnknownBoardError';
  }
}

export type StoredSignal = {
  id: number;
  slug: string;
  type: string;
  title: string;
  description: string;
  tags: string[];
  createdAt: Date;
  origin: OriginView;
  board: string | null;
};

export type DuplicateRule = {
  /** Serialises identical writes; equal for writes that would be duplicates. */
  fingerprint: string;
  /**
   * Rows created in the last `windowSeconds` are candidates. Measured by the database clock, the
   * same clock that set `created_at`, so app and database clocks cannot disagree.
   */
  windowSeconds: number;
  /** True when an existing row has the same content as the new one. */
  sameContent: (row: { title: string; description: string }) => boolean;
};

const returned = {
  id: coherences.id,
  slug: coherences.slug,
  type: coherences.type,
  title: coherences.title,
  description: coherences.description,
  tags: coherences.tags,
  createdAt: coherences.createdAt,
  board: coherences.board,
  originKind: coherences.originKind,
  originClientLabel: coherences.originClientLabel,
};

type ReturnedRow = {
  id: number;
  slug: string | null;
  type: string;
  title: string;
  description: string;
  tags: string[] | null;
  createdAt: Date;
  board: string | null;
  originKind: string;
  originClientLabel: string | null;
};

/** Only the listed fields leave the store; the client id stays in the database. */
function toStored(row: ReturnedRow): StoredSignal {
  return {
    id: row.id,
    slug: row.slug ?? '',
    type: row.type,
    title: row.title,
    description: row.description,
    tags: row.tags ?? [],
    createdAt: row.createdAt,
    board: row.board,
    origin: originViewFromColumns({
      originKind: row.originKind,
      originClientLabel: row.originClientLabel,
    }),
  };
}

/**
 * Create the signal, unless the same person already created the same content in the same space
 * through the same client within the duplicate window: then return that one with
 * `duplicate: true`. Identical writes that arrive together are serialised by a transaction-scoped
 * advisory lock on the fingerprint, so the second one finds the first one's row.
 */
export async function createSignalUnlessDuplicate(
  signal: NewSignal,
  duplicate: DuplicateRule,
  { db, origin }: DbConfig & { origin: Origin },
): Promise<{ signal: StoredSignal; duplicate: boolean }> {
  // Validate the origin first: the server sets it from the path, never from the input.
  const originColumnValues = originToColumns(origin);

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${SIGNAL_CREATE_LOCK_NAMESPACE}, hashtext(${duplicate.fingerprint}))`,
    );

    const recent = await tx
      .select(returned)
      .from(coherences)
      .where(
        and(
          eq(coherences.spaceId, signal.spaceId),
          eq(coherences.creatorId, signal.creatorId),
          eq(coherences.originKind, originColumnValues.originKind),
          originColumnValues.originClientId === null
            ? sql`${coherences.originClientId} is null`
            : eq(coherences.originClientId, originColumnValues.originClientId),
          sql`${coherences.createdAt} >= now() - make_interval(secs => ${duplicate.windowSeconds})`,
        ),
      )
      // No row cap: the rate limit and the window keep the candidates few, and a cap could hide
      // an older match that is still inside the window.
      .orderBy(desc(coherences.createdAt));
    const existing = recent.find((row) => duplicate.sameContent(row));
    if (existing) return { signal: toStored(existing), duplicate: true };

    const [space] = await tx
      .select({ signalWorkflow: spaces.signalWorkflow })
      .from(spaces)
      .where(eq(spaces.id, signal.spaceId))
      .limit(1);
    if (!space) throw new Error('Space not found for the new signal');
    const workflow = normalizeSignalWorkflowConfig(space.signalWorkflow);
    if (
      signal.board !== undefined &&
      !workflow.boards.some((b) => b.slug === signal.board && !b.archived)
    ) {
      throw new UnknownBoardError();
    }

    // Values are listed one by one: nothing a caller adds to the input reaches the insert.
    const [row] = await tx
      .insert(coherences)
      .values({
        creatorId: signal.creatorId,
        spaceId: signal.spaceId,
        slug: `coh-${uuidv4().slice(0, 8)}`,
        type: signal.type,
        title: signal.title,
        description: signal.description,
        tags: signal.tags,
        archived: false,
        // Legacy task fields, app defaults (see the file comment).
        progressStatus: resolveDefaultProgressStatus(workflow),
        board: signal.board ?? resolveDefaultBoard(workflow),
        assigneeIds: [signal.creatorId],
        ...originColumnValues,
      })
      .returning();
    if (!row) throw new Error('The new signal was not stored');
    return { signal: toStored(row), duplicate: false };
  });
}

/** What a write feature needs to know about a signal before it changes it. */
export type SignalForWrite = {
  id: number;
  slug: string;
  creatorId: number | null;
  archived: boolean;
  type: string;
  title: string;
  description: string;
  tags: string[];
  board: string | null;
};

/**
 * The signals with these slugs IN THIS SPACE only: a slug of another space is simply not found,
 * so a write can never reach a signal outside the space its access was checked for.
 */
export async function findSignalsInSpace(
  { spaceId, slugs }: { spaceId: number; slugs: string[] },
  { db }: DbConfig,
): Promise<SignalForWrite[]> {
  if (slugs.length === 0) return [];
  const rows = await db
    .select({
      id: coherences.id,
      slug: coherences.slug,
      creatorId: coherences.creatorId,
      archived: coherences.archived,
      type: coherences.type,
      title: coherences.title,
      description: coherences.description,
      tags: coherences.tags,
      board: coherences.board,
    })
    .from(coherences)
    .where(
      and(eq(coherences.spaceId, spaceId), inArray(coherences.slug, slugs)),
    );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug ?? '',
    creatorId: row.creatorId,
    archived: row.archived === true,
    type: row.type,
    title: row.title,
    description: row.description,
    tags: row.tags ?? [],
    board: row.board,
  }));
}

/** The fields an AI client may change on a signal (#2775). Nothing else is ever written. */
export type SignalFieldsPatch = {
  title?: string;
  description?: string;
  tags?: string[];
  type?: CoherenceSignalType;
  board?: string;
  archived?: boolean;
};

const PATCH_KEYS = [
  'title',
  'description',
  'tags',
  'type',
  'board',
  'archived',
] as const satisfies readonly (keyof SignalFieldsPatch)[];

/**
 * Change only the given fields of one signal of one space, and set `updated_at` when anything
 * changed. Unlike the app's full edit, a field that is not given is never touched (no task field
 * is reset). The row is written only if it is still in the space and still has the archived
 * state the feature checked (`expectArchived`); otherwise nothing is written and the result is
 * `conflict`. Fields equal to the stored value are left out; nothing left means no write.
 */
export async function updateSignalFields(
  {
    signalId,
    spaceId,
    expectArchived,
    patch,
  }: {
    signalId: number;
    spaceId: number;
    expectArchived: boolean;
    patch: SignalFieldsPatch;
  },
  { db }: DbConfig,
): Promise<
  | {
      outcome: 'updated';
      changed: (keyof SignalFieldsPatch)[];
      /** The row as this transaction left it. */
      signal: UpdatedSignalRow;
    }
  | { outcome: 'unchanged'; signal: UpdatedSignalRow }
  | { outcome: 'conflict' }
> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select(updatedRowColumns)
      .from(coherences)
      .where(and(eq(coherences.id, signalId), eq(coherences.spaceId, spaceId)))
      .for('update');
    if (!row || (row.archived === true) !== expectArchived) {
      return { outcome: 'conflict' as const };
    }
    const current: Record<keyof SignalFieldsPatch, unknown> = {
      title: row.title,
      description: row.description,
      tags: row.tags ?? [],
      type: row.type,
      board: row.board,
      archived: row.archived === true,
    };
    const set: Partial<typeof coherences.$inferInsert> = {};
    const changed: (keyof SignalFieldsPatch)[] = [];
    for (const key of PATCH_KEYS) {
      const next = patch[key];
      if (next === undefined) continue;
      if (JSON.stringify(next) === JSON.stringify(current[key])) continue;
      (set as Record<string, unknown>)[key] = next;
      changed.push(key);
    }
    if (changed.length === 0) {
      return { outcome: 'unchanged' as const, signal: toUpdatedRow(row) };
    }
    if (set.board !== undefined) {
      // Checked again here, like the create: a board archived since the feature's check is never
      // written. The workflow read takes no lock, so this narrows the window rather than closing it.
      const [space] = await tx
        .select({ signalWorkflow: spaces.signalWorkflow })
        .from(spaces)
        .where(eq(spaces.id, spaceId))
        .limit(1);
      const workflow = normalizeSignalWorkflowConfig(space?.signalWorkflow);
      if (!workflow.boards.some((b) => b.slug === set.board && !b.archived)) {
        throw new UnknownBoardError();
      }
    }
    const [updated] = await tx
      .update(coherences)
      .set({ ...set, updatedAt: sql`now()` })
      .where(and(eq(coherences.id, signalId), eq(coherences.spaceId, spaceId)))
      .returning();
    if (!updated) return { outcome: 'conflict' as const };
    return {
      outcome: 'updated' as const,
      changed,
      signal: toUpdatedRow(updated),
    };
  });
}

/** The fields of a signal an update reports back, as stored. */
export type UpdatedSignalRow = {
  title: string;
  description: string;
  tags: string[];
  type: string;
  board: string | null;
  archived: boolean;
  updatedAt: Date;
};

const updatedRowColumns = {
  archived: coherences.archived,
  title: coherences.title,
  description: coherences.description,
  tags: coherences.tags,
  type: coherences.type,
  board: coherences.board,
  updatedAt: coherences.updatedAt,
};

function toUpdatedRow(row: {
  archived: boolean | null;
  title: string;
  description: string;
  tags: string[] | null;
  type: string;
  board: string | null;
  updatedAt: Date;
}): UpdatedSignalRow {
  return {
    title: row.title,
    description: row.description,
    tags: row.tags ?? [],
    type: row.type,
    board: row.board,
    archived: row.archived === true,
    updatedAt: row.updatedAt,
  };
}
