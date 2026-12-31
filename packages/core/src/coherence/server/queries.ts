import {
  Coherence,
  coherences,
  spaces,
} from '@hypha-platform/storage-postgres';
import { DbConfig } from '../../server';
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  getTableColumns,
  isNotNull,
  lte,
  SQL,
  sql,
} from 'drizzle-orm';
import { CoherenceType } from '../coherence-types';
import { CoherenceTag } from '../coherence-tags';
import { CoherencePriority } from '../coherence-priorities';
import { attachCoherenceCapitals } from '../../network/capital-columns';

/** Columns present on both main and the long-lived preview branch. */
const coreCoherenceColumns = {
  id: coherences.id,
  creatorId: coherences.creatorId,
  spaceId: coherences.spaceId,
  title: coherences.title,
  description: coherences.description,
  type: coherences.type,
  priority: coherences.priority,
  slug: coherences.slug,
  roomId: coherences.roomId,
  archived: coherences.archived,
  views: coherences.views,
  messages: coherences.messages,
  tags: coherences.tags,
  dueAt: coherences.dueAt,
  progressStatus: coherences.progressStatus,
  board: coherences.board,
  assigneeIds: coherences.assigneeIds,
  source: coherences.source,
  externalId: coherences.externalId,
  createdAt: coherences.createdAt,
  updatedAt: coherences.updatedAt,
};

/** True for Postgres 42703: the statement names a column this database lacks. */
export function isMissingColumnError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (record.code === '42703') return true;
    if (
      typeof record.message === 'string' &&
      record.message.includes('does not exist') &&
      record.message.toLowerCase().includes('column')
    ) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

type OriginColumnKeys = 'originKind' | 'originClientId' | 'originClientLabel';

/** A database without the origin columns yet (a preview before its migration) reads as unknown. */
function withUnknownOrigin(row: Omit<Coherence, OriginColumnKeys>): Coherence {
  return {
    ...row,
    originKind: 'unknown',
    originClientId: null,
    originClientLabel: null,
  };
}

function completeCoherenceRow(
  row: Omit<
    Coherence,
    | 'assigneeAcknowledgedAt'
    | 'deadlineNotifyState'
    | 'indicativePayouts'
    | 'lastCommentAt'
    | 'leadImage'
    | 'videoUrl'
    | 'attachments'
    | 'sharedWithNetwork'
    | 'originKind'
    | 'originClientId'
    | 'originClientLabel'
  >,
): Coherence {
  return {
    ...row,
    assigneeAcknowledgedAt: {},
    deadlineNotifyState: {},
    indicativePayouts: [],
    lastCommentAt: null,
    leadImage: null,
    videoUrl: null,
    attachments: [],
    sharedWithNetwork: false,
    // A database without the origin columns yet (a preview before its migration) reads as unknown.
    originKind: 'unknown',
    originClientId: null,
    originClientLabel: null,
  };
}

type FindAllCoherencesInput = {
  spaceId?: number;
  search?: string;
  type?: CoherenceType;
  tags?: CoherenceTag[];
  priority?: CoherencePriority;
  includeArchived?: boolean;
  orderBy?: 'mostrecent' | 'mostmessages' | 'mostviews' | 'mostupvoted';
  progressStatus?: string;
  board?: string;
  assigneeId?: number;
  overdue?: boolean;
  /** When set, the database returns this page instead of every matching row. */
  limit?: number;
  offset?: number;
};

function coherenceListOrder(orderBy: FindAllCoherencesInput['orderBy']): SQL[] {
  // id breaks ties so LIMIT/OFFSET pages cannot overlap when the rank is equal.
  const tie = asc(coherences.id);
  switch (orderBy) {
    case 'mostrecent':
      return [desc(coherences.createdAt), tie];
    case 'mostmessages':
      return [desc(coherences.messages), tie];
    case 'mostviews':
      return [desc(coherences.views), tie];
    // 'mostupvoted' is resolved by the caller after aggregating upvote
    // summaries; recency is only the SQL-level pre-sort.
    default:
      return [desc(coherences.createdAt), tie];
  }
}

function coherenceListWhere({
  spaceId,
  search,
  type,
  tags,
  priority,
  includeArchived = false,
  progressStatus,
  board,
  assigneeId,
  overdue,
}: FindAllCoherencesInput) {
  return and(
    eq(coherences.spaceId, spaceId!),
    includeArchived ? undefined : eq(coherences.archived, false),
    search
      ? sql`(
              -- Full-text search for exact word matches (highest priority)
              (setweight(to_tsvector('english', ${coherences.title}), 'A') ||
               setweight(to_tsvector('english', ${coherences.description}), 'B')
              ) @@ plainto_tsquery('english', ${search})
              OR
              -- Partial word matching with ILIKE (case-insensitive)
              ${coherences.title} ILIKE ${'%' + search + '%'}
              OR
              ${coherences.description} ILIKE ${'%' + search + '%'}
            )`
      : undefined,
    type ? eq(coherences.type, type) : undefined,
    tags && tags.length > 0 ? arrayOverlaps(coherences.tags, tags) : undefined,
    priority ? eq(coherences.priority, priority) : undefined,
    progressStatus ? eq(coherences.progressStatus, progressStatus) : undefined,
    board ? eq(coherences.board, board) : undefined,
    assigneeId
      ? sql`${coherences.assigneeIds} @> ${JSON.stringify([assigneeId])}::jsonb`
      : undefined,
    overdue
      ? and(isNotNull(coherences.dueAt), lte(coherences.dueAt, new Date()))
      : undefined,
  );
}

/**
 * A non-finite offset, or one past the integers JavaScript can pass to
 * Postgres, is not the first page. Callers return no rows. A value such as
 * `1e20` is finite but `pg` sends it as scientific notation, which a bigint
 * offset rejects.
 */
export function coherencePageOffset(
  offset: number | undefined,
): number | 'overflow' {
  if (offset == null) return 0;
  if (!Number.isFinite(offset) || offset > Number.MAX_SAFE_INTEGER) {
    return 'overflow';
  }
  return offset > 0 ? Math.floor(offset) : 0;
}

function coherenceListPage(limit?: number, offset?: number) {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) return null;
  const pageOffset = coherencePageOffset(offset);
  if (pageOffset === 'overflow') return 'overflow' as const;
  return {
    limit: Math.floor(limit),
    offset: pageOffset,
  };
}

export const countCoherences = async (
  { db }: DbConfig,
  input: FindAllCoherencesInput,
): Promise<number> => {
  if (input.spaceId === undefined) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(coherences)
    .where(coherenceListWhere(input));
  return Number(row?.count ?? 0);
};

function isOutsideTransaction(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as { message?: unknown; cause?: unknown };
    const message = typeof record.message === 'string' ? record.message : '';
    if (message.includes('transaction block') || message.includes('25P01')) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

/**
 * A failed statement aborts the surrounding transaction. Save the point first
 * so a missing-column retry can still run. Outside a transaction the savepoint
 * is refused and the read runs as before.
 */
async function readInSavepoint<T>(
  db: DbConfig['db'],
  name: string,
  read: () => Promise<T>,
): Promise<T> {
  try {
    await db.execute(sql.raw(`SAVEPOINT ${name}`));
  } catch (error) {
    if (!isOutsideTransaction(error)) throw error;
    return read();
  }
  try {
    const result = await read();
    await db.execute(sql.raw(`RELEASE SAVEPOINT ${name}`));
    return result;
  } catch (error) {
    await db.execute(sql.raw(`ROLLBACK TO SAVEPOINT ${name}`));
    await db.execute(sql.raw(`RELEASE SAVEPOINT ${name}`));
    throw error;
  }
}

export const findAllCoherences = async (
  { db }: DbConfig,
  input: FindAllCoherencesInput,
) => {
  if (input.spaceId === undefined) {
    return [] as Coherence[];
  }
  const order = coherenceListOrder(input.orderBy);
  const where = coherenceListWhere(input);
  const page = coherenceListPage(input.limit, input.offset);
  if (page === 'overflow') return [];

  try {
    return await readInSavepoint(db, 'coherence_select_full', async () => {
      const query = db
        .select()
        .from(coherences)
        .where(where)
        .orderBy(...order);
      const rows = page
        ? await query.offset(page.offset).limit(page.limit)
        : await query;
      return attachCoherenceCapitals(db, rows);
    });
  } catch (error) {
    // A full select asks for columns this database may not have yet, which
    // fails the whole list and leaves every filter count at 0.
    if (!isMissingColumnError(error)) throw error;
  }

  // First retry with every column that existed before the origin columns, so a database that
  // only lacks those keeps its other values (lead image, attachments, sharing flag).
  try {
    return await readInSavepoint(
      db,
      'coherence_select_pre_origin',
      async () => {
        const {
          originKind,
          originClientId,
          originClientLabel,
          ...preOriginColumns
        } = getTableColumns(coherences);
        void originKind;
        void originClientId;
        void originClientLabel;
        const query = db
          .select(preOriginColumns)
          .from(coherences)
          .where(where)
          .orderBy(...order);
        const rows = page
          ? await query.offset(page.offset).limit(page.limit)
          : await query;
        return attachCoherenceCapitals(db, rows.map(withUnknownOrigin));
      },
    );
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
  }

  return readInSavepoint(db, 'coherence_select_core', async () => {
    const query = db
      .select(coreCoherenceColumns)
      .from(coherences)
      .where(where)
      .orderBy(...order);
    const rows = page
      ? await query.offset(page.offset).limit(page.limit)
      : await query;
    return attachCoherenceCapitals(db, rows.map(completeCoherenceRow));
  });
};

export const findCoherenceById = async (
  { id }: { id: number },
  { db }: DbConfig,
): Promise<Coherence | null> => {
  const [coherence] = await db
    .select()
    .from(coherences)
    .where(eq(coherences.id, id));
  return coherence ? coherence : null;
};

type FindCoherenceBySlugInput = {
  slug: string;
};

export const findCoherenceBySlug = async (
  { slug }: FindCoherenceBySlugInput,
  { db }: DbConfig,
): Promise<Coherence | null> => {
  const response = await db.query.coherences.findFirst({
    where: (coherences, { eq }) => eq(coherences.slug, slug),
  });

  if (!response) {
    return null;
  }

  const [row] = await attachCoherenceCapitals(db, [response]);
  return row ?? null;
};

/**
 * Resolve a signal previously written by an integration, so a retried POST
 * returns the original record instead of creating a duplicate.
 */
export const findCoherenceBySourceExternalId = async (
  {
    spaceId,
    source,
    externalId,
  }: { spaceId: number; source: string; externalId: string },
  { db }: DbConfig,
): Promise<Coherence | null> => {
  const [row] = await db
    .select()
    .from(coherences)
    .where(
      and(
        eq(coherences.spaceId, spaceId),
        eq(coherences.source, source),
        eq(coherences.externalId, externalId),
      ),
    )
    .limit(1);
  return row ?? null;
};

type CheckCoherenceSlugExistsInput = {
  slug: string;
};

export type CoherenceByRoomIdResult = {
  id: number;
  slug: string;
  title: string;
  roomId: string;
  spaceId: number;
  spaceSlug: string;
};

/** Resolve a signal thread Matrix room to its coherence slug and host space slug. */
export const findCoherenceByRoomId = async (
  { roomId }: { roomId: string },
  { db }: DbConfig,
): Promise<CoherenceByRoomIdResult | null> => {
  const trimmed = roomId.trim();
  if (!trimmed) return null;

  const [row] = await db
    .select({
      id: coherences.id,
      slug: coherences.slug,
      title: coherences.title,
      roomId: coherences.roomId,
      spaceId: coherences.spaceId,
      spaceSlug: spaces.slug,
    })
    .from(coherences)
    .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
    .where(and(eq(coherences.roomId, trimmed), eq(coherences.archived, false)))
    .limit(1);

  if (!row?.slug?.trim() || !row.spaceSlug?.trim() || !row.roomId?.trim()) {
    return null;
  }

  return {
    id: row.id,
    slug: row.slug.trim(),
    title: row.title,
    roomId: row.roomId.trim(),
    spaceId: row.spaceId!,
    spaceSlug: row.spaceSlug.trim(),
  };
};

/** Resolve a signal slug to its Matrix room and host space slug. */
export const findCoherenceBySlugWithSpace = async (
  { slug }: FindCoherenceBySlugInput,
  { db }: DbConfig,
): Promise<CoherenceByRoomIdResult | null> => {
  const trimmed = slug.trim();
  if (!trimmed) return null;

  const [row] = await db
    .select({
      id: coherences.id,
      slug: coherences.slug,
      title: coherences.title,
      roomId: coherences.roomId,
      spaceId: coherences.spaceId,
      spaceSlug: spaces.slug,
    })
    .from(coherences)
    .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
    .where(and(eq(coherences.slug, trimmed), eq(coherences.archived, false)))
    .limit(1);

  if (!row?.slug?.trim() || !row.spaceSlug?.trim() || !row.roomId?.trim()) {
    return null;
  }

  return {
    id: row.id,
    slug: row.slug.trim(),
    title: row.title,
    roomId: row.roomId.trim(),
    spaceId: row.spaceId!,
    spaceSlug: row.spaceSlug.trim(),
  };
};

export const checkCoherenceSlugExists = async (
  { slug }: CheckCoherenceSlugExistsInput,
  { db }: DbConfig,
): Promise<{ exists: boolean; coherenceId?: number }> => {
  const response = await db.query.coherences.findFirst({
    where: (coherences, { eq }) => eq(coherences.slug, slug),
  });

  const exists = !!response;
  const coherenceId = response?.id;
  return { exists, coherenceId };
};
