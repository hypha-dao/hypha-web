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
  spaceQuests,
  spaceScheduledItems,
  spaces,
} from '@hypha-platform/storage-postgres';
import { daoProposalsImplementationConfig } from '@hypha-platform/core/generated';

import type { DbConfig } from '../../server';
import { findCoherenceUpvoteSummaries } from '../../coherence/server/coherence-upvotes';
import { selectTokenSymbolsByAddress } from '../../coherence/server/list-signals-queries';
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
  MemberHomeCall,
  MemberHomeFeed,
  MemberHomeFeedSection,
  MemberHomeProposal,
  MemberHomeProposalChainState,
  MemberHomeQuest,
  MemberHomeRecommendations,
  MemberHomeSignal,
  MemberHomeSpace,
} from '../member-home-feed';
import {
  memberHomeSignalsSince,
  selectOpenUnvotedProposals,
  sortMemberHomeProposals,
} from '../member-home-feed';
import type { MemberSpaceLogo, MemberSpaceRow } from '../member-intelligence';
import {
  loadChainMemberSpaces,
  proposalIdsAlreadyVoted,
} from './member-intelligence';
import { callOccurrencesInWindow, collectPages } from './member-home-feed-scan';

/** Upper bounds so one request cannot read a whole network. */
const PROPOSAL_PAGE_SIZE = 200;
const PROPOSAL_MAX_PAGES = 10;
const CALL_SCAN_LIMIT = 500;
const SIGNAL_LIST_LIMIT = 100;
/** Cards show a two-line excerpt; the full text stays on the signal page. */
const SIGNAL_EXCERPT_CHARS = 600;
const QUEST_LIST_LIMIT = 200;
const RECOMMENDATION_CANDIDATES = 12;
const RECOMMENDATION_MAX_PAGES = 5;
const CALL_TYPES = ['call', 'meeting'] as const;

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

/** Open proposals in member spaces that the viewer's wallet has not voted on. */
async function readUnvotedProposals(
  spaceIds: number[],
  address: string | null,
  now: Date,
  { db }: DbConfig,
): Promise<MemberHomeProposal[]> {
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
      const [voted, cores, withdrawn] = await Promise.all([
        proposalIdsAlreadyVoted(address, chainIds),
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
      return selectOpenUnvotedProposals(
        candidates,
        { voted, withdrawn, cores },
        now,
      );
    },
  });
  return sortMemberHomeProposals(open);
}

/** Every call and meeting occurrence in member spaces inside the window. */
async function readCalls(
  spaceRows: MemberSpaceRow[],
  window: { from: Date; to: Date },
  { db }: DbConfig,
): Promise<MemberHomeCall[]> {
  const spaceIds = spaceRows.map((space) => space.id);
  if (spaceIds.length === 0) return [];
  const { from, to } = window;
  const rows = await db
    .select()
    .from(spaceScheduledItems)
    .where(
      and(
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
      ),
    )
    .orderBy(asc(spaceScheduledItems.startsAt))
    .limit(CALL_SCAN_LIMIT);
  const spaceById = new Map(spaceRows.map((space) => [space.id, space]));
  const calls: MemberHomeCall[] = [];
  for (const row of rows) {
    const item = mapScheduledItemRow(row);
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
  return calls.sort(
    (left, right) =>
      Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
      left.id.localeCompare(right.id),
  );
}

/**
 * Signals created in member spaces since `since`, newest first, with vote
 * totals and the viewer's own vote. The count covers the same window.
 */
async function readSignals(
  spaceIds: number[],
  personId: number,
  since: Date,
  { db }: DbConfig,
): Promise<MemberHomeFeed['signals']> {
  if (spaceIds.length === 0) return { total: 0, items: [] };
  const where = and(
    inArray(coherences.spaceId, spaceIds),
    or(eq(coherences.archived, false), isNull(coherences.archived)),
    isNotNull(coherences.slug),
    gte(coherences.createdAt, since),
  );
  const [rows, [counted]] = await Promise.all([
    db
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
        spaceSlug: spaces.slug,
        spaceTitle: spaces.title,
        web3SpaceId: spaces.web3SpaceId,
        logoUrl: spaces.logoUrl,
        ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
        ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
      })
      .from(coherences)
      .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
      .where(where)
      .orderBy(desc(coherences.createdAt), desc(coherences.id))
      .limit(SIGNAL_LIST_LIMIT),
    db
      .select({ value: sql<number>`cast(count(*) as integer)` })
      .from(coherences)
      .where(where),
  ]);
  const upvotes = await findCoherenceUpvoteSummaries(
    { coherenceIds: rows.map((row) => row.id), viewerPersonId: personId },
    { db },
  );
  const items = rows.flatMap((row): MemberHomeSignal[] => {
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
        web3SpaceId: row.web3SpaceId,
        upvotes: summary,
        spaceSlug: row.spaceSlug,
        spaceTitle: row.spaceTitle,
        spaceLogo: logoOf(row),
      },
    ];
  });
  return { total: Number(counted?.value) || items.length, items };
}

/** Quests in member spaces where the viewer is the lead or a member. */
async function readQuests(
  spaceIds: number[],
  personId: number,
  { db }: DbConfig,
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
    .orderBy(desc(spaceQuests.updatedAt))
    .limit(QUEST_LIST_LIMIT);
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
  const leadByRole = new Set(
    memberRows
      .filter((row) => row.roleLabel?.trim().toLowerCase() === 'lead')
      .map((row) => row.questId),
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    role:
      row.leadPersonId === personId ||
      (row.leadPersonId == null && leadByRole.has(row.id))
        ? 'lead'
        : 'member',
    targetDate: row.targetDate ?? null,
    milestones: milestonesBy.get(row.id) ?? [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
    spaceLogo: logoOf(row),
  }));
}

async function readSection<T>(
  section: MemberHomeFeedSection,
  failed: MemberHomeFeedSection[],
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
  }: {
    personId: number;
    callsFrom: Date;
    callsTo: Date;
    now?: Date;
  },
  { db }: DbConfig,
): Promise<MemberHomeFeed | null> {
  const [person] = await db
    .select({
      id: people.id,
      slug: people.slug,
      name: people.name,
      nickname: people.nickname,
      address: people.address,
    })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (!person?.slug) return null;

  const spaceRows = await loadChainMemberSpaces(person.address, { db });
  const spaceIds = spaceRows.map((space) => space.id);
  const failed: MemberHomeFeedSection[] = [];
  const [activity, proposals, calls, signals, quests] = await Promise.all([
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
      () => readUnvotedProposals(spaceIds, person.address, now, { db }),
      [] as MemberHomeProposal[],
    ),
    readSection(
      'calls',
      failed,
      () => readCalls(spaceRows, { from: callsFrom, to: callsTo }, { db }),
      [] as MemberHomeCall[],
    ),
    readSection(
      'signals',
      failed,
      () =>
        readSignals(spaceIds, person.id, memberHomeSignalsSince(now), { db }),
      { total: 0, items: [] } as MemberHomeFeed['signals'],
    ),
    readSection(
      'quests',
      failed,
      () => readQuests(spaceIds, person.id, { db }),
      [] as MemberHomeQuest[],
    ),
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
    signals,
    quests,
    failed,
  };
}

function rewardSymbol(token: string, symbols: Map<string, string>): string {
  const trimmed = token.trim();
  return symbols.get(trimmed.toLowerCase()) ?? trimmed;
}

/**
 * Spaces and open quests a person outside them could join: discoverable to a
 * signed-in member, not archived, sandbox or demo, with members on chain.
 * Ranked by open quests, then by latest activity.
 */
export async function getMemberHomeRecommendations(
  {
    excludeSpaceIds = [],
    spaceLimit = 3,
    questLimit = 3,
  }: {
    excludeSpaceIds?: number[];
    spaceLimit?: number;
    questLimit?: number;
  },
  { db }: DbConfig,
): Promise<MemberHomeRecommendations> {
  const openQuests = sql<number>`(select cast(count(*) as integer) from ${spaceQuests}
    where ${spaceQuests.spaceId} = ${spaces.id} and ${spaceQuests.status} = 'active')`;
  const target = {
    spaces: Math.max(0, spaceLimit),
    quests: Math.max(0, questLimit),
  };
  // Visibility is read on chain after each page, so a page can lose every
  // candidate. Keep reading until both lists can be filled.
  const open = await collectPages({
    pageSize: Math.max(
      RECOMMENDATION_CANDIDATES,
      target.spaces * 3,
      target.quests * 3,
    ),
    maxPages: RECOMMENDATION_MAX_PAGES,
    readPage: (offset, limit) =>
      db
        .select({
          id: spaces.id,
          slug: spaces.slug,
          title: spaces.title,
          description: spaces.description,
          leadImage: spaces.leadImage,
          web3SpaceId: spaces.web3SpaceId,
          logoUrl: spaces.logoUrl,
          ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
          ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
          openQuestCount: openQuests,
        })
        .from(spaces)
        .where(
          and(
            eq(spaces.isArchived, false),
            isNotNull(spaces.web3SpaceId),
            sql`not (${spaces.flags} @> '["sandbox"]'::jsonb
              or ${spaces.flags} @> '["demo"]'::jsonb
              or ${spaces.flags} @> '["archived"]'::jsonb)`,
            excludeSpaceIds.length > 0
              ? notInArray(spaces.id, excludeSpaceIds)
              : undefined,
          ),
        )
        .orderBy(desc(openQuests), desc(spaces.updatedAt), desc(spaces.id))
        .limit(limit)
        .offset(offset),
    keep: async (candidates) => {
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
        const access = Number(coreValue(value, 1, 'access'));
        if (!census.memberCount) return [];
        return [
          {
            space,
            memberCount: census.memberCount,
            discoverable: discoverability <= SpaceTransparencyLevel.NETWORK,
            readable: access <= SpaceTransparencyLevel.NETWORK,
          },
        ];
      });
    },
    enough: (entries) => {
      const discoverable = entries.filter((entry) => entry.discoverable);
      const reachableQuests = discoverable
        .filter((entry) => entry.readable)
        .reduce(
          (sum, entry) => sum + (Number(entry.space.openQuestCount) || 0),
          0,
        );
      return (
        discoverable.length >= target.spaces && reachableQuests >= target.quests
      );
    },
  });
  if (open.length === 0) return { spaces: [], quests: [] };

  const recommendedSpaces = open
    .filter((entry) => entry.discoverable)
    .slice(0, Math.max(0, spaceLimit))
    .map(({ space, memberCount }) => ({
      id: space.id,
      slug: space.slug,
      title: space.title,
      description: space.description,
      logo: logoOf(space),
      leadImage: space.leadImage,
      memberCount,
      openQuestCount: Number(space.openQuestCount) || 0,
    }));

  const readable = open.filter((entry) => entry.discoverable && entry.readable);
  const readableIds = readable.map((entry) => entry.space.id);
  const questRows =
    readableIds.length === 0 || questLimit <= 0
      ? []
      : await db
          .select({
            id: spaceQuests.id,
            slug: spaceQuests.slug,
            name: spaceQuests.name,
            goal: spaceQuests.goal,
            rewards: spaceQuests.rewards,
            spaceId: spaceQuests.spaceId,
            milestoneCount: sql<number>`(select cast(count(*) as integer) from ${spaceQuestMilestones}
              where ${spaceQuestMilestones.questId} = ${spaceQuests.id})`,
          })
          .from(spaceQuests)
          .where(
            and(
              inArray(spaceQuests.spaceId, readableIds),
              eq(spaceQuests.status, 'active'),
            ),
          )
          .orderBy(desc(spaceQuests.updatedAt), desc(spaceQuests.id))
          .limit(questLimit);
  const tokens = questRows.flatMap((row) =>
    (Array.isArray(row.rewards) ? row.rewards : []).map((reward) =>
      String(reward.token ?? ''),
    ),
  );
  const symbols = await selectTokenSymbolsByAddress(
    { db },
    tokens.filter((token) => /^0x[0-9a-fA-F]{40}$/.test(token.trim())),
  );
  const spaceById = new Map(readable.map((entry) => [entry.space.id, entry]));
  const quests = questRows.flatMap((row) => {
    const entry = spaceById.get(row.spaceId);
    if (!entry) return [];
    return [
      {
        id: row.id,
        slug: row.slug,
        name: row.name,
        goal: row.goal,
        rewards: (Array.isArray(row.rewards) ? row.rewards : [])
          .filter((reward) => reward?.token && reward?.amount)
          .map((reward) => ({
            amount: String(reward.amount),
            symbol: rewardSymbol(String(reward.token), symbols),
          })),
        milestoneCount: Number(row.milestoneCount) || 0,
        spaceSlug: entry.space.slug,
        spaceTitle: entry.space.title,
        spaceLogo: logoOf(entry.space),
      },
    ];
  });

  return { spaces: recommendedSpaces, quests };
}
