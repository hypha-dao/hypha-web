import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { coherences, people, spaces } from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';
import { findCoherenceUpvoteSummaries } from '../../coherence/server/coherence-upvotes';
import { isMissingColumnError } from '../../coherence/server/queries';
import {
  MEMBER_HOME_SIGNAL_PAGE_MAX,
  MEMBER_HOME_SIGNAL_PAGE_SIZE,
  memberHomeQueryWords,
  memberHomeSignalCounts,
  memberHomeSignalsSince,
  memberHomeSignalTimeSince,
  memberHomeSignalViewerRelation,
  type MemberHomeSignal,
  type MemberHomeSignalGroup,
  type MemberHomeSignalSort,
  type MemberHomeSignalsFilter,
  type MemberHomeSignalsPage,
} from '../member-home-feed';
import type { MemberSpaceRow } from '../member-intelligence';
import { MEMBER_HOME_CLOSED_SIGNAL_STATUSES } from '../member-situation';
import { loadChainMemberSpaces } from './member-intelligence';

/** Cards show a two-line excerpt; the full text stays on the signal page. */
const SIGNAL_EXCERPT_CHARS = 600;

/**
 * Where a page of signals ended: the sort keys of its last signal, as the
 * database wrote them (microseconds kept), and its id.
 */
export type MemberHomeSignalCursor = {
  sort: MemberHomeSignalSort;
  /** `greatest(created_at, last comment)` of the last signal. */
  activity: string;
  created: string;
  id: number;
};

const CURSOR_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/;
const CURSOR_TIME_FORMAT = 'YYYY-MM-DD HH24:MI:SS.US';

export function encodeMemberHomeSignalCursor(
  cursor: MemberHomeSignalCursor,
): string {
  return Buffer.from(
    JSON.stringify([cursor.sort, cursor.activity, cursor.created, cursor.id]),
    'utf8',
  ).toString('base64url');
}

/**
 * The cursor a request sent, or null when it is not one this server wrote for
 * `sort`. Every part is checked, since it goes into the query.
 */
export function decodeMemberHomeSignalCursor(
  raw: string,
  sort: MemberHomeSignalSort,
): MemberHomeSignalCursor | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 4) return null;
  const [cursorSort, activity, created, id] = parsed as unknown[];
  if (cursorSort !== sort) return null;
  if (typeof activity !== 'string' || !CURSOR_TIME.test(activity)) return null;
  if (typeof created !== 'string' || !CURSOR_TIME.test(created)) return null;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
    return null;
  }
  return { sort, activity, created, id };
}

export type MemberHomeSignalsRequest = MemberHomeSignalsFilter & {
  sort: MemberHomeSignalSort;
  /** Where the page before this one ended. None: the first page. */
  cursor?: MemberHomeSignalCursor | null;
  limit?: number;
};

/** `%`, `_` and `\` of a search word are text, not `LIKE` wildcards. */
function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function pageLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit)) {
    return MEMBER_HOME_SIGNAL_PAGE_SIZE;
  }
  return Math.min(MEMBER_HOME_SIGNAL_PAGE_MAX, Math.max(1, Math.floor(limit)));
}

const EMPTY_PAGE: MemberHomeSignalsPage = {
  items: [],
  total: 0,
  nextCursor: null,
  facets: { spaces: [], time: { all: 0, week: 0, month: 0 }, types: [] },
};

/**
 * One page of Latest signals: open signals in the member's spaces that were
 * raised, changed or commented on in the Home signals window, in the order
 * asked for, with vote totals, the viewer's own vote and who raised each.
 * A signal whose progress is closed (done, cancelled) is left out.
 *
 * The page is read by its sort keys, not by a row number: the next page
 * starts after the last signal of this one, so a signal that moves to the top
 * while someone reads on is neither shown twice nor does it push another one
 * out. `total` and the filter counts are of every matching signal, whatever
 * page this is.
 */
export async function readMemberHomeSignalsPage(
  memberSpaces: ReadonlyArray<Pick<MemberSpaceRow, 'id' | 'slug'>>,
  personId: number,
  now: Date,
  request: MemberHomeSignalsRequest,
  { db }: DbConfig,
): Promise<MemberHomeSignalsPage> {
  if (memberSpaces.length === 0) return EMPTY_PAGE;
  try {
    return await readPage(memberSpaces, personId, now, request, true, { db });
  } catch (error) {
    // A database that has not run migration 0150 yet: no comment times, so
    // both orders are by when the signal was raised.
    if (!isMissingColumnError(error)) throw error;
    return readPage(memberSpaces, personId, now, request, false, { db });
  }
}

async function readPage(
  memberSpaces: ReadonlyArray<Pick<MemberSpaceRow, 'id' | 'slug'>>,
  personId: number,
  now: Date,
  request: MemberHomeSignalsRequest,
  hasLastComment: boolean,
  { db }: DbConfig,
): Promise<MemberHomeSignalsPage> {
  const lastCommentAt = (
    hasLastComment
      ? sql<Date | null>`${coherences.lastCommentAt}`
      : sql<Date | null>`null::timestamptz`
  ).mapWith(coherences.lastCommentAt);
  // `created_at` and `updated_at` are plain timestamps holding UTC, so the
  // comment time is compared as UTC too, whatever the session time zone.
  const commentedAt = hasLastComment
    ? sql`(${coherences.lastCommentAt} at time zone 'UTC')`
    : sql`null::timestamp`;
  // Activity is a comment; a signal nobody commented on counts from when it
  // was raised. Editing a signal is not activity.
  const activityAt = sql`greatest(${coherences.createdAt}, ${commentedAt})`;
  const movedAt = sql`greatest(${coherences.createdAt}, ${coherences.updatedAt}, ${commentedAt})`;
  const since = memberHomeSignalsSince(now);
  // Compared as plain UTC timestamps, like the columns: a `timestamp` drops
  // the zone of the text it is read from, so the session time zone has no say.
  const activeSince = (from: Date) =>
    sql`${activityAt} >= ${from.toISOString()}::timestamp`;

  // Open signals of the window that match the search: what every count and
  // every page is taken from.
  const matching: SQL[] = [
    or(eq(coherences.archived, false), isNull(coherences.archived)) as SQL,
    isNotNull(coherences.slug),
    sql`lower(btrim(coalesce(${
      coherences.progressStatus
    }, ''))) not in (${sql.join(
      MEMBER_HOME_CLOSED_SIGNAL_STATUSES.map((status) => sql`${status}`),
      sql`, `,
    )})`,
    sql`${movedAt} >= ${since.toISOString()}::timestamp`,
    ...memberHomeQueryWords(request.query).map(
      (word) =>
        sql`(${coherences.title} || ' ' || ${spaces.title}) ilike ${likePattern(
          word,
        )}`,
    ),
  ];

  const groups: MemberHomeSignalGroup[] = await db
    .select({
      spaceSlug: spaces.slug,
      type: coherences.type,
      all: sql<number>`cast(count(*) as integer)`,
      week: sql<number>`cast(count(*) filter (where ${activeSince(
        memberHomeSignalTimeSince('week', now),
      )}) as integer)`,
      month: sql<number>`cast(count(*) filter (where ${activeSince(
        memberHomeSignalTimeSince('month', now),
      )}) as integer)`,
    })
    .from(coherences)
    .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
    .where(
      and(
        inArray(
          coherences.spaceId,
          memberSpaces.map((space) => space.id),
        ),
        ...matching,
      ),
    )
    .groupBy(spaces.slug, coherences.type);

  const time = request.time ?? 'all';
  const type = (request.type ?? '').trim();
  // Only the member's own spaces can be chosen; any other slug is dropped.
  const memberSlugs = new Set(memberSpaces.map((space) => space.slug));
  const chosenSlugs = [...new Set(request.spaces ?? [])].filter((slug) =>
    memberSlugs.has(slug),
  );
  const askedForSpaces = (request.spaces ?? []).length > 0;
  const counts = memberHomeSignalCounts(
    groups.map((group) => ({
      ...group,
      all: Number(group.all) || 0,
      week: Number(group.week) || 0,
      month: Number(group.month) || 0,
    })),
    {
      // Chosen spaces that are not the member's leave nothing, not everything.
      spaces: askedForSpaces && chosenSlugs.length === 0 ? [''] : chosenSlugs,
      time,
      type,
    },
  );

  const spaceIds = memberSpaces
    .filter((space) => !askedForSpaces || chosenSlugs.includes(space.slug))
    .map((space) => space.id);
  // The type as the rows store it: the filter names it trimmed.
  const storedTypes = type
    ? [
        ...new Set(
          groups.flatMap((group) =>
            group.type != null && group.type.trim() === type
              ? [group.type]
              : [],
          ),
        ),
      ]
    : null;
  if (
    counts.total === 0 ||
    spaceIds.length === 0 ||
    (storedTypes && storedTypes.length === 0)
  ) {
    return { items: [], nextCursor: null, ...counts };
  }

  const cursor = request.cursor ?? null;
  const byNewest = request.sort === 'newest';
  const after = !cursor
    ? undefined
    : byNewest
    ? sql`(${coherences.createdAt}, ${coherences.id}) < (${cursor.created}::timestamp, ${cursor.id}::integer)`
    : sql`(${activityAt}, ${coherences.createdAt}, ${coherences.id}) < (${cursor.activity}::timestamp, ${cursor.created}::timestamp, ${cursor.id}::integer)`;
  const limit = pageLimit(request.limit);
  const read = db
    .select({
      id: coherences.id,
      slug: coherences.slug,
      roomId: coherences.roomId,
      title: coherences.title,
      description: sql<string>`left(${coherences.description}, ${SIGNAL_EXCERPT_CHARS})`,
      type: coherences.type,
      messages: coherences.messages,
      archived: coherences.archived,
      createdAt: coherences.createdAt,
      updatedAt: coherences.updatedAt,
      lastCommentAt,
      assigneeIds: coherences.assigneeIds,
      dueAt: coherences.dueAt,
      creatorId: coherences.creatorId,
      creatorName: people.name,
      creatorSurname: people.surname,
      creatorAvatarUrl: people.avatarUrl,
      activityKey: sql<string>`to_char(${activityAt}, ${sql.raw(
        `'${CURSOR_TIME_FORMAT}'`,
      )})`,
      createdKey: sql<string>`to_char(${coherences.createdAt}, ${sql.raw(
        `'${CURSOR_TIME_FORMAT}'`,
      )})`,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      web3SpaceId: spaces.web3SpaceId,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
    })
    .from(coherences)
    .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
    .leftJoin(people, eq(people.id, coherences.creatorId))
    .where(
      and(
        inArray(coherences.spaceId, spaceIds),
        ...matching,
        time === 'all'
          ? undefined
          : activeSince(memberHomeSignalTimeSince(time, now)),
        storedTypes ? inArray(coherences.type, storedTypes) : undefined,
        after,
      ),
    );
  // One more than the page: its presence says there is a next page.
  const rows = await (byNewest
    ? read.orderBy(desc(coherences.createdAt), desc(coherences.id))
    : read.orderBy(
        sql`${activityAt} desc`,
        desc(coherences.createdAt),
        desc(coherences.id),
      )
  ).limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const upvotes = await findCoherenceUpvoteSummaries(
    { coherenceIds: page.map((row) => row.id), viewerPersonId: personId },
    { db },
  );
  const items = page.flatMap((row): MemberHomeSignal[] => {
    const summary = upvotes[row.id];
    if (!row.slug || !summary) return [];
    return [
      {
        id: row.id,
        slug: row.slug,
        roomId: row.roomId ?? null,
        title: row.title,
        description: row.description ?? '',
        type: row.type,
        messages: row.messages ?? 0,
        archived: row.archived ?? false,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
        lastCommentAt: row.lastCommentAt
          ? row.lastCommentAt.toISOString()
          : null,
        creator:
          row.creatorId == null
            ? null
            : {
                id: row.creatorId,
                name: [row.creatorName, row.creatorSurname]
                  .map((part) => part?.trim())
                  .filter(Boolean)
                  .join(' '),
                avatarUrl: row.creatorAvatarUrl?.trim() || null,
              },
        ...memberHomeSignalViewerRelation(row, personId),
        dueAt: row.dueAt ? row.dueAt.toISOString() : null,
        web3SpaceId: row.web3SpaceId,
        upvotes: summary,
        spaceSlug: row.spaceSlug,
        spaceTitle: row.spaceTitle,
        spaceLogo: {
          logoUrl: row.logoUrl,
          ecosystemLogoUrlLight: row.ecosystemLogoUrlLight,
          ecosystemLogoUrlDark: row.ecosystemLogoUrlDark,
        },
      },
    ];
  });
  return {
    items,
    total: counts.total,
    nextCursor:
      rows.length > limit && last
        ? encodeMemberHomeSignalCursor({
            sort: request.sort,
            activity: last.activityKey,
            created: last.createdKey,
            id: last.id,
          })
        : null,
    facets: counts.facets,
  };
}

/**
 * A page of Latest signals for the signed-in member, scoped to the spaces
 * they belong to on chain. Null when the person does not exist.
 */
export async function getMemberHomeSignalsPage(
  {
    personId,
    now = new Date(),
    ...request
  }: MemberHomeSignalsRequest & { personId: number; now?: Date },
  { db }: DbConfig,
): Promise<MemberHomeSignalsPage | null> {
  const [person] = await db
    .select({ id: people.id, slug: people.slug, address: people.address })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (!person?.slug) return null;
  const memberSpaces = await loadChainMemberSpaces(person.address, { db });
  return readMemberHomeSignalsPage(memberSpaces, person.id, now, request, {
    db,
  });
}
