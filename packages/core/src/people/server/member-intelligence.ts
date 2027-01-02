import {
  and,
  desc,
  eq,
  inArray,
  lt,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import {
  coherences,
  documents,
  events,
  people,
  spaces,
  tokens,
} from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';
import type { Person } from '../types';
import { resolvedPersonRow } from './resolved-person-row';
import { personColumns } from './queries';
import {
  readPrimaryOrientation,
  readPrimaryOrientations,
} from './primary-orientation-column';
import { checkSpaceAccessForSpace } from '../../space/server/check-space-access-for-roster';
import { listPendingSpaceMemberInvites } from '../../space/server/space-member-invites';
import {
  CAPITAL_ASK_PAGE_SIZE,
  walkAccessibleCapitalAsks,
  type CapitalAskCursor,
} from './capital-ask-window';
import { SPACE_ACTOR_SUB_PREFIX } from './space-actor-person';
import {
  buildMemberGuidance,
  parseMemberOrientation,
} from '../member-intelligence-guidance';
import { memberHomeSignalCategory } from '../member-home-thread';
import { loadMemberSpacesAboutToExpire } from './member-home-space-payments';
import { isAddress, type Hex } from 'viem';
import { daoProposalsImplementationConfig } from '@hypha-platform/core/generated';
import { getSpaceDetails } from '../../space/shared/web3/get-space-details';

import { createGovernancePublicClient } from '../../common/web3/governance-public-client';
import { getGovernanceChainId } from '../../governance/client/governance-chain-id';
import { proposalIdsWithdrawn } from '../../governance/server/proposal-ids-withdrawn';

import { web3Client } from '../../common/server/web3-rpc/client';
import { getMemberSpaces } from '../../space/client/web3/dao-space-factory/get-member-spaces';
import { getSpaceMembers } from '../../space/client/web3/dao-space-factory/get-space-members';
import type {
  MemberAttentionItem,
  MemberIntelligence,
  MemberSpaceLogo,
  MemberSpaceRow,
  NetworkCapitalAsk,
} from '../member-intelligence';
import {
  MEMBER_CONNECTION_LIMIT,
  MEMBER_CONNECTION_SEARCH_MAX,
  peerNamesByPerson,
  peopleSharingMemberSpaces,
  recentNotifications,
  resolveMemberConnectionLimit,
} from '../member-intelligence';
import {
  movementKindForAgreement,
  selectMemberMovement,
} from '../member-situation';
import {
  canonicalSignalType,
  storedSignalTypes,
} from '../../coherence/coherence-types';
import { SpaceTransparencyLevel } from '../../space/transparency-policy';
import { readSpaceOnChainTransparency } from '../../space/server/read-space-on-chain-transparency';
import {
  NETWORK_HORIZON_CANDIDATE_LIMIT,
  rankNetworkHorizonSignals,
  signalTypesForOrientation,
  type MemberHorizonProfile,
  type NetworkHorizon,
  type NetworkHorizonCandidate,
  type NetworkHorizonSignal,
} from '../network-horizon';

export {
  MEMBER_ORIENTATIONS,
  buildMemberGuidance,
  parseMemberOrientation,
  type MemberOrientation,
} from '../member-intelligence-guidance';
export type {
  MemberAttentionItem,
  MemberIntelligence,
  NetworkCapitalAsk,
} from '../member-intelligence';

/** Recent proposals and signals the notifications tile can page through. */
const NOTIFICATION_FEED_LIMIT = 40;
const LIST_LIMIT = 6;

const memberSpaceColumns = {
  id: spaces.id,
  slug: spaces.slug,
  title: spaces.title,
  description: spaces.description,
  logoUrl: spaces.logoUrl,
  ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
  ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
  address: spaces.address,
  parentId: spaces.parentId,
};

function toSpaceLogo(row: {
  logoUrl: string | null;
  ecosystemLogoUrlLight: string | null;
  ecosystemLogoUrlDark: string | null;
}): MemberSpaceLogo {
  return {
    logoUrl: row.logoUrl,
    ecosystemLogoUrlLight: row.ecosystemLogoUrlLight,
    ecosystemLogoUrlDark: row.ecosystemLogoUrlDark,
  };
}

function walletAddress(address: string | null | undefined): Hex | null {
  const value = address?.trim();
  if (!value || !/^0x[0-9a-fA-F]{40}$/.test(value)) return null;
  return value as Hex;
}

/**
 * Postgres `memberships` is not the live roster (nothing in this repo writes
 * it). The profile and My Spaces screens read `getMemberSpaces` for the
 * wallet. A failed chain read throws. The spaces slice catches that on its
 * own, so the rest of the home still returns. An empty list means the wallet
 * has no on-chain spaces.
 */
const MEMBER_SPACES_TIMEOUT_MS = 8_000;
/** Repeat loads skip the chain read. A new membership shows up within this window. */
const HOME_CHAIN_CACHE_MS = 30_000;
const chainSpaceCache = new Map<string, { at: number; ids: number[] }>();
const rosterCache = new Map<
  string,
  { at: number; bundle: MemberRosterBundle }
>();

async function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function chainWeb3SpaceIds(address: string | null | undefined) {
  const wallet = walletAddress(address);
  if (!wallet) return [];
  const cacheKey = wallet.toLowerCase();
  const cached = chainSpaceCache.get(cacheKey);
  if (cached && Date.now() - cached.at < HOME_CHAIN_CACHE_MS) {
    return cached.ids;
  }
  const web3SpaceIds = (await withTimeout(
    web3Client.readContract(getMemberSpaces({ memberAddress: wallet })),
    MEMBER_SPACES_TIMEOUT_MS,
    'member spaces',
  )) as readonly bigint[];
  const ids = [
    ...new Set(
      web3SpaceIds
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ];
  chainSpaceCache.set(cacheKey, { at: Date.now(), ids });
  if (chainSpaceCache.size > 32) {
    const oldest = chainSpaceCache.keys().next().value;
    if (oldest) chainSpaceCache.delete(oldest);
  }
  return ids;
}

/**
 * People around the caller are other human profiles whose wallets are in
 * `getSpaceMembers` for the caller's spaces. That is the same factory
 * membership list `getMemberSpaces` reads. Postgres `memberships` is not
 * written by this app, so joining it always reported zero.
 * Archived spaces are already absent from `spaceIds`.
 */
const CREATOR_PEER_LIMIT = 4;
const OUTSIDE_CREATOR_LIMIT = 3;
const OUTSIDE_SPACE_LIMIT = 2;

type MemberRosterBundle = {
  membersBySpace: Array<{
    spaceId: number;
    addresses: readonly `0x${string}`[];
  }>;
  peopleRows: Array<{
    id: number;
    slug: string | null;
    name: string | null;
    surname: string | null;
    nickname: string | null;
    avatarUrl: string | null;
    address: string | null;
    sub: string | null;
  }>;
};

/** Chain rosters for every space. Started before the other home queries. */
async function loadMemberRosterBundle(
  spaceIds: number[],
  { db }: DbConfig,
): Promise<MemberRosterBundle | null> {
  if (spaceIds.length === 0) return null;
  const cacheKey = [...spaceIds].sort((left, right) => left - right).join(',');
  const cached = rosterCache.get(cacheKey);
  if (cached && Date.now() - cached.at < HOME_CHAIN_CACHE_MS) {
    return cached.bundle;
  }

  const rosterSpaces = await db
    .select({
      id: spaces.id,
      web3SpaceId: spaces.web3SpaceId,
    })
    .from(spaces)
    .where(and(inArray(spaces.id, spaceIds), eq(spaces.isArchived, false)));

  const seenChainIds = new Set<number>();
  const chainSpaces = rosterSpaces.filter((row) => {
    const web3SpaceId = row.web3SpaceId;
    if (
      web3SpaceId == null ||
      web3SpaceId <= 0 ||
      seenChainIds.has(web3SpaceId)
    ) {
      return false;
    }
    seenChainIds.add(web3SpaceId);
    return true;
  });
  if (chainSpaces.length === 0) return null;

  const membersBySpace = await readSpaceMemberRosters(
    chainSpaces.flatMap((row) => {
      const web3SpaceId = row.web3SpaceId;
      return web3SpaceId == null ? [] : [{ id: row.id, web3SpaceId }];
    }),
  );

  const addressKeys = new Set<string>();
  for (const space of membersBySpace) {
    for (const address of space.addresses) {
      const key = address.trim().toLowerCase();
      if (key) addressKeys.add(key);
    }
  }
  if (addressKeys.size === 0) return null;

  const peopleRows = await db
    .select({
      id: people.id,
      slug: people.slug,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      avatarUrl: people.avatarUrl,
      address: people.address,
      sub: people.sub,
    })
    .from(people)
    .where(
      inArray(
        sql`upper(${people.address})`,
        [...addressKeys].map((address) => address.toUpperCase()),
      ),
    );

  const bundle = { membersBySpace, peopleRows };
  rosterCache.set(cacheKey, { at: Date.now(), bundle });
  if (rosterCache.size > 32) {
    const oldest = rosterCache.keys().next().value;
    if (oldest) rosterCache.delete(oldest);
  }
  return bundle;
}

/**
 * Shared-space people for Home sensing and the connections strip. Same source
 * as member intelligence; peers are omitted when the caller does not need them.
 */
export async function loadMemberHomeConnections(
  {
    personId,
    spaceIds,
    limit = MEMBER_CONNECTION_LIMIT,
  }: {
    personId: number;
    spaceIds: number[];
    limit?: number;
  },
  { db }: DbConfig,
): Promise<MemberIntelligence['connections']> {
  const shared = await loadSharedPeople(
    {
      personId,
      spaceIds,
      limit: resolveMemberConnectionLimit(LIST_LIMIT, limit),
      focusPersonIds: [],
    },
    { db },
  );
  return shared.connections;
}

async function loadSharedPeople(
  {
    personId,
    spaceIds,
    limit,
    focusPersonIds,
    query,
    roster,
  }: {
    personId: number;
    spaceIds: number[];
    limit: number;
    focusPersonIds: readonly number[];
    query?: string;
    roster?: MemberRosterBundle | null;
  },
  { db }: DbConfig,
): Promise<{
  count: number;
  connections: MemberIntelligence['connections'];
  peers: Record<number, string[]>;
}> {
  const empty = {
    count: 0,
    connections: [] as MemberIntelligence['connections'],
    peers: {} as Record<number, string[]>,
  };
  const bundle =
    roster === undefined
      ? await loadMemberRosterBundle(spaceIds, { db })
      : roster;
  if (!bundle) return empty;
  const { membersBySpace, peopleRows } = bundle;

  const shared = peopleSharingMemberSpaces({
    callerPersonId: personId,
    membersBySpace,
    people: peopleRows,
    spaceActorSubPrefix: SPACE_ACTOR_SUB_PREFIX,
    limit,
    query,
  });
  const orientations = await readPrimaryOrientations(
    db,
    shared.connections.map((person) => person.id),
  );
  const peers = peerNamesByPerson({
    callerPersonId: personId,
    membersBySpace,
    people: peopleRows,
    spaceActorSubPrefix: SPACE_ACTOR_SUB_PREFIX,
    focusPersonIds,
    limit: CREATOR_PEER_LIMIT,
  });
  return {
    count: shared.count,
    connections: shared.connections.map((person) => ({
      ...person,
      primaryOrientation: orientations.get(person.id) ?? null,
    })),
    peers: Object.fromEntries(peers),
  };
}

/** One multicall page. A larger page blows the RPC gas cap on busy spaces. */
const SPACE_MEMBER_CHUNK = 20;

async function readSpaceMemberRosters(
  chainSpaces: Array<{ id: number; web3SpaceId: number }>,
): Promise<Array<{ spaceId: number; addresses: readonly `0x${string}`[] }>> {
  const chunks: Array<Array<{ id: number; web3SpaceId: number }>> = [];
  for (let index = 0; index < chainSpaces.length; index += SPACE_MEMBER_CHUNK) {
    chunks.push(chainSpaces.slice(index, index + SPACE_MEMBER_CHUNK));
  }
  const pages = await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const results = await web3Client.multicall({
          allowFailure: true,
          contracts: chunk.map((row) =>
            getSpaceMembers({ spaceId: BigInt(row.web3SpaceId) }),
          ),
        });
        return chunk.map((row, index) => {
          const result = results[index];
          const addresses =
            result?.status === 'success' && Array.isArray(result.result)
              ? (result.result as readonly `0x${string}`[])
              : [];
          return { spaceId: row.id, addresses };
        });
      } catch (error) {
        console.error('[getMemberIntelligence] space members failed', error);
        return chunk.map((row) => ({
          spaceId: row.id,
          addresses: [] as readonly `0x${string}`[],
        }));
      }
    }),
  );
  return pages.flat();
}

/**
 * People a creator shares a space with, when they are not already in the
 * caller's roster. Bounded chain reads. Postgres memberships are not the
 * live roster, so this uses the same factory lists as the home.
 */
async function loadOutsideCreatorPeers(
  creators: ReadonlyArray<{ id: number; address: string | null }>,
  excludePersonId: number,
  { db }: DbConfig,
): Promise<Record<number, string[]>> {
  const peers: Record<number, string[]> = {};
  await Promise.all(
    creators.slice(0, OUTSIDE_CREATOR_LIMIT).map(async (creator) => {
      const wallet = walletAddress(creator.address);
      if (!wallet || creator.id === excludePersonId) return;
      let web3SpaceIds: number[] = [];
      try {
        // Their other spaces are a caption, not the dashboard. Do not wait
        // out the full member-spaces timeout for each creator.
        web3SpaceIds = (
          await withTimeout(
            chainWeb3SpaceIds(wallet).catch(() => [] as number[]),
            1_200,
            'creator spaces',
          )
        ).slice(0, OUTSIDE_SPACE_LIMIT);
      } catch {
        return;
      }
      if (web3SpaceIds.length === 0) return;
      let membersBySpace: Array<{
        spaceId: number;
        addresses: readonly `0x${string}`[];
      }> = [];
      try {
        const results = await web3Client.multicall({
          allowFailure: true,
          contracts: web3SpaceIds.map((web3SpaceId) =>
            getSpaceMembers({ spaceId: BigInt(web3SpaceId) }),
          ),
        });
        membersBySpace = web3SpaceIds.map((web3SpaceId, index) => {
          const result = results[index];
          const addresses =
            result?.status === 'success' && Array.isArray(result.result)
              ? (result.result as readonly `0x${string}`[])
              : [];
          return { spaceId: web3SpaceId, addresses };
        });
      } catch (error) {
        console.error('[getMemberIntelligence] creator roster failed', error);
      }
      const addressKeys = new Set<string>();
      for (const space of membersBySpace) {
        for (const address of space.addresses) {
          const key = address.trim().toLowerCase();
          if (key) addressKeys.add(key);
        }
      }
      if (addressKeys.size === 0) return;
      const peopleRows = await db
        .select({
          id: people.id,
          slug: people.slug,
          name: people.name,
          surname: people.surname,
          nickname: people.nickname,
          avatarUrl: people.avatarUrl,
          address: people.address,
          sub: people.sub,
        })
        .from(people)
        .where(
          inArray(
            sql`upper(${people.address})`,
            [...addressKeys].map((address) => address.toUpperCase()),
          ),
        );
      const names = peerNamesByPerson({
        callerPersonId: excludePersonId,
        membersBySpace,
        people: peopleRows,
        spaceActorSubPrefix: SPACE_ACTOR_SUB_PREFIX,
        focusPersonIds: [creator.id],
        limit: CREATOR_PEER_LIMIT,
      }).get(creator.id);
      if (names && names.length > 0) peers[creator.id] = names;
    }),
  );
  return peers;
}

export async function loadChainMemberSpaces(
  address: string | null | undefined,
  { db }: DbConfig,
): Promise<MemberSpaceRow[]> {
  const web3SpaceIds = await chainWeb3SpaceIds(address);
  if (web3SpaceIds.length === 0) return [];
  const chainOrder = new Map(web3SpaceIds.map((id, index) => [id, index]));
  return (
    await db
      .select({
        ...memberSpaceColumns,
        web3SpaceId: spaces.web3SpaceId,
      })
      .from(spaces)
      .where(
        and(
          inArray(spaces.web3SpaceId, web3SpaceIds),
          eq(spaces.isArchived, false),
        ),
      )
  )
    .slice()
    .sort(
      (left, right) =>
        (chainOrder.get(left.web3SpaceId ?? 0) ?? web3SpaceIds.length) -
        (chainOrder.get(right.web3SpaceId ?? 0) ?? web3SpaceIds.length),
    );
}

const HAS_VOTED_ABI = [
  {
    type: 'function',
    name: 'hasVoted',
    stateMutability: 'view',
    inputs: [
      { name: '_proposalId', internalType: 'uint256', type: 'uint256' },
      { name: '_voter', internalType: 'address', type: 'address' },
    ],
    outputs: [{ name: '', internalType: 'bool', type: 'bool' }],
  },
] as const;

/**
 * On-chain votes this wallet has already cast. A failed read returns an empty
 * set so a proposal stays visible. Absence is not a recorded vote.
 */
export async function proposalIdsAlreadyVoted(
  address: string | null | undefined,
  proposalIds: number[],
): Promise<Set<number>> {
  return (await readProposalVotes(address, proposalIds)).voted;
}

/**
 * On-chain votes this wallet has already cast, with the proposals whose vote
 * could not be read (`unread`): for a caller that must not take an unread
 * vote for "not voted".
 */
export async function readProposalVotes(
  address: string | null | undefined,
  proposalIds: number[],
): Promise<{ voted: Set<number>; unread: Set<number> }> {
  const voted = new Set<number>();
  const unread = new Set<number>();
  const voter = address?.trim();
  const ids = [...new Set(proposalIds)].filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  if (!voter || !isAddress(voter) || ids.length === 0) return { voted, unread };
  const chainId = getGovernanceChainId();
  const contract = daoProposalsImplementationConfig.address[chainId];
  if (!contract) return { voted, unread };
  const client = createGovernancePublicClient();
  const results = await client.multicall({
    allowFailure: true,
    contracts: ids.map((id) => ({
      address: contract,
      abi: HAS_VOTED_ABI,
      functionName: 'hasVoted',
      args: [BigInt(id), voter],
    })),
  });
  results.forEach((result, index) => {
    const id = ids[index];
    if (id == null) return;
    if (result.status !== 'success') unread.add(id);
    else if (result.result === true) voted.add(id);
  });
  return { voted, unread };
}

type ClosedProposalOutcome = {
  passed: boolean;
  participation: number;
  unity: number;
  spaceId: number | null;
  executed: boolean;
};

/** Share of `whole`, as a whole percent. A zero whole is 0, not a pass. */
function sharePercent(part: bigint, whole: bigint): number {
  if (part <= 0n || whole <= 0n) return 0;
  return Math.round(Number((part * 10000n) / whole) / 100);
}

/**
 * On-chain proposals that are no longer a decision: expired, already
 * executed, or past their end time. The value is the outcome. A failed
 * read is left out, so the proposal stays a decision. Absence is not expiry.
 */
async function readClosedProposals(
  proposalIds: number[],
): Promise<Map<number, ClosedProposalOutcome>> {
  const ids = [...new Set(proposalIds)].filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  const closed = new Map<number, ClosedProposalOutcome>();
  if (ids.length === 0) return closed;
  const chainId = getGovernanceChainId();
  const contract = daoProposalsImplementationConfig.address[chainId];
  if (!contract) return closed;
  const client = createGovernancePublicClient();
  const results = await client.multicall({
    allowFailure: true,
    contracts: ids.map((id) => ({
      address: contract,
      abi: daoProposalsImplementationConfig.abi,
      functionName: 'getProposalCore' as const,
      args: [BigInt(id)] as const,
    })),
  });
  const now = BigInt(Math.floor(Date.now() / 1000));
  results.forEach((result, index) => {
    if (result.status !== 'success') return;
    const core = result.result;
    const spaceIdRaw = proposalCoreValue(core, 0, 'spaceId');
    const endTime = proposalCoreValue(core, 2, 'endTime');
    const executed = proposalCoreValue(core, 3, 'executed') === true;
    const expired = proposalCoreValue(core, 4, 'expired') === true;
    const yesVotes = proposalCoreValue(core, 5, 'yesVotes');
    const noVotes = proposalCoreValue(core, 6, 'noVotes');
    const totalVotes = proposalCoreValue(core, 7, 'totalVotingPowerAtSnapshot');
    const id = ids[index];
    if (id == null) return;
    const ended =
      expired ||
      executed ||
      (typeof endTime === 'bigint' && endTime > 0n && endTime < now);
    if (!ended) return;
    const yes = typeof yesVotes === 'bigint' ? yesVotes : 0n;
    const no = typeof noVotes === 'bigint' ? noVotes : 0n;
    const total = typeof totalVotes === 'bigint' ? totalVotes : 0n;
    const spaceId = typeof spaceIdRaw === 'bigint' ? Number(spaceIdRaw) : null;
    closed.set(id, {
      passed: executed,
      participation: sharePercent(yes + no, total),
      unity: sharePercent(yes, yes + no),
      spaceId: spaceId != null && Number.isFinite(spaceId) ? spaceId : null,
      executed,
    });
  });

  const spaceIds = [
    ...new Set(
      [...closed.values()].flatMap((outcome) =>
        outcome.spaceId != null && outcome.spaceId > 0 ? [outcome.spaceId] : [],
      ),
    ),
  ];
  if (spaceIds.length > 0) {
    const thresholds = await client.multicall({
      allowFailure: true,
      contracts: spaceIds.map((spaceId) =>
        getSpaceDetails({
          spaceId: BigInt(spaceId),
          chain: chainId,
        }),
      ),
    });
    const required = new Map<number, { quorum: number; unity: number }>();
    thresholds.forEach((result, index) => {
      if (result.status !== 'success') return;
      const spaceId = spaceIds[index];
      if (spaceId == null) return;
      const unity = proposalCoreValue(result.result, 0, 'unity');
      const quorum = proposalCoreValue(result.result, 1, 'quorum');
      if (typeof unity !== 'bigint' || typeof quorum !== 'bigint') return;
      required.set(spaceId, { quorum: Number(quorum), unity: Number(unity) });
    });
    for (const outcome of closed.values()) {
      if (outcome.executed || outcome.spaceId == null) continue;
      const target = required.get(outcome.spaceId);
      if (!target) continue;
      outcome.passed =
        outcome.participation >= target.quorum && outcome.unity >= target.unity;
    }
  }
  return closed;
}

function proposalCoreValue(
  core: unknown,
  index: number,
  name: string,
): unknown {
  if (!core || typeof core !== 'object') return undefined;
  const record = core as Record<string | number, unknown>;
  return record[index] ?? record[name];
}

function openChainProposalIds(
  rows: ReadonlyArray<{ state?: string | null; web3ProposalId: number | null }>,
): number[] {
  return rows.flatMap((row) =>
    row.state?.trim().toLowerCase() === 'proposal' && row.web3ProposalId != null
      ? [row.web3ProposalId]
      : [],
  );
}

/** One failed query returns its fallback. The other slices still load. */
async function readSlice<T>(
  label: string,
  read: () => Promise<T>,
  fallback: NoInfer<T>,
): Promise<T> {
  const started = Date.now();
  try {
    const value = await read();
    const ms = Date.now() - started;
    if (ms >= 500) {
      console.info(`[getMemberIntelligence] ${label} ${ms}ms`);
    }
    return value;
  } catch (error) {
    console.error(
      `[getMemberIntelligence] ${label} failed after ${Date.now() - started}ms`,
      error,
    );
    return fallback;
  }
}

function isMissingColumn(error: unknown, column: string): boolean {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error && current.message)
      parts.push(current.message);
    else if (typeof current === 'string' && current) parts.push(current);
    if (typeof current === 'object' && current && 'cause' in current) {
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  const text = parts.join('\n');
  return (
    text.includes(column) &&
    (text.includes('42703') || text.includes('does not exist'))
  );
}

function firstSqlRow(result: unknown): Record<string, unknown> | undefined {
  const row = Array.isArray(result)
    ? result[0]
    : result && typeof result === 'object' && 'rows' in result
    ? (result as { rows?: unknown[] }).rows?.[0]
    : undefined;
  return row && typeof row === 'object'
    ? (row as Record<string, unknown>)
    : undefined;
}

/** Migration 0084 adds this column. Home still loads before it exists. */
async function readNetworkHorizon(
  db: DbConfig['db'],
  personId: number,
): Promise<NetworkHorizon> {
  try {
    const result = await db.execute(
      sql`select network_horizon from people where id = ${personId} limit 1`,
    );
    const value = firstSqlRow(result)?.network_horizon;
    return value === 'network' ? 'network' : 'spaces';
  } catch (error) {
    if (isMissingColumn(error, 'network_horizon')) return 'spaces';
    throw error;
  }
}

function stringTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((tag): tag is string => typeof tag === 'string');
}

async function loadNetworkHorizonSignals(
  {
    personId,
    profile,
    spaceIds,
    allowedTypes,
  }: {
    personId: number;
    profile: MemberHorizonProfile;
    spaceIds: number[];
    allowedTypes: readonly string[];
  },
  { db }: DbConfig,
): Promise<NetworkHorizonSignal[]> {
  if (allowedTypes.length === 0) return [];
  const rows = await db
    .select({
      id: coherences.id,
      slug: coherences.slug,
      title: coherences.title,
      type: coherences.type,
      description: coherences.description,
      tags: coherences.tags,
      updatedAt: coherences.updatedAt,
      creatorId: coherences.creatorId,
      creatorName: people.name,
      creatorSurname: people.surname,
      creatorNickname: people.nickname,
      creatorAvatarUrl: people.avatarUrl,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      spaceDescription: spaces.description,
      spaceLocation: spaces.locationLabel,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
    })
    .from(coherences)
    .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
    .leftJoin(people, eq(coherences.creatorId, people.id))
    .where(
      and(
        eq(coherences.sharedWithNetwork, true),
        or(eq(coherences.archived, false), isNull(coherences.archived)),
        inArray(coherences.type, storedSignalTypes(allowedTypes)),
        eq(spaces.isArchived, false),
        or(isNull(coherences.creatorId), ne(coherences.creatorId, personId)),
        spaceIds.length > 0
          ? notInArray(coherences.spaceId, spaceIds)
          : undefined,
      ),
    )
    .orderBy(desc(coherences.updatedAt))
    .limit(NETWORK_HORIZON_CANDIDATE_LIMIT);

  const candidates: NetworkHorizonCandidate[] = rows.flatMap((row) => {
    if (!row.spaceSlug) return [];
    return [
      {
        id: row.id,
        slug: row.slug,
        title: row.title,
        type: canonicalSignalType(row.type),
        description: optionalExcerpt(row.description),
        tags: stringTags(row.tags),
        updatedAt: row.updatedAt.toISOString(),
        spaceSlug: row.spaceSlug,
        spaceTitle: row.spaceTitle,
        spaceDescription: row.spaceDescription,
        spaceLocation: row.spaceLocation,
        spaceLogo: toSpaceLogo(row),
        creatorId: row.creatorId,
        creatorName: creatorLabel(
          row.creatorName,
          row.creatorSurname,
          row.creatorNickname,
        ),
        creatorAvatarUrl: row.creatorAvatarUrl,
      },
    ];
  });

  return rankNetworkHorizonSignals(
    profile,
    candidates,
    undefined,
    allowedTypes,
  );
}

async function spaceActivityIsOpen(
  spaceRows: Array<{ web3SpaceId?: number | null }>,
  spaceIds: number[],
  { db }: DbConfig,
): Promise<boolean> {
  if (spaceIds.length === 0) return false;
  const shared = await db
    .select({ value: sql<number>`cast(count(*) as integer)` })
    .from(coherences)
    .where(
      and(
        inArray(coherences.spaceId, spaceIds),
        eq(coherences.sharedWithNetwork, true),
        or(eq(coherences.archived, false), isNull(coherences.archived)),
      ),
    );
  if (Number(shared[0]?.value) > 0) return true;
  const opened = await Promise.all(
    spaceRows.slice(0, 4).map(async (space) => {
      const web3SpaceId = space.web3SpaceId;
      if (web3SpaceId == null || web3SpaceId <= 0) return false;
      const transparency = await readSpaceOnChainTransparency(web3SpaceId);
      return Boolean(
        transparency && transparency.access <= SpaceTransparencyLevel.NETWORK,
      );
    }),
  );
  return opened.some(Boolean);
}

async function loadMemberMovement(
  spaceRows: MemberSpaceRow[],
  member: {
    address: string | null;
    name: string | null;
    surname: string | null;
    nickname: string | null;
  },
  { db }: DbConfig,
): Promise<MemberIntelligence['movement']> {
  const spaceIds = spaceRows.map((space) => space.id);
  if (spaceIds.length === 0) return [];
  const spacesById = new Map(spaceRows.map((space) => [space.id, space]));
  const agreementRows = await db
    .select({
      id: documents.id,
      slug: documents.slug,
      title: documents.title,
      label: documents.label,
      createdAt: documents.createdAt,
      spaceId: documents.spaceId,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
      voting: tokens.isVotingToken,
      tokenType: tokens.type,
    })
    .from(documents)
    .innerJoin(spaces, eq(documents.spaceId, spaces.id))
    .leftJoin(tokens, eq(tokens.agreementId, documents.id))
    .where(
      and(
        inArray(documents.spaceId, spaceIds),
        eq(documents.state, 'agreement'),
      ),
    )
    .orderBy(desc(documents.createdAt))
    .limit(12);
  const seenAgreements = new Set<number>();
  const movement: NonNullable<MemberIntelligence['movement']> = [];
  for (const row of agreementRows) {
    if (seenAgreements.has(row.id) || !row.spaceSlug) continue;
    seenAgreements.add(row.id);
    movement.push({
      id: `agreement-${row.id}`,
      kind: movementKindForAgreement({
        label: row.label,
        voting: row.voting === true,
        tokenType: row.tokenType,
      }),
      title: row.title?.trim() || 'An agreement',
      spaceSlug: row.spaceSlug,
      spaceTitle: row.spaceTitle,
      spaceLogo: toSpaceLogo(row),
      documentSlug: row.slug,
      at: row.createdAt.toISOString(),
    });
  }

  const joins = await db
    .select({
      id: events.id,
      createdAt: events.createdAt,
      referenceId: events.referenceId,
      parameters: events.parameters,
    })
    .from(events)
    .where(
      and(
        eq(events.type, 'joinSpace'),
        eq(events.referenceEntity, 'space'),
        inArray(events.referenceId, spaceIds),
      ),
    )
    .orderBy(desc(events.createdAt))
    .limit(4);
  const addresses = joins.flatMap((row) => {
    const parameters = row.parameters as { memberAddress?: unknown } | null;
    const address =
      typeof parameters?.memberAddress === 'string'
        ? parameters.memberAddress.trim()
        : '';
    return address ? [address] : [];
  });
  const named =
    addresses.length === 0
      ? []
      : await db
          .select({
            name: people.name,
            surname: people.surname,
            nickname: people.nickname,
            address: people.address,
          })
          .from(people)
          .where(
            inArray(
              sql`upper(${people.address})`,
              addresses.map((address) => address.toUpperCase()),
            ),
          );
  const nameByAddress = new Map(
    named.flatMap((person) => {
      const address = person.address?.trim().toLowerCase();
      const label = creatorLabel(person.name, person.surname, person.nickname);
      return address && label ? [[address, label] as const] : [];
    }),
  );
  for (const row of joins) {
    const space = spacesById.get(row.referenceId);
    if (!space?.slug) continue;
    const parameters = row.parameters as { memberAddress?: unknown } | null;
    const address =
      typeof parameters?.memberAddress === 'string'
        ? parameters.memberAddress.trim().toLowerCase()
        : '';
    const who = (address && nameByAddress.get(address)) || 'Someone';
    const memberAddress = member.address?.trim().toLowerCase() ?? '';
    const memberName = creatorLabel(
      member.name,
      member.surname,
      member.nickname,
    );
    if (memberAddress && address === memberAddress) continue;
    if (
      memberName &&
      who.trim().toLowerCase() === memberName.trim().toLowerCase()
    ) {
      continue;
    }
    movement.push({
      id: `join-${row.id}`,
      kind: 'joined',
      title: who,
      spaceSlug: space.slug,
      spaceTitle: space.title,
      spaceLogo: {
        logoUrl: space.logoUrl,
        ecosystemLogoUrlLight: space.ecosystemLogoUrlLight ?? null,
        ecosystemLogoUrlDark: space.ecosystemLogoUrlDark ?? null,
      },
      documentSlug: null,
      at: row.createdAt.toISOString(),
    });
  }
  return selectMemberMovement(movement);
}

function excerpt(value: string | null | undefined, max = 180): string {
  const text = (value ?? '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function optionalExcerpt(value: string | null | undefined): string | null {
  const text = excerpt(value, 220);
  return text || null;
}

/** The newest discussion leads. A notification is the lead only when none is open. */
function guidanceAttention(
  note: MemberAttentionItem | undefined,
  records: {
    signals: MemberIntelligence['signals'];
    proposals: MemberIntelligence['proposals'];
  },
) {
  const discussion = records.proposals.find(
    (item) => item.state?.trim().toLowerCase() === 'discussion',
  );
  if (discussion) {
    return {
      title: discussion.title,
      spaceTitle: discussion.spaceTitle,
      kind: 'proposal' as const,
      category: discussion.label,
      summary: discussion.description,
      creatorName: discussion.creatorName,
      documentState: 'discussion',
    };
  }
  return leadAttention(note, records);
}

function leadAttention(
  note: MemberAttentionItem | undefined,
  records: {
    signals: MemberIntelligence['signals'];
    proposals: MemberIntelligence['proposals'];
  },
) {
  if (!note) return null;
  if (note.kind === 'signal') {
    const signal = records.signals.find(
      (item) => item.slug === note.targetSlug,
    );
    return {
      title: note.title,
      spaceTitle: note.spaceTitle,
      kind: note.kind,
      category: signal?.type ?? note.category ?? null,
      summary: signal?.description ?? note.summary ?? null,
      creatorName: signal?.creatorName ?? note.creatorName ?? null,
    };
  }
  const proposal = records.proposals.find(
    (item) => item.slug === note.targetSlug,
  );
  return {
    title: note.title,
    spaceTitle: note.spaceTitle,
    kind: note.kind,
    category: proposal?.label ?? note.category ?? null,
    summary: proposal?.description ?? note.summary ?? null,
    creatorName: proposal?.creatorName ?? note.creatorName ?? null,
  };
}

function creatorLabel(
  name: string | null,
  surname: string | null,
  nickname: string | null,
): string | null {
  const full = [name, surname].filter(Boolean).join(' ').trim();
  return full || nickname?.trim() || null;
}

export async function getMemberIntelligence(
  {
    personId,
    limit = LIST_LIMIT,
    connectionLimit,
    connectionQuery,
    scope = 'full',
    person: resolvedPerson,
  }: {
    personId: number;
    /**
     * The person with this id, when the caller has just read them from this same `db`
     * (`resolveMemberCaller`). Their row, and the orientation on it, are then not read again.
     */
    person?: Person | null;
    limit?: number;
    connectionLimit?: number;
    connectionQuery?: string;
    /**
     * `shell` returns spaces, proposals, and signals without the chain
     * roster, vote checks, or creator captions. Home paints that first.
     */
    scope?: 'shell' | 'full';
  },
  { db }: DbConfig,
): Promise<MemberIntelligence | null> {
  const listLimit = Math.min(Math.max(limit, 1), 24);

  const known = resolvedPersonRow(resolvedPerson, personId);
  const person =
    known ??
    (
      await db
        .select(personColumns())
        .from(people)
        .where(eq(people.id, personId))
        .limit(1)
    )[0];
  if (!person?.slug) return null;
  // `undefined` on a person built without it (not by the people queries): read it then.
  const knownOrientation = known
    ? resolvedPerson?.primaryOrientation
    : undefined;
  const capitalAskCountPromise = readSlice(
    'capitalAsks',
    async () =>
      (
        await db
          .select({ value: sql<number>`cast(count(*) as integer)` })
          .from(documents)
          .innerJoin(spaces, eq(documents.spaceId, spaces.id))
          .where(
            and(
              eq(documents.label, 'Investment'),
              inArray(documents.state, ['proposal', 'agreement']),
              eq(spaces.isArchived, false),
            ),
          )
      )[0]?.value ?? 0,
    0,
  );
  const [primaryOrientation, spaceRows] = await Promise.all([
    knownOrientation !== undefined
      ? knownOrientation
      : readSlice(
          'orientation',
          () => readPrimaryOrientation(db, person.id),
          null,
        ),
    readSlice(
      'spaces',
      () => loadChainMemberSpaces(person.address, { db }),
      [],
    ),
  ]);
  const spaceIds = spaceRows.map((space) => space.id);
  const orientation = parseMemberOrientation(primaryOrientation);
  const shell = scope === 'shell';
  const rosterPromise = shell
    ? Promise.resolve(null)
    : readSlice('roster', () => loadMemberRosterBundle(spaceIds, { db }), null);
  const expiringSpacesPromise = shell
    ? Promise.resolve([])
    : readSlice(
        'expiring-spaces',
        () => loadMemberSpacesAboutToExpire(spaceRows),
        [],
      );
  const invitesPromise = readSlice(
    'invites',
    () =>
      listPendingSpaceMemberInvites(
        { personId, memberSpaceIds: spaceIds },
        { db },
      ),
    [],
  );
  const movementPromise = readSlice(
    'movement',
    () =>
      loadMemberMovement(
        spaceRows,
        {
          address: person.address,
          name: person.name,
          surname: person.surname,
          nickname: person.nickname,
        },
        { db },
      ),
    [],
  );

  const proposalSlicePromise = readSlice(
    'proposals',
    async () => {
      const [proposalRows, openProposalCount] =
        spaceIds.length === 0
          ? [[], 0]
          : await Promise.all([
              db
                .select({
                  id: documents.id,
                  slug: documents.slug,
                  title: documents.title,
                  state: documents.state,
                  label: documents.label,
                  description: documents.description,
                  creatorId: documents.creatorId,
                  createdAt: documents.createdAt,
                  web3ProposalId: documents.web3ProposalId,
                  web3SpaceId: spaces.web3SpaceId,
                  leadImage: documents.leadImage,
                  creatorName: people.name,
                  creatorSurname: people.surname,
                  creatorNickname: people.nickname,
                  creatorAvatarUrl: people.avatarUrl,
                  creatorAddress: people.address,
                  creatorDescription: people.description,
                  spaceSlug: spaces.slug,
                  spaceTitle: spaces.title,
                  logoUrl: spaces.logoUrl,
                  ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
                  ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
                })
                .from(documents)
                .innerJoin(spaces, eq(documents.spaceId, spaces.id))
                .leftJoin(people, eq(documents.creatorId, people.id))
                .where(
                  and(
                    inArray(documents.spaceId, spaceIds),
                    inArray(documents.state, ['proposal', 'discussion']),
                  ),
                )
                .orderBy(desc(documents.createdAt))
                .limit(listLimit),
              db
                .select({
                  value: sql<number>`cast(count(*) as integer)`,
                })
                .from(documents)
                .where(
                  and(
                    inArray(documents.spaceId, spaceIds),
                    eq(documents.state, 'proposal'),
                  ),
                )
                .then((rows) => rows[0]?.value ?? 0),
            ]);
      return {
        proposals: proposalRows.map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title?.trim() || 'Untitled proposal',
          state: row.state,
          label: row.label,
          spaceSlug: row.spaceSlug,
          spaceTitle: row.spaceTitle,
          spaceLogo: toSpaceLogo(row),
          createdAt: row.createdAt.toISOString(),
          authoredByMember: row.creatorId === personId,
          web3ProposalId: row.web3ProposalId,
          web3SpaceId: row.web3SpaceId,
          leadImage: row.leadImage,
          description: optionalExcerpt(row.description),
          creatorId: row.creatorId,
          creatorName: creatorLabel(
            row.creatorName,
            row.creatorSurname,
            row.creatorNickname,
          ),
          creatorAvatarUrl: row.creatorAvatarUrl,
          creatorAbout: optionalExcerpt(row.creatorDescription),
        })),
        creators: proposalRows.flatMap((row) =>
          row.creatorId == null
            ? []
            : [{ id: row.creatorId, address: row.creatorAddress }],
        ),
        openProposals: Number(openProposalCount) || 0,
      };
    },
    {
      proposals: [],
      creators: [] as Array<{ id: number; address: string | null }>,
      openProposals: 0,
    },
  );

  const signalSlicePromise = readSlice(
    'signals',
    async () => {
      const [signalRows, signalCount] =
        spaceIds.length === 0
          ? [[], 0]
          : await Promise.all([
              db
                .select({
                  id: coherences.id,
                  slug: coherences.slug,
                  roomId: coherences.roomId,
                  title: coherences.title,
                  type: coherences.type,
                  priority: coherences.priority,
                  dueAt: coherences.dueAt,
                  createdAt: coherences.createdAt,
                  progressStatus: coherences.progressStatus,
                  assigneeIds: coherences.assigneeIds,
                  description: coherences.description,
                  tags: coherences.tags,
                  creatorId: coherences.creatorId,
                  creatorName: people.name,
                  creatorSurname: people.surname,
                  creatorNickname: people.nickname,
                  creatorAvatarUrl: people.avatarUrl,
                  creatorAddress: people.address,
                  creatorDescription: people.description,
                  spaceSlug: spaces.slug,
                  spaceTitle: spaces.title,
                  logoUrl: spaces.logoUrl,
                  ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
                  ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
                })
                .from(coherences)
                .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
                .leftJoin(people, eq(coherences.creatorId, people.id))
                .where(
                  and(
                    inArray(coherences.spaceId, spaceIds),
                    or(
                      eq(coherences.archived, false),
                      isNull(coherences.archived),
                    ),
                  ),
                )
                .orderBy(desc(coherences.updatedAt))
                .limit(listLimit),
              db
                .select({
                  value: sql<number>`cast(count(*) as integer)`,
                })
                .from(coherences)
                .where(
                  and(
                    inArray(coherences.spaceId, spaceIds),
                    or(
                      eq(coherences.archived, false),
                      isNull(coherences.archived),
                    ),
                  ),
                )
                .then((rows) => rows[0]?.value ?? 0),
            ]);
      return {
        signals: signalRows.map((row) => ({
          id: row.id,
          slug: row.slug,
          roomId: row.roomId,
          title: row.title,
          type:
            memberHomeSignalCategory(row.type, ...stringTags(row.tags)) ??
            row.type,
          priority: row.priority,
          dueAt: row.dueAt?.toISOString() ?? null,
          createdAt: row.createdAt?.toISOString() ?? null,
          progressStatus: row.progressStatus,
          spaceSlug: row.spaceSlug,
          spaceTitle: row.spaceTitle,
          spaceLogo: toSpaceLogo(row),
          assignedToMember: (row.assigneeIds ?? []).includes(personId),
          description: optionalExcerpt(row.description),
          creatorId: row.creatorId,
          creatorName: creatorLabel(
            row.creatorName,
            row.creatorSurname,
            row.creatorNickname,
          ),
          creatorAvatarUrl: row.creatorAvatarUrl,
          creatorAbout: optionalExcerpt(row.creatorDescription),
        })),
        creators: signalRows.flatMap((row) =>
          row.creatorId == null
            ? []
            : [{ id: row.creatorId, address: row.creatorAddress }],
        ),
        count: Number(signalCount) || 0,
        interestTags: signalRows.flatMap((row) => stringTags(row.tags)),
      };
    },
    {
      signals: [],
      creators: [] as Array<{ id: number; address: string | null }>,
      count: 0,
      interestTags: [] as string[],
    },
  );

  const notificationSlicePromise = readSlice(
    'notifications',
    async () => {
      const [notificationProposalRows, notificationSignalRows] =
        spaceIds.length === 0
          ? [[], []]
          : await Promise.all([
              db
                .select({
                  id: documents.id,
                  slug: documents.slug,
                  title: documents.title,
                  createdAt: documents.createdAt,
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
                    eq(spaces.isArchived, false),
                    or(
                      isNull(documents.creatorId),
                      ne(documents.creatorId, personId),
                    ),
                  ),
                )
                .orderBy(desc(documents.createdAt))
                .limit(NOTIFICATION_FEED_LIMIT),
              db
                .select({
                  id: coherences.id,
                  slug: coherences.slug,
                  title: coherences.title,
                  type: coherences.type,
                  updatedAt: coherences.updatedAt,
                  spaceSlug: spaces.slug,
                  spaceTitle: spaces.title,
                  logoUrl: spaces.logoUrl,
                  ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
                  ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
                })
                .from(coherences)
                .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
                .where(
                  and(
                    inArray(coherences.spaceId, spaceIds),
                    eq(spaces.isArchived, false),
                    or(
                      eq(coherences.archived, false),
                      isNull(coherences.archived),
                    ),
                    sql`${coherences.assigneeIds} @> ${JSON.stringify([
                      personId,
                    ])}::jsonb`,
                  ),
                )
                .orderBy(desc(coherences.updatedAt))
                .limit(NOTIFICATION_FEED_LIMIT),
            ]);

      const notificationCandidates = [
        ...notificationProposalRows.flatMap((row) =>
          row.slug
            ? [
                {
                  id: `proposal-${row.id}`,
                  kind: 'proposal' as const,
                  title: row.title?.trim() || 'Untitled proposal',
                  detail: `${row.spaceTitle} · a decision`,
                  spaceSlug: row.spaceSlug,
                  spaceTitle: row.spaceTitle,
                  spaceLogo: toSpaceLogo(row),
                  targetSlug: row.slug,
                  at: row.createdAt.toISOString(),
                },
              ]
            : [],
        ),
        ...notificationSignalRows.flatMap((row) =>
          row.slug
            ? [
                {
                  id: `signal-${row.id}`,
                  kind: 'signal' as const,
                  title: row.title,
                  detail: [row.type, row.spaceTitle]
                    .filter(Boolean)
                    .join(' · '),
                  category: row.type,
                  spaceSlug: row.spaceSlug,
                  spaceTitle: row.spaceTitle,
                  spaceLogo: toSpaceLogo(row),
                  targetSlug: row.slug,
                  at: row.updatedAt.toISOString(),
                },
              ]
            : [],
        ),
      ];
      return {
        items: recentNotifications(
          notificationCandidates,
          NOTIFICATION_FEED_LIMIT,
        ),
        count: notificationCandidates.length,
      };
    },
    { items: [] as MemberAttentionItem[], count: 0 },
  );

  const firstName = person.name?.trim() || person.nickname?.trim() || 'there';
  const networkHorizonPromise = readSlice(
    'networkHorizon',
    () => readNetworkHorizon(db, person.id),
    'spaces' as const,
  );
  const networkTypes = signalTypesForOrientation(orientation);
  const networkAllowedPromise =
    shell || networkTypes.length === 0
      ? Promise.resolve(false)
      : readSlice(
          'networkAccess',
          () => spaceActivityIsOpen(spaceRows, spaceIds, { db }),
          false,
        );
  // Vote reads only need the proposal ids. Start them with the roster
  // instead of after connections, the way the wallet batches token reads
  // with the other fetches.
  const listedVoteIdsPromise = shell
    ? Promise.resolve([] as number[])
    : proposalSlicePromise.then((slice) =>
        openChainProposalIds(slice.proposals),
      );
  const votedListedPromise = shell
    ? Promise.resolve(new Set<number>())
    : listedVoteIdsPromise.then((ids) =>
        readSlice(
          'memberVotes',
          () => proposalIdsAlreadyVoted(person.address, ids),
          new Set<number>(),
        ),
      );
  const closedListedPromise = shell
    ? Promise.resolve(new Map<number, ClosedProposalOutcome>())
    : listedVoteIdsPromise.then((ids) =>
        readSlice(
          'proposalExpiry',
          () => readClosedProposals(ids),
          new Map<number, ClosedProposalOutcome>(),
        ),
      );
  const withdrawnListedPromise = shell
    ? Promise.resolve(new Set<number>())
    : listedVoteIdsPromise.then((ids) =>
        readSlice(
          'proposalWithdrawn',
          () => proposalIdsWithdrawn(ids),
          new Set<number>(),
        ),
      );

  const [
    proposalSlice,
    signalSlice,
    notificationSlice,
    capitalAskCount,
    networkHorizon,
    networkAllowed,
    roster,
    expiringSpaces,
    invites,
    movement,
  ] = await Promise.all([
    proposalSlicePromise,
    signalSlicePromise,
    notificationSlicePromise,
    capitalAskCountPromise,
    networkHorizonPromise,
    networkAllowedPromise,
    rosterPromise,
    expiringSpacesPromise,
    invitesPromise,
    movementPromise,
  ]);
  const interestTags = signalSlice.interestTags;
  const [networkSignals, sharedPeople] = await Promise.all([
    networkAllowed
      ? readSlice(
          'networkSignals',
          () =>
            loadNetworkHorizonSignals(
              {
                personId: person.id,
                spaceIds,
                allowedTypes: networkTypes,
                profile: {
                  location: person.location,
                  description: person.description,
                  spaceTitles: spaceRows.map((space) => space.title),
                  spaceDescriptions: spaceRows.map(
                    (space) => space.description ?? '',
                  ),
                  interestTags,
                },
              },
              { db },
            ),
          [] as NetworkHorizonSignal[],
        )
      : Promise.resolve([] as NetworkHorizonSignal[]),
    readSlice(
      'connections',
      () =>
        loadSharedPeople(
          {
            personId,
            spaceIds,
            limit: resolveMemberConnectionLimit(
              listLimit,
              connectionQuery ? MEMBER_CONNECTION_SEARCH_MAX : connectionLimit,
            ),
            query: connectionQuery,
            focusPersonIds: [
              ...proposalSlice.creators.map((creator) => creator.id),
              ...signalSlice.creators.map((creator) => creator.id),
            ],
            roster,
          },
          { db },
        ),
      { count: 0, connections: [], peers: {} },
    ),
  ]);

  const listedProposalSlugs = new Set(
    proposalSlice.proposals.flatMap((proposal) =>
      proposal.slug ? [proposal.slug] : [],
    ),
  );
  const missingProposalSlugs = notificationSlice.items.flatMap((item) =>
    item.kind === 'proposal' &&
    item.targetSlug &&
    !listedProposalSlugs.has(item.targetSlug)
      ? [item.targetSlug]
      : [],
  );
  const listedChainIds = openChainProposalIds(proposalSlice.proposals);
  const seenSliceCreators = new Set<number>();
  const sliceOutsideCreators = [
    ...proposalSlice.creators,
    ...signalSlice.creators,
  ].filter((creator) => {
    if (
      seenSliceCreators.has(creator.id) ||
      sharedPeople.peers[creator.id]?.length
    ) {
      return false;
    }
    seenSliceCreators.add(creator.id);
    return Boolean(creator.address);
  });
  const outsidePeersPromise = shell
    ? Promise.resolve({} as Record<number, string[]>)
    : readSlice(
        'creatorPeers',
        () => loadOutsideCreatorPeers(sliceOutsideCreators, personId, { db }),
        {} as Record<number, string[]>,
      );
  const missingProposals =
    missingProposalSlugs.length === 0
      ? []
      : await db
          .select({
            id: documents.id,
            slug: documents.slug,
            title: documents.title,
            state: documents.state,
            label: documents.label,
            description: documents.description,
            creatorId: documents.creatorId,
            createdAt: documents.createdAt,
            web3ProposalId: documents.web3ProposalId,
            web3SpaceId: spaces.web3SpaceId,
            leadImage: documents.leadImage,
            creatorName: people.name,
            creatorSurname: people.surname,
            creatorNickname: people.nickname,
            creatorAvatarUrl: people.avatarUrl,
            creatorAddress: people.address,
            creatorDescription: people.description,
            spaceSlug: spaces.slug,
            spaceTitle: spaces.title,
            logoUrl: spaces.logoUrl,
            ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
            ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
          })
          .from(documents)
          .innerJoin(spaces, eq(documents.spaceId, spaces.id))
          .leftJoin(people, eq(documents.creatorId, people.id))
          .where(inArray(documents.slug, missingProposalSlugs));
  const proposals = [
    ...proposalSlice.proposals,
    ...missingProposals.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title?.trim() || 'Untitled proposal',
      state: row.state,
      label: row.label,
      spaceSlug: row.spaceSlug,
      spaceTitle: row.spaceTitle,
      spaceLogo: toSpaceLogo(row),
      createdAt: row.createdAt.toISOString(),
      authoredByMember: row.creatorId === personId,
      web3ProposalId: row.web3ProposalId,
      web3SpaceId: row.web3SpaceId,
      leadImage: row.leadImage,
      description: optionalExcerpt(row.description),
      creatorId: row.creatorId,
      creatorName: creatorLabel(
        row.creatorName,
        row.creatorSurname,
        row.creatorNickname,
      ),
      creatorAvatarUrl: row.creatorAvatarUrl,
      creatorAbout: optionalExcerpt(row.creatorDescription),
    })),
  ];
  const extraChainIds = openChainProposalIds(missingProposals).filter(
    (id) => !listedChainIds.includes(id),
  );
  const [
    votedListed,
    closedListed,
    withdrawnListed,
    extraVoted,
    extraClosed,
    extraWithdrawn,
  ] = await Promise.all([
    votedListedPromise,
    closedListedPromise,
    withdrawnListedPromise,
    extraChainIds.length === 0 || shell
      ? Promise.resolve(new Set<number>())
      : readSlice(
          'memberVotes',
          () => proposalIdsAlreadyVoted(person.address, extraChainIds),
          new Set<number>(),
        ),
    extraChainIds.length === 0 || shell
      ? Promise.resolve(new Map<number, ClosedProposalOutcome>())
      : readSlice(
          'proposalExpiry',
          () => readClosedProposals(extraChainIds),
          new Map<number, ClosedProposalOutcome>(),
        ),
    extraChainIds.length === 0 || shell
      ? Promise.resolve(new Set<number>())
      : readSlice(
          'proposalWithdrawn',
          () => proposalIdsWithdrawn(extraChainIds),
          new Set<number>(),
        ),
  ]);
  const votedProposalIds = new Set([...votedListed, ...extraVoted]);
  const closedProposals = new Map([...closedListed, ...extraClosed]);
  const withdrawnProposalIds = new Set([...withdrawnListed, ...extraWithdrawn]);
  const proposalsWithVotes = proposals.map((proposal) => {
    const closed =
      proposal.web3ProposalId != null
        ? closedProposals.get(proposal.web3ProposalId)
        : undefined;
    const withdrawn =
      proposal.web3ProposalId != null &&
      withdrawnProposalIds.has(proposal.web3ProposalId);
    return {
      ...proposal,
      memberHasVoted:
        proposal.web3ProposalId != null &&
        votedProposalIds.has(proposal.web3ProposalId),
      // Withdrawn proposals are gone — do not surface an outcome card either.
      expired: !withdrawn && closed != null,
      withdrawn,
      outcome:
        !withdrawn && closed
          ? {
              passed: closed.passed,
              participation: closed.participation,
              unity: closed.unity,
            }
          : null,
    };
  });
  const settledSlugs = new Set(
    proposalsWithVotes.flatMap((proposal) =>
      proposal.memberHasVoted && !proposal.expired && proposal.slug
        ? [proposal.slug]
        : [],
    ),
  );
  const withdrawnSlugs = new Set(
    proposalsWithVotes.flatMap((proposal) =>
      proposal.withdrawn && proposal.slug ? [proposal.slug] : [],
    ),
  );
  const attention = notificationSlice.items.filter(
    (item) =>
      !(
        item.kind === 'proposal' &&
        Boolean(item.targetSlug) &&
        (settledSlugs.has(item.targetSlug) ||
          withdrawnSlugs.has(item.targetSlug))
      ),
  );
  const listedSignalSlugs = new Set(
    signalSlice.signals.flatMap((signal) => (signal.slug ? [signal.slug] : [])),
  );
  const missingSignalSlugs = attention.flatMap((item) =>
    item.kind === 'signal' &&
    item.targetSlug &&
    !listedSignalSlugs.has(item.targetSlug)
      ? [item.targetSlug]
      : [],
  );
  const missingSignalRows =
    missingSignalSlugs.length === 0
      ? []
      : await db
          .select({
            id: coherences.id,
            slug: coherences.slug,
            roomId: coherences.roomId,
            title: coherences.title,
            type: coherences.type,
            priority: coherences.priority,
            dueAt: coherences.dueAt,
            createdAt: coherences.createdAt,
            progressStatus: coherences.progressStatus,
            assigneeIds: coherences.assigneeIds,
            description: coherences.description,
            tags: coherences.tags,
            creatorId: coherences.creatorId,
            creatorName: people.name,
            creatorSurname: people.surname,
            creatorNickname: people.nickname,
            creatorAvatarUrl: people.avatarUrl,
            creatorAddress: people.address,
            creatorDescription: people.description,
            spaceSlug: spaces.slug,
            spaceTitle: spaces.title,
            logoUrl: spaces.logoUrl,
            ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
            ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
          })
          .from(coherences)
          .innerJoin(spaces, eq(coherences.spaceId, spaces.id))
          .leftJoin(people, eq(coherences.creatorId, people.id))
          .where(inArray(coherences.slug, missingSignalSlugs));
  const missingSignals = missingSignalRows.flatMap((row) => {
    if (!row.spaceSlug) return [];
    return [
      {
        id: row.id,
        slug: row.slug,
        roomId: row.roomId,
        title: row.title,
        type:
          memberHomeSignalCategory(row.type, ...stringTags(row.tags)) ??
          row.type,
        priority: row.priority,
        dueAt: row.dueAt?.toISOString() ?? null,
        createdAt: row.createdAt?.toISOString() ?? null,
        progressStatus: row.progressStatus,
        spaceSlug: row.spaceSlug,
        spaceTitle: row.spaceTitle,
        spaceLogo: toSpaceLogo(row),
        assignedToMember: (row.assigneeIds ?? []).includes(personId),
        description: optionalExcerpt(row.description),
        creatorId: row.creatorId,
        creatorName: creatorLabel(
          row.creatorName,
          row.creatorSurname,
          row.creatorNickname,
        ),
        creatorAvatarUrl: row.creatorAvatarUrl,
        creatorAbout: optionalExcerpt(row.creatorDescription),
      },
    ];
  });
  const signals = [...signalSlice.signals, ...missingSignals];
  const extraCreators = [...missingSignalRows, ...missingProposals].flatMap(
    (row) => {
      if (row.creatorId == null || seenSliceCreators.has(row.creatorId)) {
        return [];
      }
      seenSliceCreators.add(row.creatorId);
      if (sharedPeople.peers[row.creatorId]?.length || !row.creatorAddress) {
        return [];
      }
      return [{ id: row.creatorId, address: row.creatorAddress }];
    },
  );
  const [outsidePeers, extraOutsidePeers] = await Promise.all([
    outsidePeersPromise,
    extraCreators.length === 0 || shell
      ? Promise.resolve({} as Record<number, string[]>)
      : readSlice(
          'creatorPeers',
          () => loadOutsideCreatorPeers(extraCreators, personId, { db }),
          {} as Record<number, string[]>,
        ),
  ]);
  const creatorPeers = {
    ...sharedPeople.peers,
    ...outsidePeers,
    ...extraOutsidePeers,
  };
  const withPeers = <T extends { creatorId: number | null }>(item: T) => {
    const names =
      item.creatorId == null ? undefined : creatorPeers[item.creatorId];
    return names && names.length > 0 ? { ...item, creatorWith: names } : item;
  };

  return {
    person: {
      id: person.id,
      slug: person.slug,
      name: person.name,
      surname: person.surname,
      nickname: person.nickname,
      avatarUrl: person.avatarUrl,
      description: person.description,
      address: person.address,
      preferredCurrency: person.preferredCurrency,
      primaryOrientation: orientation,
      location: person.location,
    },
    networkHorizon,
    networkSignals,
    counts: {
      spaces: spaceRows.length,
      openProposals: proposalSlice.openProposals,
      signals: signalSlice.count,
      connections: sharedPeople.count,
      notifications: attention.length,
      capitalAsks: Number(capitalAskCount) || 0,
    },
    guidance: {
      narrative: buildMemberGuidance({
        firstName,
        orientation,
        attention: guidanceAttention(attention[0], {
          signals,
          proposals: proposalsWithVotes,
        }),
        spaceCount: spaceRows.length,
      }),
    },
    attention,
    // Full membership for the home spaces rail (not capped by listLimit).
    spaces: spaceRows.map((space) => ({
      ...space,
      description: excerpt(space.description, 120),
    })),

    proposals: proposalsWithVotes.map(withPeers),
    signals: signals.map(withPeers),
    notifications: attention,
    connections: sharedPeople.connections,
    wallet: {
      address: person.address,
      preferredCurrency: person.preferredCurrency,
    },
    chatSpaceSlug: spaceRows[0]?.slug ?? null,
    expiringSpaces,
    invites,
    movement,
    ...(shell ? { partial: true as const } : {}),
  };
}

export async function listNetworkCapitalAsks(
  { limit = 24 }: { limit?: number },
  { db, authToken }: DbConfig & { authToken?: string },
): Promise<{ asks: NetworkCapitalAsk[]; complete: boolean }> {
  const { rows, complete } = await walkAccessibleCapitalAsks({
    limit,
    loadPage: async (cursor: CapitalAskCursor | null) => {
      const visible = and(
        eq(documents.label, 'Investment'),
        inArray(documents.state, ['proposal', 'agreement']),
        eq(spaces.isArchived, false),
        cursor
          ? or(
              lt(documents.createdAt, cursor.createdAt),
              and(
                eq(documents.createdAt, cursor.createdAt),
                lt(documents.id, cursor.id),
              ),
            )
          : undefined,
      );
      return db
        .select({
          id: documents.id,
          slug: documents.slug,
          title: documents.title,
          description: documents.description,
          state: documents.state,
          createdAt: documents.createdAt,
          spaceId: spaces.id,
          web3SpaceId: spaces.web3SpaceId,
          spaceSlug: spaces.slug,
          spaceTitle: spaces.title,
        })
        .from(documents)
        .innerJoin(spaces, eq(documents.spaceId, spaces.id))
        .where(visible)
        .orderBy(desc(documents.createdAt), desc(documents.id))
        .limit(CAPITAL_ASK_PAGE_SIZE);
    },
    canAccessSpace: async (row) => {
      const gate = await checkSpaceAccessForSpace(
        { id: row.spaceId, web3SpaceId: row.web3SpaceId },
        authToken,
      );
      return gate.hasAccess;
    },
  });

  return {
    complete,
    asks: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title?.trim() || 'Untitled ask',
      excerpt: excerpt(row.description),
      state: row.state,
      spaceSlug: row.spaceSlug,
      spaceTitle: row.spaceTitle,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
