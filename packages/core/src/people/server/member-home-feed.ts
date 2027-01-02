import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  coherences,
  documents,
  people,
  spaceQuestMembers,
  spaceQuestMilestones,
  spaceQuestTaskAssignees,
  spaceQuestTasks,
  spaceQuests,
  spaceScheduledItems,
  spaces,
} from '@hypha-platform/storage-postgres';
import { daoProposalsImplementationConfig } from '@hypha-platform/core/generated';

import type { DbConfig } from '../../server';
import type { Person } from '../types';
import { resolvedPersonRow } from './resolved-person-row';
import { readMemberVotingPowerBySpace } from '../../coherence/server/web3/get-member-voting-power';
import { web3Client } from '../../common/server/web3-rpc/client';
import { createGovernancePublicClient } from '../../common/web3/governance-public-client';
import { getGovernanceChainId } from '../../governance/client/governance-chain-id';
import { proposalIdsWithdrawn } from '../../governance/server/proposal-ids-withdrawn';
import { mapScheduledItemRow } from '../../schedule/server/queries';
import { getSpaceVisibility } from '../../space/client/web3/dao-space-factory/get-space-visibility';
import { directoryCensusFromCalls } from '../../space/server/network-directory-census';
import { getSpaceDetails } from '../../space/shared/web3/get-space-details';
import { SpaceTransparencyLevel } from '../../space/transparency-policy';
import type {
  MemberHomeAdventureDirectory,
  MemberHomeAdventureKind,
  MemberHomeCall,
  MemberHomeConnection,
  MemberHomeFeed,
  MemberHomeFeedSection,
  MemberHomePlatformCandidate,
  MemberHomePlatformItem,
  MemberHomeProposal,
  MemberHomeProposalChainState,
  MemberHomeMilestone,
  MemberHomeQuest,
  MemberHomeRecommendations,
  MemberHomeSpace,
  MemberHomeTask,
} from '../member-home-feed';
import {
  MEMBER_HOME_ADVENTURE_FEED_LIMIT,
  MEMBER_HOME_SUGGESTED_SPACE_SLUGS,
  memberHomeVotableSpaceIds,
  memberHomePublicSpaceIds,
  selectMemberHomePlatformItems,
  selectOpenUnvotedProposals,
  sortMemberHomeProposals,
  type MemberHomeSpaceVisibility,
} from '../member-home-feed';
import type { HomeLayoutInput } from '../home-layout';
import { readPersonHomeLayout } from './home-layout';
import type { MemberSpaceLogo, MemberSpaceRow } from '../member-intelligence';
import {
  loadChainMemberSpaces,
  loadMemberHomeConnections,
  readProposalVotes,
} from './member-intelligence';
import { MEMBER_CONNECTION_LIMIT } from '../member-intelligence';
import {
  callOccurrencesInWindow,
  collectPages,
  memberHomeQuestsFromRows,
  readEveryRow,
  rowsInKeyOrder,
  readProposalVotesTwice,
  requireVotesRead,
} from './member-home-feed-scan';

/** Upper bounds so one request cannot read a whole network. */
const PROPOSAL_PAGE_SIZE = 200;
const PROPOSAL_MAX_PAGES = 10;
/** Calls are read a page of series at a time, until there are no more. */
const CALL_PAGE_SIZE = 500;
const CALL_MAX_PAGES = 10;
/** Cards show a two-line excerpt; the full text stays on the signal page. */
const SIGNAL_EXCERPT_CHARS = 600;
/** The Home feed carries the first page of each; My adventures reads them all. */
const ADVENTURE_FEED_PAGE = {
  limit: MEMBER_HOME_ADVENTURE_FEED_LIMIT,
  offset: 0,
};
const ADVENTURE_MAX_PAGES = 50;
type ListPage = { limit: number; offset: number };
/** Quests whose milestones and tasks are still work: under way or on hold. */
const WORKING_QUEST_STATUSES = ['active', 'paused'];
const CALL_TYPES = ['call', 'meeting'] as const;
/** "Across the platform" also lists public events, such as a town hall. */
const PLATFORM_CALL_TYPES = ['call', 'meeting', 'event'] as const;
const PLATFORM_SIGNAL_CANDIDATES = 60;
const PLATFORM_CALL_CANDIDATES = 120;
const PLATFORM_ITEM_LIMIT = 24;
/** Spaces with a recent signal, or a call in the window, checked on chain. */
const PLATFORM_SPACE_CANDIDATES = 300;
/** A public signal older than this is no longer "what is going on". */
const PLATFORM_SIGNAL_DAYS = 30;

type LogoRow = {
  logoUrl: string | null;
  ecosystemLogoUrlLight: string | null;
  ecosystemLogoUrlDark: string | null;
};

function logoOf(row: LogoRow): MemberSpaceLogo {
  return {
    logoUrl: row.logoUrl,
    ecosystemLogoUrlLight: row.ecosystemLogoUrlLight,
    ecosystemLogoUrlDark: row.ecosystemLogoUrlDark,
  };
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
  }
  return [];
}

/** `timestamp` columns are written as UTC; read them back as ISO strings. */
function isoOf(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const text = String(value);
  return text ? text : null;
}

const naiveIso = (column: SQL): SQL =>
  sql`to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const list = (values: readonly number[]): SQL =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );

/** Latest activity in each space, and the viewer's own latest action there. */
async function readSpaceActivity(
  spaceIds: number[],
  personId: number,
  { db }: DbConfig,
): Promise<
  Map<
    number,
    { lastActivityAt: string | null; viewerInteractedAt: string | null }
  >
> {
  const out = new Map<
    number,
    { lastActivityAt: string | null; viewerInteractedAt: string | null }
  >();
  if (spaceIds.length === 0) return out;
  const result = await db.execute(sql`
    select s.id,
      ${naiveIso(sql`greatest(
        (select max(d.updated_at) from documents d where d.space_id = s.id),
        (select max(c.updated_at) from coherences c where c.space_id = s.id),
        (select max(q.updated_at) from space_quests q where q.space_id = s.id),
        (select max(i.updated_at) from space_scheduled_items i where i.space_id = s.id)
      )`)} as last_activity_at,
      ${naiveIso(sql`greatest(
        (select max(d.updated_at) from documents d
          where d.space_id = s.id and d.creator_id = ${personId}),
        (select max(c.created_at) from coherences c
          where c.space_id = s.id and c.creator_id = ${personId}),
        (select max(u.updated_at) from coherence_upvotes u
          join coherences c on c.id = u.coherence_id
          where c.space_id = s.id and u.person_id = ${personId}),
        (select max(qu.created_at) from space_quest_updates qu
          join space_quests q on q.id = qu.quest_id
          where q.space_id = s.id and qu.author_person_id = ${personId})
      )`)} as viewer_interacted_at
    from spaces s
    where s.id in (${list(spaceIds)})
  `);
  for (const row of rowsOf(result)) {
    out.set(Number(row.id), {
      lastActivityAt: isoOf(row.last_activity_at),
      viewerInteractedAt: isoOf(row.viewer_interacted_at),
    });
  }
  return out;
}

function coreValue(core: unknown, index: number, name: string): unknown {
  if (!core || typeof core !== 'object') return undefined;
  const record = core as Record<string | number, unknown>;
  return record[index] ?? record[name];
}

/** Close time and state of each proposal. A failed read is left out of the map. */
async function readProposalCores(
  proposalIds: number[],
): Promise<Map<number, MemberHomeProposalChainState>> {
  const out = new Map<number, MemberHomeProposalChainState>();
  const ids = [...new Set(proposalIds)].filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  if (ids.length === 0) return out;
  const chainId = getGovernanceChainId();
  const contract = daoProposalsImplementationConfig.address[chainId];
  if (!contract) return out;
  const results = await createGovernancePublicClient().multicall({
    allowFailure: true,
    contracts: ids.map((id) => ({
      address: contract,
      abi: daoProposalsImplementationConfig.abi,
      functionName: 'getProposalCore' as const,
      args: [BigInt(id)] as const,
    })),
  });
  results.forEach((result, index) => {
    const id = ids[index];
    if (id == null || result.status !== 'success') return;
    const endTime = coreValue(result.result, 2, 'endTime');
    out.set(id, {
      endTime:
        typeof endTime === 'bigint' && endTime > 0n
          ? new Date(Number(endTime) * 1000)
          : null,
      executed: coreValue(result.result, 3, 'executed') === true,
      expired: coreValue(result.result, 4, 'expired') === true,
    });
  });
  return out;
}

/**
 * Open proposals the viewer's wallet can vote on and has not: in member spaces
 * where its voting power is above zero, as the proposals contract requires.
 */
async function readUnvotedProposals(
  spaceRows: MemberSpaceRow[],
  address: string | null,
  now: Date,
  { db }: DbConfig,
): Promise<MemberHomeProposal[]> {
  if (
    spaceRows.length === 0 ||
    !address ||
    !/^0x[0-9a-fA-F]{40}$/.test(address)
  )
    return [];
  const votingPower = await readMemberVotingPowerBySpace({
    memberAddress: address as `0x${string}`,
    web3SpaceIds: spaceRows.flatMap((space) =>
      space.web3SpaceId != null ? [space.web3SpaceId] : [],
    ),
  });
  const spaceIds = memberHomeVotableSpaceIds(spaceRows, votingPower);
  if (spaceIds.length === 0) return [];
  // Closed or voted proposals can stay in `proposal` state, so one page of the
  // newest rows can be all settled. Keep reading older pages.
  const open = await collectPages({
    pageSize: PROPOSAL_PAGE_SIZE,
    maxPages: PROPOSAL_MAX_PAGES,
    readPage: (offset, limit) =>
      db
        .select({
          id: documents.id,
          slug: documents.slug,
          title: documents.title,
          label: documents.label,
          web3ProposalId: documents.web3ProposalId,
          spaceSlug: spaces.slug,
          spaceTitle: spaces.title,
          logoUrl: spaces.logoUrl,
          ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
          ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
        })
        .from(documents)
        .innerJoin(spaces, eq(documents.spaceId, spaces.id))
        .where(
          and(
            inArray(documents.spaceId, spaceIds),
            eq(documents.state, 'proposal'),
            isNotNull(documents.web3ProposalId),
            isNotNull(documents.slug),
          ),
        )
        .orderBy(desc(documents.createdAt), desc(documents.id))
        .limit(limit)
        .offset(offset),
    keep: async (rows) => {
      const chainIds = rows.flatMap((row) =>
        row.web3ProposalId != null ? [row.web3ProposalId] : [],
      );
      // A vote that cannot be read is not "not voted": it is asked again, and
      // fails this list when it stays unread on a proposal that would be
      // shown. A close time that cannot be read only leaves the proposal
      // without one.
      const [votes, cores, withdrawn] = await Promise.all([
        readProposalVotesTwice(chainIds, (ids) =>
          readProposalVotes(address, ids),
        ),
        readProposalCores(chainIds),
        proposalIdsWithdrawn(chainIds),
      ]);
      const candidates = rows.flatMap((row) =>
        row.web3ProposalId != null && row.slug
          ? [
              {
                id: row.id,
                slug: row.slug,
                title: row.title?.trim() || '',
                label: row.label,
                web3ProposalId: row.web3ProposalId,
                spaceSlug: row.spaceSlug,
                spaceTitle: row.spaceTitle,
                spaceLogo: logoOf(row),
              },
            ]
          : [],
      );
      return requireVotesRead(
        selectOpenUnvotedProposals(
          candidates,
          { voted: votes.voted, withdrawn, cores },
          now,
        ),
        votes.unread,
      );
    },
  });
  return sortMemberHomeProposals(open);
}

/** Every call and meeting occurrence in member spaces inside the window. */
export async function readMemberHomeCalls(
  spaceRows: MemberSpaceRow[],
  window: { from: Date; to: Date },
  { db }: DbConfig,
): Promise<MemberHomeCall[]> {
  const spaceIds = spaceRows.map((space) => space.id);
  if (spaceIds.length === 0) return [];
  const { from, to } = window;
  const spaceById = new Map(spaceRows.map((space) => [space.id, space]));
  const matching = and(
    inArray(spaceScheduledItems.spaceId, spaceIds),
    inArray(spaceScheduledItems.type, [...CALL_TYPES]),
    or(
      and(
        isNull(spaceScheduledItems.recurrenceRule),
        gte(spaceScheduledItems.endsAt, from),
        lte(spaceScheduledItems.startsAt, to),
      ),
      and(
        isNotNull(spaceScheduledItems.recurrenceRule),
        lte(spaceScheduledItems.startsAt, to),
        or(
          isNull(spaceScheduledItems.recurrenceUntil),
          // The last occurrence can start before the cutoff and run past the window start.
          sql`${spaceScheduledItems.recurrenceUntil} + (${
            spaceScheduledItems.endsAt
          } - ${
            spaceScheduledItems.startsAt
          }) >= ${from.toISOString()}::timestamptz`,
        ),
      ),
    ),
  );
  // Oldest series first, so one page can be all series that began long ago
  // and still repeat, with the calls of this week on a later page. Every page
  // is read; a list that is still not whole at the page cap fails, so Calls
  // says it could not be loaded instead of leaving calls out unsaid.
  const calls = await collectPages({
    pageSize: CALL_PAGE_SIZE,
    maxPages: CALL_MAX_PAGES,
    readPage: (offset, limit) =>
      db
        .select()
        .from(spaceScheduledItems)
        .where(matching)
        .orderBy(asc(spaceScheduledItems.startsAt), asc(spaceScheduledItems.id))
        .limit(limit)
        .offset(offset),
    keep: (rows) =>
      callsOfRows(rows.map(mapScheduledItemRow), spaceById, window),
    onTruncated: () => {
      throw new Error(
        `more than ${
          CALL_PAGE_SIZE * CALL_MAX_PAGES
        } scheduled series: calls not read whole`,
      );
    },
  });
  // A series edited while the pages were read can be on two of them.
  const seen = new Set<string>();
  return calls
    .filter((call) => {
      if (seen.has(call.id)) return false;
      seen.add(call.id);
      return true;
    })
    .sort(
      (left, right) =>
        Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
        left.id.localeCompare(right.id),
    );
}

/** The occurrences, inside the window, of one page of scheduled series. */
function callsOfRows(
  items: ReturnType<typeof mapScheduledItemRow>[],
  spaceById: ReadonlyMap<number, MemberSpaceRow>,
  window: { from: Date; to: Date },
): MemberHomeCall[] {
  const calls: MemberHomeCall[] = [];
  for (const item of items) {
    const space = spaceById.get(item.spaceId);
    if (!space) continue;
    for (const occurrence of callOccurrencesInWindow(item, window)) {
      calls.push({
        id: occurrence.id,
        itemId: item.id,
        title: item.title,
        description: item.description,
        type: item.type,
        startsAt: occurrence.start.toISOString(),
        endsAt: occurrence.end.toISOString(),
        allDay: item.allDay,
        timezone: item.timezone ?? null,
        location: item.location,
        meetingUrl: item.meetingUrl,
        matrixAutoLink: item.matrixAutoLink,
        spaceSlug: space.slug,
        spaceTitle: space.title,
        spaceLogo: logoOf({
          logoUrl: space.logoUrl,
          ecosystemLogoUrlLight: space.ecosystemLogoUrlLight ?? null,
          ecosystemLogoUrlDark: space.ecosystemLogoUrlDark ?? null,
        }),
      });
    }
  }
  return calls;
}

/**
 * Quests in member spaces the viewer is part of, one row per quest. They lead
 * it when `lead_person_id` is theirs or, with no lead person set, their member
 * row is labelled lead; any other member row makes them a member.
 */
async function readQuests(
  spaceIds: number[],
  personId: number,
  { db }: DbConfig,
  page: ListPage = ADVENTURE_FEED_PAGE,
): Promise<MemberHomeQuest[]> {
  if (spaceIds.length === 0) return [];
  const rows = await db
    .select({
      id: spaceQuests.id,
      slug: spaceQuests.slug,
      name: spaceQuests.name,
      status: spaceQuests.status,
      targetDate: spaceQuests.targetDate,
      leadPersonId: spaceQuests.leadPersonId,
      createdAt: spaceQuests.createdAt,
      updatedAt: spaceQuests.updatedAt,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
    })
    .from(spaceQuests)
    .innerJoin(spaces, eq(spaceQuests.spaceId, spaces.id))
    .where(
      and(
        inArray(spaceQuests.spaceId, spaceIds),
        inArray(spaceQuests.status, [
          'active',
          'paused',
          'proposed',
          'completed',
        ]),
        or(
          eq(spaceQuests.leadPersonId, personId),
          sql`exists (select 1 from ${spaceQuestMembers}
            where ${spaceQuestMembers.questId} = ${spaceQuests.id}
              and ${spaceQuestMembers.personId} = ${personId})`,
        ),
      ),
    )
    .orderBy(desc(spaceQuests.updatedAt), desc(spaceQuests.id))
    .limit(page.limit)
    .offset(page.offset);
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [milestoneRows, memberRows] = await Promise.all([
    db
      .select({
        questId: spaceQuestMilestones.questId,
        status: spaceQuestMilestones.status,
        dueDate: spaceQuestMilestones.dueDate,
      })
      .from(spaceQuestMilestones)
      .where(inArray(spaceQuestMilestones.questId, ids))
      .orderBy(asc(spaceQuestMilestones.order), asc(spaceQuestMilestones.id)),
    db
      .select({
        questId: spaceQuestMembers.questId,
        roleLabel: spaceQuestMembers.roleLabel,
      })
      .from(spaceQuestMembers)
      .where(
        and(
          inArray(spaceQuestMembers.questId, ids),
          eq(spaceQuestMembers.personId, personId),
        ),
      ),
  ]);
  const milestonesBy = new Map<number, MemberHomeQuest['milestones']>();
  for (const row of milestoneRows) {
    const bucket = milestonesBy.get(row.questId) ?? [];
    bucket.push({ status: row.status, dueDate: row.dueDate ?? null });
    milestonesBy.set(row.questId, bucket);
  }
  return memberHomeQuestsFromRows(rows, memberRows, personId).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    role: row.role,
    targetDate: row.targetDate ?? null,
    milestones: milestonesBy.get(row.id) ?? [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
    spaceLogo: logoOf(row),
  }));
}

/**
 * Open milestones the viewer is responsible for (`owner_person_id`), in
 * active or paused quests of member spaces, soonest due first.
 */
async function readMilestones(
  spaceIds: number[],
  personId: number,
  { db }: DbConfig,
  page: ListPage = ADVENTURE_FEED_PAGE,
): Promise<MemberHomeMilestone[]> {
  if (spaceIds.length === 0) return [];
  const rows = await db
    .select({
      id: spaceQuestMilestones.id,
      name: spaceQuestMilestones.name,
      status: spaceQuestMilestones.status,
      dueDate: spaceQuestMilestones.dueDate,
      taskTotal: sql<number>`(select cast(count(*) as integer) from ${spaceQuestTasks}
        where ${spaceQuestTasks.milestoneId} = ${spaceQuestMilestones.id})`,
      taskDone: sql<number>`(select cast(count(*) as integer) from ${spaceQuestTasks}
        where ${spaceQuestTasks.milestoneId} = ${spaceQuestMilestones.id}
          and ${spaceQuestTasks.status} = 'done')`,
      questSlug: spaceQuests.slug,
      questName: spaceQuests.name,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
    })
    .from(spaceQuestMilestones)
    .innerJoin(spaceQuests, eq(spaceQuestMilestones.questId, spaceQuests.id))
    .innerJoin(spaces, eq(spaceQuests.spaceId, spaces.id))
    .where(
      and(
        inArray(spaceQuests.spaceId, spaceIds),
        inArray(spaceQuests.status, WORKING_QUEST_STATUSES),
        eq(spaceQuestMilestones.ownerPersonId, personId),
        ne(spaceQuestMilestones.status, 'done'),
      ),
    )
    .orderBy(
      sql`${spaceQuestMilestones.dueDate} asc nulls last`,
      asc(spaceQuests.name),
      asc(spaceQuestMilestones.order),
      asc(spaceQuestMilestones.id),
    )
    .limit(page.limit)
    .offset(page.offset);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status,
    dueDate: row.dueDate ?? null,
    questSlug: row.questSlug,
    questName: row.questName,
    tasks: {
      total: Number(row.taskTotal) || 0,
      done: Number(row.taskDone) || 0,
    },
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
    spaceLogo: logoOf(row),
  }));
}

/**
 * Open tasks assigned to the viewer (`space_quest_task_assignees`), in active
 * or paused quests of member spaces: soonest milestone due first, then the
 * most recently changed.
 */
async function readTasks(
  spaceIds: number[],
  personId: number,
  { db }: DbConfig,
  page: ListPage = ADVENTURE_FEED_PAGE,
): Promise<MemberHomeTask[]> {
  if (spaceIds.length === 0) return [];
  const rows = await db
    .select({
      id: spaceQuestTasks.id,
      slug: spaceQuestTasks.slug,
      title: spaceQuestTasks.title,
      status: spaceQuestTasks.status,
      updatedAt: spaceQuestTasks.updatedAt,
      milestoneId: spaceQuestMilestones.id,
      milestoneName: spaceQuestMilestones.name,
      milestoneDueDate: spaceQuestMilestones.dueDate,
      questSlug: spaceQuests.slug,
      questName: spaceQuests.name,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
    })
    .from(spaceQuestTaskAssignees)
    .innerJoin(
      spaceQuestTasks,
      eq(spaceQuestTaskAssignees.taskId, spaceQuestTasks.id),
    )
    .innerJoin(
      spaceQuestMilestones,
      eq(spaceQuestTasks.milestoneId, spaceQuestMilestones.id),
    )
    .innerJoin(spaceQuests, eq(spaceQuestTasks.questId, spaceQuests.id))
    .innerJoin(spaces, eq(spaceQuests.spaceId, spaces.id))
    .where(
      and(
        eq(spaceQuestTaskAssignees.personId, personId),
        inArray(spaceQuests.spaceId, spaceIds),
        inArray(spaceQuests.status, WORKING_QUEST_STATUSES),
        ne(spaceQuestTasks.status, 'done'),
      ),
    )
    .orderBy(
      sql`${spaceQuestMilestones.dueDate} asc nulls last`,
      desc(spaceQuestTasks.updatedAt),
      desc(spaceQuestTasks.id),
    )
    .limit(page.limit)
    .offset(page.offset);
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    milestoneId: row.milestoneId,
    milestoneName: row.milestoneName,
    milestoneDueDate: row.milestoneDueDate ?? null,
    questSlug: row.questSlug,
    questName: row.questName,
    updatedAt: row.updatedAt.toISOString(),
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
    spaceLogo: logoOf(row),
  }));
}

/** On-chain discoverability and access of each space. A failed read is left out. */
async function readSpaceVisibility(
  web3SpaceIds: number[],
): Promise<Map<number, MemberHomeSpaceVisibility>> {
  const out = new Map<number, MemberHomeSpaceVisibility>();
  const ids = [...new Set(web3SpaceIds)].filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  if (ids.length === 0) return out;
  const reads = await web3Client.multicall({
    allowFailure: true,
    contracts: ids.map((id) => getSpaceVisibility({ spaceId: BigInt(id) })),
  });
  reads.forEach((read, index) => {
    const id = ids[index];
    if (id == null || read.status !== 'success') return;
    // Only a level the chain actually answered counts: a missing value must
    // never read as 0, which is the public level.
    const level = (value: unknown): number | null =>
      typeof value === 'bigint' || typeof value === 'number'
        ? Number(value)
        : null;
    const discoverability = level(coreValue(read.result, 0, 'discoverability'));
    const access = level(coreValue(read.result, 1, 'access'));
    if (
      discoverability == null ||
      access == null ||
      !Number.isInteger(discoverability) ||
      !Number.isInteger(access)
    ) {
      return;
    }
    out.set(id, { discoverability, access });
  });
  return out;
}

/**
 * "Across the platform": upcoming calls and recent signals from spaces that
 * are public, outside the viewer's own spaces. A space counts as public only
 * when the chain says both its discoverability and its access are public; an
 * archived, sandbox or demo space, one without an on-chain id, and one whose
 * levels could not be read are left out. Proposals, discussions and anything
 * from a member-only or network-only space never reach this list.
 *
 * The public spaces are chosen first, and the items are read from those
 * only. Reading the newest items of every space and filtering afterwards
 * could show nothing: spaces that are not public, holding the newest items,
 * used up the candidates before the public ones were looked at.
 */
export async function readMemberHomeAcrossPlatform(
  memberSpaceIds: number[],
  window: { from: Date; to: Date },
  now: Date,
  { db }: DbConfig,
): Promise<MemberHomePlatformItem[]> {
  const listable = and(
    eq(spaces.isArchived, false),
    isNotNull(spaces.web3SpaceId),
    sql`not (${spaces.flags} @> '["sandbox"]'::jsonb
      or ${spaces.flags} @> '["demo"]'::jsonb
      or ${spaces.flags} @> '["archived"]'::jsonb)`,
    memberSpaceIds.length > 0
      ? notInArray(spaces.id, memberSpaceIds)
      : undefined,
  );
  const spaceColumns = {
    spaceId: spaces.id,
    spaceSlug: spaces.slug,
    spaceTitle: spaces.title,
    web3SpaceId: spaces.web3SpaceId,
    isArchived: spaces.isArchived,
    flags: spaces.flags,
    logoUrl: spaces.logoUrl,
    ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
    ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
  };
  const signalsSince = new Date(
    now.getTime() - PLATFORM_SIGNAL_DAYS * 86_400_000,
  );
  const { from, to } = window;
  const recentSignal = and(
    or(eq(coherences.archived, false), isNull(coherences.archived)),
    isNotNull(coherences.slug),
    gte(coherences.createdAt, signalsSince),
  );
  const callInWindow = and(
    inArray(spaceScheduledItems.type, [...PLATFORM_CALL_TYPES]),
    or(
      and(
        isNull(spaceScheduledItems.recurrenceRule),
        gte(spaceScheduledItems.endsAt, from),
        lte(spaceScheduledItems.startsAt, to),
      ),
      and(
        isNotNull(spaceScheduledItems.recurrenceRule),
        lte(spaceScheduledItems.startsAt, to),
        or(
          isNull(spaceScheduledItems.recurrenceUntil),
          sql`${spaceScheduledItems.recurrenceUntil} + (${
            spaceScheduledItems.endsAt
          } - ${
            spaceScheduledItems.startsAt
          }) >= ${from.toISOString()}::timestamptz`,
        ),
      ),
    ),
  );

  // 1. The spaces that have something to show, and which of them are public.
  const activeSpaceColumns = {
    id: spaces.id,
    web3SpaceId: spaces.web3SpaceId,
    isArchived: spaces.isArchived,
    flags: spaces.flags,
  };
  const [signalSpaces, callSpaces] = await Promise.all([
    db
      .select({
        ...activeSpaceColumns,
        latest: sql<Date>`max(${coherences.createdAt})`,
      })
      .from(coherences)
      .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
      .where(and(listable, recentSignal))
      .groupBy(spaces.id)
      .orderBy(sql`max(${coherences.createdAt}) desc`, asc(spaces.id))
      .limit(PLATFORM_SPACE_CANDIDATES),
    db
      .select({
        ...activeSpaceColumns,
        soonest: sql<Date>`min(${spaceScheduledItems.startsAt})`,
      })
      .from(spaceScheduledItems)
      .innerJoin(spaces, eq(spaceScheduledItems.spaceId, spaces.id))
      .where(and(listable, callInWindow))
      .groupBy(spaces.id)
      .orderBy(sql`min(${spaceScheduledItems.startsAt}) asc`, asc(spaces.id))
      .limit(PLATFORM_SPACE_CANDIDATES),
  ]);
  const activeSpaces = [...signalSpaces, ...callSpaces].map((row) => ({
    id: row.id,
    web3SpaceId: row.web3SpaceId,
    isArchived: row.isArchived,
    flags: Array.isArray(row.flags) ? (row.flags as string[]) : [],
  }));
  if (activeSpaces.length === 0) return [];
  const visibility = await readSpaceVisibility(
    activeSpaces.flatMap((space) =>
      space.web3SpaceId != null ? [space.web3SpaceId] : [],
    ),
  );
  const publicSpaceIds = memberHomePublicSpaceIds(activeSpaces, {
    visibility,
    memberSpaceIds,
  });
  if (publicSpaceIds.length === 0) return [];
  const inPublicSpace = and(listable, inArray(spaces.id, publicSpaceIds));

  // 2. Their newest signals and their next calls.
  const [signalRows, callRows] = await Promise.all([
    db
      .select({
        id: coherences.id,
        slug: coherences.slug,
        title: coherences.title,
        description: sql<string>`left(${coherences.description}, ${SIGNAL_EXCERPT_CHARS})`,
        type: coherences.type,
        messages: coherences.messages,
        createdAt: coherences.createdAt,
        ...spaceColumns,
      })
      .from(coherences)
      .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
      .where(and(inPublicSpace, recentSignal))
      .orderBy(desc(coherences.createdAt), desc(coherences.id))
      .limit(PLATFORM_SIGNAL_CANDIDATES),
    db
      .select({ item: spaceScheduledItems, ...spaceColumns })
      .from(spaceScheduledItems)
      .innerJoin(spaces, eq(spaceScheduledItems.spaceId, spaces.id))
      .where(and(inPublicSpace, callInWindow))
      .orderBy(asc(spaceScheduledItems.startsAt))
      .limit(PLATFORM_CALL_CANDIDATES),
  ]);

  type SpaceRow = {
    spaceId: number;
    spaceSlug: string;
    spaceTitle: string;
    web3SpaceId: number | null;
    isArchived: boolean | null;
    flags: unknown;
  } & LogoRow;
  const spaceOf = (row: SpaceRow): MemberHomePlatformCandidate['space'] => ({
    id: row.spaceId,
    web3SpaceId: row.web3SpaceId,
    isArchived: row.isArchived,
    flags: Array.isArray(row.flags) ? (row.flags as string[]) : [],
  });
  const candidates: MemberHomePlatformCandidate[] = [];
  for (const row of signalRows) {
    if (!row.slug) continue;
    candidates.push({
      space: spaceOf(row),
      item: {
        kind: 'signal',
        id: `signal:${row.id}`,
        slug: row.slug,
        title: row.title,
        description: row.description ?? '',
        type: row.type,
        messages: row.messages ?? 0,
        createdAt: row.createdAt.toISOString(),
        spaceSlug: row.spaceSlug,
        spaceTitle: row.spaceTitle,
        spaceLogo: logoOf(row),
      },
    });
  }
  for (const row of callRows) {
    const item = mapScheduledItemRow(row.item);
    for (const occurrence of callOccurrencesInWindow(item, window)) {
      candidates.push({
        space: spaceOf(row),
        item: {
          kind: 'call',
          id: `call:${occurrence.id}`,
          title: item.title,
          description: item.description,
          type: item.type,
          startsAt: occurrence.start.toISOString(),
          endsAt: occurrence.end.toISOString(),
          allDay: item.allDay,
          spaceSlug: row.spaceSlug,
          spaceTitle: row.spaceTitle,
          spaceLogo: logoOf(row),
        },
      });
    }
  }
  // The same check once more on every item: nothing reaches the list on the
  // strength of the query alone.
  return selectMemberHomePlatformItems(candidates, {
    visibility,
    memberSpaceIds,
    now,
    limit: PLATFORM_ITEM_LIMIT,
  });
}

async function readSection<T, Section extends MemberHomeFeedSection>(
  section: Section,
  failed: Section[],
  read: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.error(`[member-home-feed] ${section} failed`, error);
    failed.push(section);
    return fallback;
  }
}

/**
 * Everything the signed-in Home lists, scoped to the spaces the viewer belongs
 * to on chain. Null when the person does not exist. A failed chain read of the
 * member spaces throws: without it Home cannot tell a member from a new user.
 */
export async function getMemberHomeFeed(
  {
    personId,
    callsFrom,
    callsTo,
    now = new Date(),
    person: resolvedPerson,
  }: {
    personId: number;
    callsFrom: Date;
    callsTo: Date;
    now?: Date;
    /**
     * The person with this id, when the caller has just read them from this same `db`
     * (`resolveMemberCaller`). Their row is then not read again.
     */
    person?: Person | null;
  },
  { db }: DbConfig,
): Promise<MemberHomeFeed | null> {
  const person =
    resolvedPersonRow(resolvedPerson, personId) ??
    (
      await db
        .select({
          id: people.id,
          slug: people.slug,
          name: people.name,
          nickname: people.nickname,
          address: people.address,
        })
        .from(people)
        .where(eq(people.id, personId))
        .limit(1)
    )[0];
  if (!person?.slug) return null;

  const spaceRows = await loadChainMemberSpaces(person.address, { db });
  const spaceIds = spaceRows.map((space) => space.id);
  const failed: MemberHomeFeedSection[] = [];
  const [
    activity,
    proposals,
    calls,
    quests,
    milestones,
    tasks,
    connections,
    acrossPlatform,
    homeLayout,
  ] = await Promise.all([
    readSection(
      'spaces',
      failed,
      () => readSpaceActivity(spaceIds, person.id, { db }),
      new Map<
        number,
        { lastActivityAt: string | null; viewerInteractedAt: string | null }
      >(),
    ),
    readSection(
      'proposals',
      failed,
      () => readUnvotedProposals(spaceRows, person.address, now, { db }),
      [] as MemberHomeProposal[],
    ),
    readSection(
      'calls',
      failed,
      () =>
        readMemberHomeCalls(
          spaceRows,
          { from: callsFrom, to: callsTo },
          { db },
        ),
      [] as MemberHomeCall[],
    ),
    readSection(
      'quests',
      failed,
      () => readQuests(spaceIds, person.id, { db }),
      [] as MemberHomeQuest[],
    ),
    readSection(
      'milestones',
      failed,
      () => readMilestones(spaceIds, person.id, { db }),
      [] as MemberHomeMilestone[],
    ),
    readSection(
      'tasks',
      failed,
      () => readTasks(spaceIds, person.id, { db }),
      [] as MemberHomeTask[],
    ),
    readSection(
      'connections',
      failed,
      () =>
        loadMemberHomeConnections(
          {
            personId: person.id,
            spaceIds,
            limit: MEMBER_CONNECTION_LIMIT,
          },
          { db },
        ),
      [] as MemberHomeConnection[],
    ),
    readSection(
      'platform',
      failed,
      () =>
        readMemberHomeAcrossPlatform(
          spaceIds,
          { from: callsFrom, to: callsTo },
          now,
          {
            db,
          },
        ),
      [] as MemberHomePlatformItem[],
    ),
    // A layout that cannot be read is not a failed section: Home shows the
    // default layout and every list still renders.
    readPersonHomeLayout(person.id, { db }).catch((error) => {
      console.error('[member-home-feed] home layout failed', error);
      return null as HomeLayoutInput | null;
    }),
  ]);

  const memberSpaces: MemberHomeSpace[] = spaceRows.map((space) => ({
    id: space.id,
    slug: space.slug,
    title: space.title,
    logo: logoOf({
      logoUrl: space.logoUrl,
      ecosystemLogoUrlLight: space.ecosystemLogoUrlLight ?? null,
      ecosystemLogoUrlDark: space.ecosystemLogoUrlDark ?? null,
    }),
    web3SpaceId: space.web3SpaceId ?? null,
    lastActivityAt: activity.get(space.id)?.lastActivityAt ?? null,
    viewerInteractedAt: activity.get(space.id)?.viewerInteractedAt ?? null,
  }));

  return {
    person: {
      id: person.id,
      slug: person.slug,
      name: person.name,
      nickname: person.nickname,
    },
    spaces: memberSpaces,
    proposals,
    calls,
    quests,
    milestones,
    tasks,
    connections,
    chatSpaceSlug: spaceRows[0]?.slug ?? null,
    acrossPlatform,
    homeLayout,
    failed,
  };
}

/**
 * My adventures in full: every quest the viewer is part of, every open
 * milestone they are responsible for and every open task assigned to them.
 * The same reads as the Home feed, with the same rules for what is the
 * viewer's, a page at a time until there are no more. Null when the person
 * does not exist. A list that cannot be read whole is named in `failed`.
 */
export async function getMemberHomeAdventureDirectory(
  { personId }: { personId: number },
  { db }: DbConfig,
): Promise<MemberHomeAdventureDirectory | null> {
  const [person] = await db
    .select({ id: people.id, slug: people.slug, address: people.address })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (!person?.slug) return null;

  const spaceRows = await loadChainMemberSpaces(person.address, { db });
  const spaceIds = spaceRows.map((space) => space.id);
  const failed: MemberHomeAdventureKind[] = [];
  const whole = <Row extends { id: number }>(
    kind: MemberHomeAdventureKind,
    readPage: (page: ListPage) => Promise<Row[]>,
  ) =>
    readSection(
      kind,
      failed,
      () =>
        readEveryRow({
          pageSize: MEMBER_HOME_ADVENTURE_FEED_LIMIT,
          maxPages: ADVENTURE_MAX_PAGES,
          readPage,
        }),
      [] as Row[],
    );
  const [quests, milestones, tasks] = await Promise.all([
    whole('quests', (page) => readQuests(spaceIds, person.id, { db }, page)),
    whole('milestones', (page) =>
      readMilestones(spaceIds, person.id, { db }, page),
    ),
    whole('tasks', (page) => readTasks(spaceIds, person.id, { db }, page)),
  ]);
  return { quests, milestones, tasks, failed };
}

/**
 * The spaces Home suggests (`MEMBER_HOME_SUGGESTED_SPACE_SLUGS`), in that
 * order, without the ones in `excludeSpaceIds`: the spaces the member is in.
 * Never any other space. A suggested space is left out while it cannot be
 * listed: archived, sandbox or demo, not discoverable to a signed-in member,
 * or with no members on chain.
 */
export async function getMemberHomeRecommendations(
  {
    excludeSpaceIds = [],
  }: {
    excludeSpaceIds?: number[];
  },
  { db }: DbConfig,
): Promise<MemberHomeRecommendations> {
  const columns = {
    id: spaces.id,
    slug: spaces.slug,
    title: spaces.title,
    description: spaces.description,
    leadImage: spaces.leadImage,
    web3SpaceId: spaces.web3SpaceId,
    logoUrl: spaces.logoUrl,
    ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
    ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
  };
  const listable = and(
    eq(spaces.isArchived, false),
    isNotNull(spaces.web3SpaceId),
    sql`not (${spaces.flags} @> '["sandbox"]'::jsonb
      or ${spaces.flags} @> '["demo"]'::jsonb
      or ${spaces.flags} @> '["archived"]'::jsonb)`,
    excludeSpaceIds.length > 0
      ? notInArray(spaces.id, excludeSpaceIds)
      : undefined,
  );
  const discoverableOnChain = async <
    Space extends { web3SpaceId: number | null },
  >(
    candidates: Space[],
  ) => {
    if (candidates.length === 0) return [];
    const reads = await web3Client.multicall({
      allowFailure: true,
      contracts: candidates.flatMap((space) => [
        getSpaceDetails({ spaceId: BigInt(space.web3SpaceId ?? 0) }),
        getSpaceVisibility({ spaceId: BigInt(space.web3SpaceId ?? 0) }),
      ]),
    });
    return candidates.flatMap((space, index) => {
      const census = directoryCensusFromCalls(
        space.web3SpaceId ?? 0,
        reads[index * 2],
        undefined,
      );
      const visibility = reads[index * 2 + 1];
      if (visibility?.status !== 'success') return [];
      const value = visibility.result as unknown;
      const discoverability = Number(coreValue(value, 0, 'discoverability'));
      if (!census.memberCount) return [];
      if (discoverability > SpaceTransparencyLevel.NETWORK) return [];
      return [{ space, memberCount: census.memberCount }];
    });
  };

  const listed = await discoverableOnChain(
    await db
      .select(columns)
      .from(spaces)
      .where(
        and(
          listable,
          inArray(spaces.slug, [...MEMBER_HOME_SUGGESTED_SPACE_SLUGS]),
        ),
      ),
  );
  const picked = rowsInKeyOrder(
    MEMBER_HOME_SUGGESTED_SPACE_SLUGS,
    listed,
    (entry) => entry.space.slug,
  );

  return {
    spaces: picked.map(({ space, memberCount }) => ({
      id: space.id,
      slug: space.slug,
      title: space.title,
      description: space.description,
      logo: logoOf(space),
      leadImage: space.leadImage,
      memberCount,
    })),
  };
}
