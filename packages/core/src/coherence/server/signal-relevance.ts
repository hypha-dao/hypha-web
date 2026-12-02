import { sql, type SQL } from 'drizzle-orm';

/**
 * The `relevance` order of the signals list, built from small parts (#2775). Each part owns
 * its SQL: the sub-queries it needs (`with`) and its sort keys (`orderBy`). A ranking is a list
 * of parts applied in order, so a part can be added, swapped or reordered without touching the
 * others. Every part is scoped to the one space id the caller has already checked with the
 * access policy, and to the caller's own person id; no id comes from the end user.
 *
 * The parts read the signal row as `c` (the `coherences` table) and the shared `tagsArray`
 * expression, both defined by the list queries.
 */

export type RankingPart = {
  /** Named sub-queries this part needs, as `name as (...)`. Names are unique per part. */
  with?: SQL[];
  /** Sort keys, applied in order after the keys of the parts before this one. */
  orderBy: SQL[];
};

export type Ranking = { with: SQL | null; orderBy: SQL };

export function composeRanking(parts: RankingPart[]): Ranking {
  const ctes = parts.flatMap((part) => part.with ?? []);
  return {
    with: ctes.length > 0 ? sql`with ${sql.join(ctes, sql`, `)}` : null,
    orderBy: sql.join(
      parts.flatMap((part) => part.orderBy),
      sql`, `,
    ),
  };
}

/** Up voters minus down voters of the signal `c`: the "Top by voters" measure of the app. */
export const netVotersExpr = sql`(select (count(*) filter (where nv.direction is distinct from 'down'))
    - (count(*) filter (where nv.direction = 'down'))
  from coherence_upvotes nv where nv.coherence_id = c.id)`;

/**
 * Signals the person has not gone through come first: not voted on (in either direction)
 * and, by default, not created by them.
 */
export function notGoneThroughBy(
  personId: number,
  options: { createdCountsAsSeen?: boolean } = {},
): RankingPart {
  const created =
    options.createdCountsAsSeen === false
      ? sql`false`
      : sql`c.creator_id = ${personId}`;
  return {
    orderBy: [
      sql`(case when ${created} or exists (
        select 1 from coherence_upvotes gv
        where gv.coherence_id = c.id and gv.person_id = ${personId}
      ) then 1 else 0 end) asc`,
    ],
  };
}

/** Where "my tags" come from: a sub-query named `my_tags` with one lower-case `tag` per row. */
export type TagSource = { with: SQL[] };

const DEFAULT_LOOKBACK_DAYS = 90;
const WIDE_LOOKBACK_DAYS = 365;
/** Fewer actions than this in the default window widen it to the wide one. */
const MIN_ACTIONS_IN_WINDOW = 5;

/**
 * The tags (lower case, trimmed) on the signals of this space that the person created or voted
 * on (up or down) within the lookback. Without a lookback, it adapts: 90 days, widened to 365
 * when the person has fewer than 5 such actions in the last 90 days.
 */
export function tagsFromMyActivity(args: {
  spaceId: number;
  personId: number;
  tagsArray: (alias: string) => SQL;
  lookbackDays?: number;
}): TagSource {
  const { spaceId, personId, lookbackDays } = args;
  const window =
    lookbackDays !== undefined
      ? sql`select ${Math.trunc(lookbackDays)}::int as days`
      : sql`select case when count(*) filter (
            where act_at >= (now() at time zone 'utc') - make_interval(days => ${DEFAULT_LOOKBACK_DAYS})
          ) >= ${MIN_ACTIONS_IN_WINDOW}
          then ${DEFAULT_LOOKBACK_DAYS}::int else ${WIDE_LOOKBACK_DAYS}::int end as days
        from my_actions`;
  return {
    with: [
      sql`my_actions as (
        select m.id as coherence_id, m.created_at as act_at
        from coherences m
        where m.space_id = ${spaceId} and m.creator_id = ${personId}
        union all
        select v.coherence_id, v.updated_at as act_at
        from coherence_upvotes v
        join coherences m on m.id = v.coherence_id
        where m.space_id = ${spaceId} and v.person_id = ${personId}
      )`,
      sql`my_window as (${window})`,
      sql`my_tags as (
        select distinct lower(btrim(t.v)) as tag
        from my_actions a
        join coherences m on m.id = a.coherence_id
        cross join lateral jsonb_array_elements_text(${args.tagsArray(
          'm',
        )}) as t(v)
        where btrim(t.v) <> ''
          and a.act_at >= (now() at time zone 'utc') - make_interval(days => (select days from my_window))
      )`,
    ],
  };
}

/** Signals that carry more of "my tags" rank higher. */
export function matchesMyTags(
  source: TagSource,
  tagsArray: (alias: string) => SQL,
): RankingPart {
  return {
    with: source.with,
    orderBy: [
      sql`(select count(distinct lower(btrim(e.v)))
        from jsonb_array_elements_text(${tagsArray('c')}) as e(v)
        where lower(btrim(e.v)) in (select tag from my_tags)) desc`,
    ],
  };
}

/** Signals more people back (up voters minus down voters) rank higher. */
export function groupSupport(): RankingPart {
  return { orderBy: [sql`${netVotersExpr} desc`] };
}

/** The final tie-break: newest first, then by id. */
export function newestFirst(): RankingPart {
  return { orderBy: [sql`c.created_at desc`, sql`c.id desc`] };
}

/**
 * The `relevance` order: not gone through by me, then my tags, then group support, then newest.
 */
export function relevanceRanking(args: {
  spaceId: number;
  personId: number;
  tagsArray: (alias: string) => SQL;
  lookbackDays?: number;
}): Ranking {
  return composeRanking([
    notGoneThroughBy(args.personId),
    matchesMyTags(tagsFromMyActivity(args), args.tagsArray),
    groupSupport(),
    newestFirst(),
  ]);
}
