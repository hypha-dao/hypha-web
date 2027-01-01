import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import {
  spaceQuestDeliverables,
  spaceQuestMembers,
  spaceQuestMilestones,
  spaceQuests,
  spaceQuestUpdates,
  type SpaceQuest,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { originViewFromColumns, type OriginView } from '../../origin';
import { parseQuestCalendarDate } from '../calendar-date';
import {
  isQuestHealthState,
  isQuestMilestoneStatus,
  isQuestStatus,
  type QuestHealthState,
  type QuestStatus,
} from '../constants';
import { computeQuestHealth } from '../health-display';
import {
  bulletsToMarkdownList,
  stripViewerYouMarker,
  withoutPlaceholderLeadDuplicates,
} from '../markdown';
import type {
  QuestDeliverableRecord,
  QuestMemberRecord,
  QuestMilestoneRecord,
  QuestReward,
} from '../types';

/**
 * The read behind the quest list of the MCP: one page of quests, with filters, counts and
 * paging done by the database, and the parts (milestones, members, deliverables) loaded only
 * for the quests on that page. The update history is never loaded: health needs only a count
 * of this week's updates and the time of the latest one. It writes nothing and never reads
 * drafts. Every query carries one space id that the caller has already checked with the
 * access policy.
 */

export type QuestOrder = 'recentactivity' | 'newest' | 'targetdate';

export type QuestListingFilter = {
  spaceId: number;
  /** One quest by its slug (the single read). */
  slug?: string;
  /** Only quests where this person is the lead or a member. */
  mineOfPersonId?: number;
  /** The stored status. */
  status?: QuestStatus;
  includeArchived?: boolean;
  /** Only quests whose last activity (own change or update post) is at or after this instant. */
  updatedSince?: Date;
  /** Only quests with no activity (own change or update post) at or after this instant. */
  notUpdatedSince?: Date;
  /** Only quests with a milestone that is not done and whose due date is before today (UTC). */
  hasOverdueMilestone?: boolean;
  /** Default `recentactivity`. */
  order?: QuestOrder;
  offset: number;
  limit: number;
};

export type QuestListingRecord = {
  id: number;
  /** Permanent quest id. The first quest made from a draft shares the draft's; a later one has its own. */
  uid: string;
  slug: string;
  name: string;
  status: QuestStatus;
  domain?: string | null;
  goal: string;
  scopeInMarkdown: string;
  scopeOutMarkdown: string;
  successCriteria: string;
  rewards: QuestReward[];
  targetDate: string | null;
  leadPersonId: number | null;
  /** As stored; empty when none. */
  leadName: string;
  members: QuestMemberRecord[];
  milestones: QuestMilestoneRecord[];
  deliverables: QuestDeliverableRecord[];
  health: {
    state: QuestHealthState;
    marker: number;
    summary: string;
    updatesThisWeek: number;
    lastUpdateAt: string | null;
    daysToTarget: number | null;
  };
  /** The path that created the quest: kind and client name, never the client id. */
  origin: OriginView;
  proposalDocumentId: number | null;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
  stewardHealthSummaries: boolean;
  memberUpdateAlerts: boolean;
  deliverablesEnabled: boolean;
};

export type QuestListingCounts = Record<QuestStatus, number>;

export type QuestListing = {
  /** Stored statuses over the quests of the space (narrowed by `mineOfPersonId` only). */
  counts: QuestListingCounts;
  /** The quests that match the filters, before paging. */
  total: number;
  items: QuestListingRecord[];
};

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

function daysToTarget(targetDate: string | null, now: Date): number | null {
  const parsed = parseQuestCalendarDate(targetDate);
  if (!parsed) return null;
  const target = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return Math.round((target - today) / 86_400_000);
}

function buildHealth(
  row: SpaceQuest,
  status: QuestStatus,
  milestones: QuestMilestoneRecord[],
  updates: { week: number; lastAt: string | null },
  now: Date,
): QuestListingRecord['health'] {
  const computed =
    status === 'active'
      ? computeQuestHealth(
          { status, targetDate: row.targetDate, milestones },
          now,
        )
      : null;
  const state: QuestHealthState = computed
    ? computed.state
    : isQuestHealthState(row.healthState)
    ? row.healthState
    : 'on_track';
  const stored =
    typeof row.healthMarker === 'number' && Number.isFinite(row.healthMarker)
      ? Math.max(0, Math.min(100, row.healthMarker))
      : state === 'on_track'
      ? 80
      : state === 'at_risk'
      ? 48
      : 18;
  return {
    state,
    // a completed quest sits at the healthy end, as in the app
    marker: computed ? computed.marker : status === 'completed' ? 100 : stored,
    // a computed health has no stored summary
    summary: computed ? '' : row.healthSummary?.trim() ?? '',
    updatesThisWeek: updates.week,
    lastUpdateAt: updates.lastAt,
    daysToTarget: daysToTarget(row.targetDate, now),
  };
}

/** The latest update post of the quest row, or null. */
const latestUpdateExpr = sql`(select max(${spaceQuestUpdates.createdAt}) from ${spaceQuestUpdates}
  where ${spaceQuestUpdates.questId} = ${spaceQuests.id})`;

/**
 * The last activity of a quest: the later of its own `updated_at` and its latest update post.
 * Both are `timestamp` columns written as UTC.
 */
const activityExpr = sql`greatest(${spaceQuests.updatedAt}, coalesce(${latestUpdateExpr}, ${spaceQuests.updatedAt}))`;

/** A stored calendar date that starts `YYYY-MM-DD` (the shape the app writes), else null. */
const isoDayOf = (column: SQL): SQL =>
  sql`(case when ${column} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then left(${column}, 10) end)`;

const todayUtc = sql`to_char(now() at time zone 'utc', 'YYYY-MM-DD')`;

/** An instant as a plain UTC `timestamp`, to compare with the `timestamp` columns. */
const utcTimestamp = (instant: Date): SQL =>
  sql`(${instant.toISOString()}::timestamptz at time zone 'utc')`;

function questOrderBy(order: QuestOrder): SQL[] {
  switch (order) {
    case 'newest':
      return [desc(spaceQuests.createdAt), desc(spaceQuests.id)];
    case 'targetdate':
      return [
        sql`${isoDayOf(sql`${spaceQuests.targetDate}`)} asc nulls last`,
        desc(spaceQuests.id),
      ];
    default:
      // The last activity: the later of the latest update post and the quest's own last
      // change, the same time the activity filters use.
      return [sql`${activityExpr} desc`, desc(spaceQuests.id)];
  }
}

export async function readQuestsListing(
  { db }: DbConfig,
  filter: QuestListingFilter,
): Promise<QuestListing> {
  const now = new Date();
  const scope: SQL[] = [eq(spaceQuests.spaceId, filter.spaceId)];
  if (filter.mineOfPersonId !== undefined) {
    const person = filter.mineOfPersonId;
    scope.push(
      sql`(${spaceQuests.leadPersonId} = ${person} or exists (
        select 1 from ${spaceQuestMembers}
        where ${spaceQuestMembers.questId} = ${spaceQuests.id}
          and ${spaceQuestMembers.personId} = ${person}
      ))`,
    );
  }

  const countRows = await db
    .select({ status: spaceQuests.status, n: sql<number>`count(*)::int` })
    .from(spaceQuests)
    .where(and(...scope))
    .groupBy(spaceQuests.status);
  const counts: QuestListingCounts = {
    active: 0,
    proposed: 0,
    paused: 0,
    completed: 0,
    archived: 0,
  };
  for (const row of countRows) {
    const status: QuestStatus = isQuestStatus(row.status)
      ? row.status
      : 'active';
    counts[status] += Number(row.n);
  }

  const matching: SQL[] = [...scope];
  let total: number;
  if (filter.status) {
    matching.push(eq(spaceQuests.status, filter.status));
    total = counts[filter.status];
  } else if (filter.includeArchived) {
    total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  } else {
    matching.push(ne(spaceQuests.status, 'archived'));
    total =
      Object.values(counts).reduce((sum, n) => sum + n, 0) - counts.archived;
  }

  // Filters the status counts cannot answer: `total` is then counted with the same WHERE.
  const narrowing: SQL[] = [];
  if (filter.slug !== undefined) {
    narrowing.push(eq(spaceQuests.slug, filter.slug));
  }
  if (filter.updatedSince) {
    narrowing.push(
      sql`${activityExpr} >= ${utcTimestamp(filter.updatedSince)}`,
    );
  }
  if (filter.notUpdatedSince) {
    narrowing.push(
      sql`${activityExpr} < ${utcTimestamp(filter.notUpdatedSince)}`,
    );
  }
  if (filter.hasOverdueMilestone) {
    narrowing.push(
      sql`exists (select 1 from ${spaceQuestMilestones}
        where ${spaceQuestMilestones.questId} = ${spaceQuests.id}
          and ${spaceQuestMilestones.status} <> 'done'
          and ${isoDayOf(sql`${spaceQuestMilestones.dueDate}`)} < ${todayUtc})`,
    );
  }
  if (narrowing.length > 0) {
    matching.push(...narrowing);
    const [counted] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(spaceQuests)
      .where(and(...matching));
    total = Number(counted?.n ?? 0);
  }

  const rows = await db
    .select()
    .from(spaceQuests)
    .where(and(...matching))
    .orderBy(...questOrderBy(filter.order ?? 'recentactivity'))
    .limit(filter.limit)
    .offset(filter.offset);
  if (rows.length === 0) return { counts, total, items: [] };

  const ids = rows.map((row) => row.id);
  const [milestoneRows, memberRows, deliverableRows, updateRows] =
    await Promise.all([
      db
        .select()
        .from(spaceQuestMilestones)
        .where(inArray(spaceQuestMilestones.questId, ids))
        .orderBy(asc(spaceQuestMilestones.order), asc(spaceQuestMilestones.id)),
      db
        .select()
        .from(spaceQuestMembers)
        .where(inArray(spaceQuestMembers.questId, ids))
        .orderBy(asc(spaceQuestMembers.order), asc(spaceQuestMembers.id)),
      db
        .select()
        .from(spaceQuestDeliverables)
        .where(inArray(spaceQuestDeliverables.questId, ids))
        .orderBy(
          asc(spaceQuestDeliverables.order),
          asc(spaceQuestDeliverables.id),
        ),
      db
        .select({
          questId: spaceQuestUpdates.questId,
          week: sql<number>`(count(*) filter (where ${spaceQuestUpdates.createdAt} >= (now() at time zone 'utc') - interval '7 days'))::int`,
          lastAt: sql<
            string | null
          >`to_char(max(${spaceQuestUpdates.createdAt}), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
        })
        .from(spaceQuestUpdates)
        .where(inArray(spaceQuestUpdates.questId, ids))
        .groupBy(spaceQuestUpdates.questId),
    ]);

  const updatesByQuest = new Map(
    updateRows.map((row) => [
      row.questId,
      { week: Number(row.week), lastAt: row.lastAt },
    ]),
  );
  const group = <T extends { questId: number }>(list: T[]) => {
    const map = new Map<number, T[]>();
    for (const item of list) {
      const bucket = map.get(item.questId) ?? [];
      bucket.push(item);
      map.set(item.questId, bucket);
    }
    return map;
  };
  const milestonesBy = group(milestoneRows);
  const membersBy = group(memberRows);
  const deliverablesBy = group(deliverableRows);

  const items = rows.map((row): QuestListingRecord => {
    const status: QuestStatus = isQuestStatus(row.status)
      ? row.status
      : 'active';
    const leadName = stripViewerYouMarker(row.leadName ?? '').trim();
    const milestones: QuestMilestoneRecord[] = (
      milestonesBy.get(row.id) ?? []
    ).map((m) => ({
      id: m.id,
      questId: m.questId,
      order: m.order,
      name: m.name,
      description: m.description ?? '',
      dueDate: m.dueDate ?? null,
      ownerPersonId: m.ownerPersonId ?? null,
      ownerName: m.ownerName ?? null,
      status: isQuestMilestoneStatus(m.status) ? m.status : 'not_started',
    }));
    const cleanLead = leadName.toLowerCase();
    const members = withoutPlaceholderLeadDuplicates(
      (membersBy.get(row.id) ?? []).map(
        (m): QuestMemberRecord => ({
          id: m.id,
          questId: m.questId,
          personId: m.personId ?? null,
          memberName: m.memberName,
          // never part of the answer
          memberAvatarUrl: null,
          roleLabel: m.roleLabel ?? null,
          responsibilities: Array.isArray(m.responsibilities)
            ? m.responsibilities
            : [],
          order: m.order,
          // Person ids decide when both exist; the role label and the name are only a
          // fallback for legacy rows that carry no id.
          isLead:
            row.leadPersonId != null && m.personId != null
              ? m.personId === row.leadPersonId
              : m.roleLabel?.toLowerCase() === 'lead' ||
                Boolean(
                  cleanLead &&
                    stripViewerYouMarker(m.memberName).trim().toLowerCase() ===
                      cleanLead,
                ),
        }),
      ),
    );
    const scopeIn = Array.isArray(row.scopeIn) ? row.scopeIn : [];
    const scopeOut = Array.isArray(row.scopeOut) ? row.scopeOut : [];
    return {
      id: row.id,
      uid: row.uid,
      slug: row.slug,
      name: row.name,
      status,
      domain: row.domain ?? null,
      goal: row.goal ?? '',
      scopeInMarkdown:
        row.scopeInMarkdown?.trim() || bulletsToMarkdownList(scopeIn),
      scopeOutMarkdown:
        row.scopeOutMarkdown?.trim() || bulletsToMarkdownList(scopeOut),
      successCriteria: row.successCriteria ?? '',
      rewards: Array.isArray(row.rewards) ? row.rewards : [],
      targetDate: row.targetDate ?? null,
      leadPersonId: row.leadPersonId ?? null,
      leadName,
      members,
      milestones,
      deliverables: (deliverablesBy.get(row.id) ?? []).map((d) => ({
        id: d.id,
        questId: d.questId,
        name: d.name,
        url: d.url ?? null,
        note: d.note ?? null,
        order: d.order,
        updatedByPersonId: null,
        updatedByName: null,
        updatedAt: toIso(d.updatedAt) ?? '',
      })),
      health: buildHealth(
        row,
        status,
        milestones,
        updatesByQuest.get(row.id) ?? { week: 0, lastAt: null },
        now,
      ),
      origin: originViewFromColumns(row),
      proposalDocumentId: row.proposalDocumentId ?? null,
      acceptedAt: toIso(row.acceptedAt),
      createdAt: toIso(row.createdAt) ?? '',
      updatedAt: toIso(row.updatedAt) ?? '',
      stewardHealthSummaries: row.stewardHealthSummaries ?? true,
      memberUpdateAlerts: row.memberUpdateAlerts ?? true,
      deliverablesEnabled: row.deliverablesEnabled ?? false,
    };
  });

  return { counts, total, items };
}

export type QuestUpdateListingRecord = {
  id: number;
  kind: 'post' | 'edit_event' | 'agent_post';
  /** As stored, without the viewer marker; empty when none. */
  authorName: string;
  milestoneOrder: number | null;
  milestoneLabel: string | null;
  text: string;
  links: { label: string; url: string }[];
  origin: OriginView;
  createdAt: string;
};

/**
 * One page of the update posts of one quest, newest first, and how many there are. The quest id
 * comes from a quest row of the space the caller already passed the access policy for. The
 * author's person id and avatar, and the structured change of an edit, are not selected.
 */
export async function readQuestUpdatesPage(
  { db }: DbConfig,
  args: { questId: number; offset: number; limit: number },
): Promise<{ total: number; items: QuestUpdateListingRecord[] }> {
  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(spaceQuestUpdates)
    .where(eq(spaceQuestUpdates.questId, args.questId));
  const rows = await db
    .select({
      id: spaceQuestUpdates.id,
      kind: spaceQuestUpdates.kind,
      authorName: spaceQuestUpdates.authorName,
      milestoneOrder: spaceQuestUpdates.milestoneOrder,
      milestoneLabel: spaceQuestUpdates.milestoneLabel,
      text: spaceQuestUpdates.text,
      links: spaceQuestUpdates.links,
      originKind: spaceQuestUpdates.originKind,
      originClientLabel: spaceQuestUpdates.originClientLabel,
      createdAt: spaceQuestUpdates.createdAt,
    })
    .from(spaceQuestUpdates)
    .where(eq(spaceQuestUpdates.questId, args.questId))
    .orderBy(desc(spaceQuestUpdates.createdAt), desc(spaceQuestUpdates.id))
    .limit(args.limit)
    .offset(args.offset);
  return {
    total: Number(countRow?.n ?? 0),
    items: rows.map((row) => ({
      id: row.id,
      kind:
        row.kind === 'edit_event' || row.kind === 'agent_post'
          ? row.kind
          : 'post',
      authorName: stripViewerYouMarker(row.authorName ?? '').trim(),
      milestoneOrder: row.milestoneOrder ?? null,
      milestoneLabel: row.milestoneLabel ?? null,
      text: row.text ?? '',
      links: (Array.isArray(row.links) ? row.links : [])
        .filter(
          (link): link is { label: string; url: string; kind?: never } =>
            !!link && typeof link.url === 'string',
        )
        .map((link) => ({
          label: typeof link.label === 'string' ? link.label : '',
          url: link.url,
        })),
      origin: originViewFromColumns(row),
      createdAt: toIso(row.createdAt) ?? '',
    })),
  };
}
