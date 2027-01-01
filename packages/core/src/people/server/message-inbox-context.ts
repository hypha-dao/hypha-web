import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import {
  coherences,
  deals,
  documents,
  spaceContextSections,
  spaceQuests,
  spaces,
} from '@hypha-platform/storage-postgres';

import { web3Client } from '../../common/server/web3-rpc/client';
import type { DbConfig } from '../../common/server/types';
import { proposalIdsWithdrawn } from '../../governance/server/proposal-ids-withdrawn';
import { sectionTitleFromRow } from '../../space-context/server/map-row';
import { getMemberSpaces } from '../../space/client/web3/dao-space-factory/get-member-spaces';
import {
  labelInboxSpaces,
  type MessageInboxSpaceLabel,
  type MessageInboxSpaceNode,
} from './message-inbox-labels';

export {
  labelInboxSpaces,
  type MessageInboxSpaceLabel,
  type MessageInboxSpaceNode,
} from './message-inbox-labels';

export type MessageInboxSignalLabel = {
  roomId: string;
  title: string;
  type: string;
  slug: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  /** Space mark for Messages — kept on the label so the row does not depend on a separate spaces join. */
  logoUrl: string | null;
  /** True when this member is an assignee and signal messages notify them. */
  notified: boolean;
};

export type MessageInboxProposalLabel = {
  roomId: string;
  title: string;
  slug: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl: string | null;
};

/** Context section (Mission, Vision, …) whose discussion room exists. */
export type MessageInboxContextSectionLabel = {
  roomId: string;
  sectionKey: string;
  title: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl: string | null;
};

/** Pipeline item whose discussion room exists. */
export type MessageInboxPipelineLabel = {
  roomId: string;
  title: string;
  dealId: number;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl: string | null;
};

/** Quest channel opened when the Quest proposal passed. */
export type MessageInboxQuestLabel = {
  roomId: string;
  title: string;
  slug: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl: string | null;
};

export type MessageInboxContext = {
  spaces: MessageInboxSpaceLabel[];
  signals: MessageInboxSignalLabel[];
  proposals: MessageInboxProposalLabel[];
  contexts: MessageInboxContextSectionLabel[];
  quests: MessageInboxQuestLabel[];
  pipelines: MessageInboxPipelineLabel[];
  /**
   * Space mark keyed by the room id the caller asked about, including rooms a
   * label missed. Held to the same proof as `roomSpaces`.
   */
  roomLogos: Record<string, string>;
  /**
   * The space that owns a room, keyed by the room id the caller asked about.
   * Names the space of a room no label above covers (an archived signal, or a
   * room in a space the membership lookup missed). It adds no row to Messages.
   *
   * A room id is not a secret a former member forgets, so an entry is only
   * here when the caller is proven to be allowed the name: see
   * `MessageInboxRoomSpaceAccess`. Anything unproven is left out.
   */
  roomSpaces: Record<string, MessageInboxRoomSpace>;
};

/** The space a joined room belongs to: enough to name it and to open it. */
export type MessageInboxRoomSpace = {
  slug: string;
  title: string;
  logoUrl: string | null;
};

/**
 * How the caller is proven to be allowed what lies outside the spaces they
 * are a member of. The lookup holds no caller and no Matrix session, so
 * whoever calls it brings these (`roomSpaceAccessFor`). Without them nothing
 * outside the caller's own member spaces is returned.
 *
 * It covers everything this lookup would otherwise hand out on the strength
 * of a room id or an assignment alone: `roomSpaces`, `roomLogos`, the signals
 * and deals found by room id, and the signals assigned to the caller in a
 * space they are not a member of. Each is returned when one of these holds:
 *  (a) the caller is a member of the space (the chain membership read here);
 *  (b) the space's own settings allow it: `listed` for its name and mark,
 *      `readable` for a signal in it. Never for a deal: Pipeline is for the
 *      space's own people, however open the space is;
 *  (c) the caller is, right now, in the room the owner row names.
 * A check that fails or times out proves nothing: the entry is left out.
 */
export type MessageInboxRoomSpaceAccess = {
  /**
   * Of these spaces, the ones the caller may see named (`listed`) and the
   * ones whose content the caller may read (`readable`). Asked at most once,
   * with every space still unproven, so the reads behind it are batched.
   */
  visibleSpaceIds(spaces: readonly MessageInboxSpaceNode[]): Promise<{
    listed: ReadonlySet<number>;
    readable: ReadonlySet<number>;
  }>;
  /**
   * Rooms the caller's own Matrix session is in. Asked at most once, and only
   * while something is still unproven.
   */
  joinedRoomIds(): Promise<Iterable<string>>;
  /**
   * The rooms were read already, so asking costs nothing: they are then
   * asked before the visibility rule, which reads the chain.
   */
  joinedRoomsKnown?: boolean;
  /**
   * False for a space the caller's app was not given. For `roomSpaces` and
   * `roomLogos`, membership and being in the room then prove nothing; only
   * (b) may name it. Absent: every space is the caller's to see. The channel
   * labels are not held to it here: the Messages tools drop the chats of a
   * space the app was not given themselves, and need the label to know which.
   */
  isSpaceChosen?(spaceId: number): boolean;
};

const SIGNAL_LABEL_LIMIT = 400;
const PROPOSAL_LABEL_LIMIT = 400;
const CONTEXT_LABEL_LIMIT = 400;
const QUEST_LABEL_LIMIT = 400;
const PIPELINE_LABEL_LIMIT = 400;
/** Every signal that emails or pushes this member. Do not drop one of these. */
const NOTIFIED_SIGNAL_LIMIT = 1000;
/** Joined Matrix room ids the client asks to label (logo + context link). */
const JOINED_ROOM_LABEL_LIMIT = 500;
const MEMBER_SPACES_TIMEOUT_MS = 8_000;
/** Each proof of access; a slow one must not hold the labels back. */
const ROOM_SPACE_CHECK_TIMEOUT_MS = 5_000;

function uniqueRoomIds(ids: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const id = raw?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= JOINED_ROOM_LABEL_LIMIT) break;
  }
  return out;
}

type SpaceRow = {
  id: number;
  slug: string | null;
  title: string | null;
  parentId: number | null;
  chatRoomId: string | null;
  logoUrl: string | null;
  ecosystemLogoUrlLight: string | null;
  ecosystemLogoUrlDark: string | null;
  web3SpaceId: number | null;
};

/** Same mark order as the home rails: space logo, then ecosystem light/dark. */
function spaceMarkUrl(space: {
  logoUrl?: string | null;
  ecosystemLogoUrlLight?: string | null;
  ecosystemLogoUrlDark?: string | null;
}): string | null {
  for (const candidate of [
    space.logoUrl,
    space.ecosystemLogoUrlLight,
    space.ecosystemLogoUrlDark,
  ]) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

const spaceMarkColumns = {
  id: spaces.id,
  slug: spaces.slug,
  title: spaces.title,
  parentId: spaces.parentId,
  chatRoomId: spaces.chatRoomId,
  logoUrl: spaces.logoUrl,
  ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
  ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
  web3SpaceId: spaces.web3SpaceId,
} as const;

type SignalRow = {
  roomId: string | null;
  title: string;
  type: string;
  slug: string | null;
  spaceId: number | null;
  assigneeIds: number[] | null;
};

function toNode(space: SpaceRow): MessageInboxSpaceNode | null {
  const slug = space.slug?.trim();
  const title = space.title?.trim();
  if (!slug || !title) return null;
  return {
    id: space.id,
    slug,
    title,
    parentId: space.parentId,
    chatRoomId: space.chatRoomId?.trim() || null,
    logoUrl: spaceMarkUrl(space),
    web3SpaceId: space.web3SpaceId ?? null,
  };
}

function walletAddress(
  address: string | null | undefined,
): `0x${string}` | null {
  const value = address?.trim();
  if (!value || !/^0x[0-9a-fA-F]{40}$/.test(value)) return null;
  return value as `0x${string}`;
}

function assigneeIncludes(ids: unknown, memberId: number): boolean {
  if (!Array.isArray(ids)) return false;
  return ids.some((id) => Number(id) === memberId);
}

async function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  what = 'member spaces',
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * On-chain spaces for this wallet. Postgres `memberships` is not the live
 * roster. A failed read means we cannot prove membership, so the caller
 * gets no spaces rather than every joined room.
 */
async function chainMemberSpaceRows(
  address: string | null | undefined,
  db: DbConfig['db'],
): Promise<SpaceRow[]> {
  const wallet = walletAddress(address);
  if (!wallet) return [];
  const web3SpaceIds = (await withTimeout(
    web3Client.readContract(getMemberSpaces({ memberAddress: wallet })),
    MEMBER_SPACES_TIMEOUT_MS,
  )) as readonly bigint[];
  const ids = [
    ...new Set(
      web3SpaceIds
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ];
  if (ids.length === 0) return [];
  return db
    .select(spaceMarkColumns)
    .from(spaces)
    .where(and(inArray(spaces.web3SpaceId, ids), eq(spaces.isArchived, false)));
}

const signalColumns = {
  roomId: coherences.roomId,
  title: coherences.title,
  type: coherences.type,
  slug: coherences.slug,
  spaceId: coherences.spaceId,
  assigneeIds: coherences.assigneeIds,
};

function openSignalFilter() {
  return and(
    isNotNull(coherences.roomId),
    or(eq(coherences.archived, false), isNull(coherences.archived)),
  );
}

/**
 * Names for rooms the member already belongs to. Read-only: it does not
 * create or retarget any Matrix room.
 *
 * Spaces are the ones this wallet is a member of. Signals are the open ones
 * in those spaces, so a team thread can be named. Proposals are the open
 * votes in those spaces that have not been withdrawn — a withdrawn proposal
 * room stays out of Messages even when it still has comments. Contexts are
 * the section rooms
 * in those spaces; Messages lists one only after someone has written in it.
 * Joining a room is not enough.
 *
 * Outside those spaces nothing is returned on the strength of a room id or
 * an assignment alone: a signal assigned to this member elsewhere, a signal
 * or a deal found by a room id that was asked, and the space and mark of
 * such a room each need proof (`MessageInboxRoomSpaceAccess`).
 */
export async function getMessageInboxContext(
  {
    memberId,
    walletAddress: address,
    joinedRoomIds,
    strictMemberSpaces,
    roomSpaceAccess,
  }: {
    memberId: number;
    walletAddress?: string | null;
    /**
     * Matrix rooms already on the member's Messages list. Labels for these
     * are filled in even when they fall outside the recent-signal window, so
     * the row keeps its space logo and context link.
     */
    joinedRoomIds?: readonly string[] | null;
    /**
     * When true, a failed or timed-out chain membership lookup throws
     * instead of returning no spaces. The Messages UI keeps the fallback
     * (empty spaces) so the page still loads Direct chats. MCP callers
     * opt in so a lookup failure is not an empty inbox.
     */
    strictMemberSpaces?: boolean;
    /**
     * Proofs for what lies outside the caller's own member spaces. Absent:
     * nothing outside them is returned.
     */
    roomSpaceAccess?: MessageInboxRoomSpaceAccess;
  },
  { db }: DbConfig,
): Promise<MessageInboxContext> {
  const roomsToLabel = uniqueRoomIds(joinedRoomIds);
  const [memberSpaceRows, notifiedRows] = await Promise.all([
    chainMemberSpaceRows(address, db).catch((error) => {
      console.error(
        '[message-inbox-context] member spaces unavailable',
        error instanceof Error ? error.message : 'unknown',
      );
      if (strictMemberSpaces) throw error;
      return [] as SpaceRow[];
    }),
    db
      .select(signalColumns)
      .from(coherences)
      .where(
        and(
          openSignalFilter(),
          sql`${coherences.assigneeIds} @> ${JSON.stringify([
            memberId,
          ])}::jsonb`,
        ),
      )
      .orderBy(desc(coherences.updatedAt))
      .limit(NOTIFIED_SIGNAL_LIMIT),
  ]);

  const nodes = new Map<number, MessageInboxSpaceNode>();
  const memberIds = new Set<number>();
  for (const space of memberSpaceRows) {
    const node = toNode(space);
    if (!node) continue;
    nodes.set(node.id, node);
    memberIds.add(node.id);
  }

  const signalRows = new Map<string, SignalRow>();
  for (const row of notifiedRows) {
    const roomId = row.roomId?.trim();
    if (roomId) signalRows.set(roomId, row);
  }

  const extraSpaceIds = new Set<number>();
  for (const row of signalRows.values()) {
    if (row.spaceId != null && !nodes.has(row.spaceId)) {
      extraSpaceIds.add(row.spaceId);
    }
  }
  if (extraSpaceIds.size > 0) {
    const extras = await db
      .select(spaceMarkColumns)
      .from(spaces)
      .where(inArray(spaces.id, [...extraSpaceIds]));
    for (const space of extras) {
      const node = toNode(space);
      if (node && !nodes.has(node.id)) nodes.set(node.id, node);
    }
  }

  let pending = [...nodes.values()].flatMap((node) =>
    node.parentId != null && !nodes.has(node.parentId) ? [node.parentId] : [],
  );
  for (let hop = 0; hop < 8 && pending.length > 0; hop += 1) {
    const rows = await db
      .select(spaceMarkColumns)
      .from(spaces)
      .where(inArray(spaces.id, pending));
    pending = [];
    for (const row of rows) {
      const node = toNode(row);
      if (!node || nodes.has(node.id)) continue;
      nodes.set(node.id, node);
      if (node.parentId != null && !nodes.has(node.parentId)) {
        pending.push(node.parentId);
      }
    }
  }

  const labeled = labelInboxSpaces([...nodes.values()]);
  const memberSpaces = labeled.filter((space) => memberIds.has(space.id));
  const spaceIds = memberSpaces.map((space) => space.id);
  if (spaceIds.length > 0 && signalRows.size < SIGNAL_LABEL_LIMIT) {
    const more = await db
      .select(signalColumns)
      .from(coherences)
      .where(and(openSignalFilter(), inArray(coherences.spaceId, spaceIds)))
      .orderBy(desc(coherences.updatedAt))
      .limit(SIGNAL_LABEL_LIMIT);
    for (const row of more) {
      const roomId = row.roomId?.trim();
      if (!roomId || signalRows.has(roomId)) continue;
      if (signalRows.size >= SIGNAL_LABEL_LIMIT) break;
      signalRows.set(roomId, row);
    }
  }

  const byId = new Map(labeled.map((space) => [space.id, space]));
  const proposalRows =
    spaceIds.length === 0
      ? []
      : await db
          .select({
            chatRoomId: documents.chatRoomId,
            title: documents.title,
            slug: documents.slug,
            spaceId: documents.spaceId,
            web3ProposalId: documents.web3ProposalId,
          })
          .from(documents)
          .where(
            and(
              eq(documents.state, 'proposal'),
              isNotNull(documents.chatRoomId),
              inArray(documents.spaceId, spaceIds),
            ),
          )
          .orderBy(desc(documents.updatedAt))
          .limit(PROPOSAL_LABEL_LIMIT);

  const withdrawnProposalIds = await proposalIdsWithdrawn(
    proposalRows.flatMap((row) =>
      row.web3ProposalId != null ? [row.web3ProposalId] : [],
    ),
  ).catch((error) => {
    console.error(
      '[message-inbox-context] withdrawn proposals unavailable',
      error instanceof Error ? error.message : 'unknown',
    );
    return new Set<number>();
  });

  const seenProposalRooms = new Set<string>();
  const proposals = proposalRows.flatMap((row) => {
    const roomId = row.chatRoomId?.trim();
    const slug = row.slug?.trim();
    const title = row.title?.trim();
    const space = row.spaceId == null ? null : byId.get(row.spaceId);
    if (
      !roomId ||
      !slug ||
      !title ||
      !space ||
      seenProposalRooms.has(roomId) ||
      (row.web3ProposalId != null &&
        withdrawnProposalIds.has(row.web3ProposalId))
    ) {
      return [];
    }
    seenProposalRooms.add(roomId);
    return [
      {
        roomId,
        title,
        slug,
        spaceSlug: space.slug,
        spaceTitle: space.title,
        rootSlug: space.rootSlug,
        rootTitle: space.rootTitle,
        logoUrl: space.logoUrl?.trim() || null,
      },
    ];
  });

  const contextRows =
    spaceIds.length === 0
      ? []
      : await db
          .select({
            chatRoomId: spaceContextSections.chatRoomId,
            sectionKey: spaceContextSections.sectionKey,
            title: spaceContextSections.title,
            spaceId: spaceContextSections.spaceId,
          })
          .from(spaceContextSections)
          .where(
            and(
              isNotNull(spaceContextSections.chatRoomId),
              isNull(spaceContextSections.removedAt),
              inArray(spaceContextSections.spaceId, spaceIds),
            ),
          )
          .orderBy(desc(spaceContextSections.updatedAt))
          .limit(CONTEXT_LABEL_LIMIT);

  const seenContextRooms = new Set<string>();
  const contexts = contextRows.flatMap((row) => {
    const roomId = row.chatRoomId?.trim();
    const sectionKey = row.sectionKey?.trim();
    const space = byId.get(row.spaceId);
    if (!roomId || !sectionKey || !space || seenContextRooms.has(roomId)) {
      return [];
    }
    seenContextRooms.add(roomId);
    return [
      {
        roomId,
        sectionKey,
        title: sectionTitleFromRow(row),
        spaceSlug: space.slug,
        spaceTitle: space.title,
        rootSlug: space.rootSlug,
        rootTitle: space.rootTitle,
        logoUrl: space.logoUrl?.trim() || null,
      },
    ];
  });

  const questRows =
    spaceIds.length === 0
      ? []
      : await db
          .select({
            chatRoomId: spaceQuests.chatRoomId,
            name: spaceQuests.name,
            slug: spaceQuests.slug,
            spaceId: spaceQuests.spaceId,
          })
          .from(spaceQuests)
          .where(
            and(
              isNotNull(spaceQuests.chatRoomId),
              inArray(spaceQuests.spaceId, spaceIds),
            ),
          )
          .orderBy(desc(spaceQuests.updatedAt))
          .limit(QUEST_LABEL_LIMIT);

  const seenQuestRooms = new Set<string>();
  const quests = questRows.flatMap((row) => {
    const roomId = row.chatRoomId?.trim();
    const slug = row.slug?.trim();
    const title = row.name?.trim();
    const space = byId.get(row.spaceId);
    if (
      !roomId ||
      roomId.startsWith('provisioning:') ||
      !slug ||
      !title ||
      !space ||
      seenQuestRooms.has(roomId)
    ) {
      return [];
    }
    seenQuestRooms.add(roomId);
    return [
      {
        roomId,
        title,
        slug,
        spaceSlug: space.slug,
        spaceTitle: space.title,
        rootSlug: space.rootSlug,
        rootTitle: space.rootTitle,
        logoUrl: space.logoUrl?.trim() || null,
      },
    ];
  });

  // A signal in a member space is the caller's. One assigned to them in
  // another space waits for proof below: the assignment outlives a membership.
  const signalLabel = (row: SignalRow): MessageInboxSignalLabel | null => {
    const roomId = row.roomId?.trim();
    const slug = row.slug?.trim();
    const title = row.title?.trim();
    const space = row.spaceId == null ? null : byId.get(row.spaceId);
    if (!roomId || !slug || !title || !space) return null;
    return {
      roomId,
      title,
      type: row.type?.trim() || 'Signal',
      slug,
      spaceSlug: space.slug,
      spaceTitle: space.title,
      rootSlug: space.rootSlug,
      rootTitle: space.rootTitle,
      logoUrl: space.logoUrl?.trim() || null,
      notified: assigneeIncludes(row.assigneeIds, memberId),
    };
  };
  const signals: MessageInboxSignalLabel[] = [];
  const claimedSignals: SignalRow[] = [];
  for (const row of signalRows.values()) {
    if (row.spaceId != null && memberIds.has(row.spaceId)) {
      const label = signalLabel(row);
      if (label) signals.push(label);
    } else {
      claimedSignals.push(row);
    }
  }

  // Same read policy as the deal routes: assignment alone is not enough once
  // the person has left the space. Keep labels for current members/delegates
  // of the deal's space only.
  const involvedDeals =
    spaceIds.length === 0
      ? []
      : await db
          .select({
            id: deals.id,
            title: deals.title,
            chatRoomId: deals.chatRoomId,
            spaceId: deals.spaceId,
            spaceSlug: spaces.slug,
            spaceTitle: spaces.title,
          })
          .from(deals)
          .innerJoin(spaces, eq(spaces.id, deals.spaceId))
          .where(
            and(
              isNotNull(deals.chatRoomId),
              inArray(deals.spaceId, spaceIds),
              or(
                eq(deals.ownerId, memberId),
                eq(deals.accountManagerId, memberId),
                sql`${deals.teamMemberIds} @> ${JSON.stringify([
                  memberId,
                ])}::jsonb`,
              ),
            ),
          )
          .orderBy(desc(deals.updatedAt))
          .limit(PIPELINE_LABEL_LIMIT);

  const seenPipelineRooms = new Set<string>();
  const pipelines: MessageInboxPipelineLabel[] = involvedDeals.flatMap(
    (row) => {
      const roomId = row.chatRoomId?.trim();
      const title = row.title?.trim();
      const spaceSlug = row.spaceSlug?.trim();
      const spaceTitle = row.spaceTitle?.trim();
      const space = byId.get(row.spaceId);
      if (
        !roomId ||
        !title ||
        !spaceSlug ||
        !spaceTitle ||
        seenPipelineRooms.has(roomId)
      ) {
        return [];
      }
      seenPipelineRooms.add(roomId);
      return [
        {
          roomId,
          title,
          dealId: row.id,
          spaceSlug,
          spaceTitle,
          rootSlug: space?.rootSlug ?? spaceSlug,
          rootTitle: space?.rootTitle ?? spaceTitle,
          logoUrl: space?.logoUrl?.trim() || null,
        },
      ];
    },
  );

  // Rooms the member already joined can sit outside the recent-label window
  // (or miss assignee/membership catch-up). Label those by room id so Messages
  // can show the space mark and open the right context page.
  const labeledRoomIds = new Set<string>([
    ...signalRows.keys(),
    ...proposals.map((row) => row.roomId),
    ...contexts.map((row) => row.roomId),
    ...quests.map((row) => row.roomId),
    ...pipelines.map((row) => row.roomId),
  ]);
  const unlabeledJoined = roomsToLabel.filter((id) => !labeledRoomIds.has(id));
  type DealRow = (typeof involvedDeals)[number];
  const claimedDeals: DealRow[] = [];
  if (unlabeledJoined.length > 0) {
    // The ids come from the caller, so finding a row proves nothing about
    // them: each row found here is a claim, settled with the others below.
    const [joinedSignals, joinedDeals] = await Promise.all([
      db
        .select(signalColumns)
        .from(coherences)
        .where(
          and(openSignalFilter(), inArray(coherences.roomId, unlabeledJoined)),
        ),
      db
        .select({
          id: deals.id,
          title: deals.title,
          chatRoomId: deals.chatRoomId,
          spaceId: deals.spaceId,
          spaceSlug: spaces.slug,
          spaceTitle: spaces.title,
        })
        .from(deals)
        .innerJoin(spaces, eq(spaces.id, deals.spaceId))
        .where(inArray(deals.chatRoomId, unlabeledJoined)),
    ]);

    const missingSpaceIds = new Set<number>();
    for (const row of joinedSignals) {
      if (row.spaceId != null && !byId.has(row.spaceId)) {
        missingSpaceIds.add(row.spaceId);
      }
    }
    for (const row of joinedDeals) {
      if (!byId.has(row.spaceId)) missingSpaceIds.add(row.spaceId);
    }
    if (missingSpaceIds.size > 0) {
      // Walk parents so backfilled deal/signal spaces inherit the ecosystem
      // mark — loading the leaf alone leaves logoUrl null and Messages shows
      // the kind glyph instead of the space icon.
      const seed = new Map<number, MessageInboxSpaceNode>();
      for (const space of byId.values()) {
        seed.set(space.id, {
          id: space.id,
          slug: space.slug,
          title: space.title,
          parentId: space.parentId,
          chatRoomId: space.chatRoomId,
          logoUrl: space.logoUrl,
          web3SpaceId: space.web3SpaceId,
        });
      }
      const extras = await db
        .select(spaceMarkColumns)
        .from(spaces)
        .where(inArray(spaces.id, [...missingSpaceIds]));
      for (const space of extras) {
        const node = toNode(space);
        if (node) seed.set(node.id, node);
      }
      let pendingParents = [...seed.values()].flatMap((node) =>
        node.parentId != null && !seed.has(node.parentId)
          ? [node.parentId]
          : [],
      );
      for (let hop = 0; hop < 8 && pendingParents.length > 0; hop += 1) {
        const rows = await db
          .select(spaceMarkColumns)
          .from(spaces)
          .where(inArray(spaces.id, pendingParents));
        pendingParents = [];
        for (const row of rows) {
          const node = toNode(row);
          if (!node || seed.has(node.id)) continue;
          seed.set(node.id, node);
          if (node.parentId != null && !seed.has(node.parentId)) {
            pendingParents.push(node.parentId);
          }
        }
      }
      for (const space of labelInboxSpaces([...seed.values()])) {
        byId.set(space.id, space);
      }
    }

    claimedSignals.push(...joinedSignals);
    claimedDeals.push(...joinedDeals);
  }

  const { logos: ownerLogos, owners: roomOwners } = await spacesByJoinedRoom(
    db,
    roomsToLabel,
  );

  // Everything outside the caller's own member spaces, settled in one pass:
  // the proofs are shared, so each is asked at most once for the request.
  const signalClaims = claimedSignals.flatMap((row) => {
    const roomId = row.roomId?.trim();
    const space = row.spaceId == null ? null : byId.get(row.spaceId);
    if (!roomId || !space) return [];
    const claim: AccessClaim = { space, roomId, open: 'readable' };
    return [{ row, claim }];
  });
  const dealClaims = claimedDeals.flatMap((row) => {
    const roomId = row.chatRoomId?.trim();
    const space = byId.get(row.spaceId);
    if (!roomId || !space) return [];
    const claim: AccessClaim = { space, roomId, open: null };
    return [{ row, claim }];
  });
  const ownerClaims = [...roomOwners].map(([room, { space, ownerRoomId }]) => {
    const claim: AccessClaim = {
      space,
      roomId: ownerRoomId,
      open: 'listed',
      grantBound: true,
    };
    return { room, space, claim };
  });
  const proven = await proveAccess(
    [
      ...signalClaims.map(({ claim }) => claim),
      ...dealClaims.map(({ claim }) => claim),
      ...ownerClaims.map(({ claim }) => claim),
    ],
    memberIds,
    roomSpaceAccess,
  );

  const signalRooms = new Set(signals.map((row) => row.roomId));
  for (const { row, claim } of signalClaims) {
    if (!proven(claim) || signalRooms.has(claim.roomId)) continue;
    const label = signalLabel(row);
    if (!label) continue;
    signalRooms.add(label.roomId);
    signals.push(label);
  }
  for (const { row, claim } of dealClaims) {
    const title = row.title?.trim();
    const spaceSlug = row.spaceSlug?.trim();
    const spaceTitle = row.spaceTitle?.trim();
    if (
      !proven(claim) ||
      !title ||
      !spaceSlug ||
      !spaceTitle ||
      signalRooms.has(claim.roomId) ||
      seenPipelineRooms.has(claim.roomId)
    ) {
      continue;
    }
    seenPipelineRooms.add(claim.roomId);
    pipelines.push({
      roomId: claim.roomId,
      title,
      dealId: row.id,
      spaceSlug,
      spaceTitle,
      rootSlug: claim.space.rootSlug,
      rootTitle: claim.space.rootTitle,
      logoUrl: claim.space.logoUrl?.trim() || null,
    });
  }

  const roomSpaces: Record<string, MessageInboxRoomSpace> = {};
  const roomLogos: Record<string, string> = {};
  for (const { room, space, claim } of ownerClaims) {
    if (!proven(claim)) continue;
    const logoUrl = space.logoUrl?.trim() || null;
    if (logoUrl) roomLogos[room] = logoUrl;
    const slug = space.slug?.trim();
    const title = space.title?.trim();
    if (slug && title) roomSpaces[room] = { slug, title, logoUrl };
  }

  // Logos resolve from this list. Include every space a label points at, not
  // only memberships — an assignee can see a signal outside a membership.
  const logoSpaceIds = new Set(memberSpaces.map((space) => space.id));
  const spacesForLogos = [...memberSpaces];
  for (const label of [
    ...signals,
    ...proposals,
    ...contexts,
    ...quests,
    ...pipelines,
  ]) {
    const space = spaceBySlugFromLabels(byId, label.spaceSlug);
    if (!space || logoSpaceIds.has(space.id)) continue;
    logoSpaceIds.add(space.id);
    spacesForLogos.push(space);
  }

  // `ownerLogos` is every owner the room ids matched, proven or not. It only
  // fills a mark on a label or a space that is already the caller's to see;
  // it is never returned as it is.
  const spacesWithRoomLogos = spacesForLogos.map((space) => {
    const fromRoom = space.chatRoomId
      ? ownerLogos.get(space.chatRoomId.trim())
      : null;
    const logo = space.logoUrl?.trim() || fromRoom || null;
    if (logo === (space.logoUrl ?? null)) return space;
    return { ...space, logoUrl: logo };
  });

  return {
    spaces: spacesWithRoomLogos,
    signals: withRoomLogo(signals, ownerLogos),
    proposals: withRoomLogo(proposals, ownerLogos),
    contexts: withRoomLogo(contexts, ownerLogos),
    quests: withRoomLogo(quests, ownerLogos),
    pipelines: withRoomLogo(pipelines, ownerLogos),
    roomLogos,
    roomSpaces,
  };
}

/** The space a room's owner row names, and the room id on that row. */
type RoomOwner = { space: MessageInboxSpaceLabel; ownerRoomId: string };

/**
 * One thing the caller would be told about a space they are not known to be
 * a member of, and what may prove it is theirs to know.
 */
type AccessClaim = {
  space: MessageInboxSpaceLabel;
  /** The room on the row that owns it: the one the caller must be in. */
  roomId: string;
  /**
   * What the space's own settings may prove: its name and mark (`listed`),
   * or a signal in it (`readable`). `null`: nothing, as for a deal.
   */
  open: 'listed' | 'readable' | null;
  /** An app that was not given the space proves nothing by membership or room. */
  grantBound?: boolean;
};

/**
 * Settles every claim of the request together, so each proof is asked at
 * most once and only while a claim it could settle is still open. See
 * `MessageInboxRoomSpaceAccess` for the rule. Never throws: a proof that
 * fails settles nothing, and the claim stays refused.
 */
async function proveAccess(
  claims: readonly AccessClaim[],
  memberIds: ReadonlySet<number>,
  access: MessageInboxRoomSpaceAccess | undefined,
): Promise<(claim: AccessClaim) => boolean> {
  const chosen = (claim: AccessClaim) =>
    !claim.grantBound || (access?.isSpaceChosen?.(claim.space.id) ?? true);
  let listed: ReadonlySet<number> = new Set();
  let readable: ReadonlySet<number> = new Set();
  const joined = new Set<string>();
  const proven = (claim: AccessClaim) =>
    (chosen(claim) &&
      (memberIds.has(claim.space.id) || joined.has(claim.roomId))) ||
    (claim.open === 'listed' && listed.has(claim.space.id)) ||
    (claim.open === 'readable' && readable.has(claim.space.id));
  const unproven = () => claims.filter((claim) => !proven(claim));
  const attempt = async <T>(work: () => Promise<T>): Promise<T | null> => {
    try {
      return await withTimeout(
        work(),
        ROOM_SPACE_CHECK_TIMEOUT_MS,
        'room space check',
      );
    } catch (error) {
      console.warn(
        '[message-inbox-context] room space check failed',
        error instanceof Error ? error.message : 'unknown',
      );
      return null;
    }
  };
  // The room the owner row names, not an id that was asked: an id that only
  // shares its local part with that room proves nothing about it.
  const byRoom = async (ask: MessageInboxRoomSpaceAccess) => {
    if (!unproven().some(chosen)) return;
    const answer = await attempt(() => ask.joinedRoomIds());
    for (const id of answer ?? []) {
      if (typeof id === 'string' && id.trim()) joined.add(id.trim());
    }
  };
  const byVisibility = async (ask: MessageInboxRoomSpaceAccess) => {
    const spaces = new Map(
      unproven()
        .filter((claim) => claim.open !== null)
        .map(({ space }) => [space.id, space]),
    );
    if (spaces.size === 0) return;
    const answer = await attempt(() =>
      ask.visibleSpaceIds([...spaces.values()]),
    );
    if (!answer) return;
    const asked = (ids: Iterable<number>) =>
      new Set([...ids].filter((id) => spaces.has(id)));
    listed = asked(answer.listed);
    readable = asked(answer.readable);
  };
  if (access) {
    if (access.joinedRoomsKnown) {
      await byRoom(access);
      await byVisibility(access);
    } else {
      await byVisibility(access);
      await byRoom(access);
    }
  }
  return proven;
}

/**
 * The space of each joined room, looked up on the row that owns the room
 * (deal, signal, proposal, section, quest, or the space itself) and walked
 * up to the ecosystem logo. Channel labels can miss this; the avatar and the
 * space name cannot.
 *
 * `logos` is the mark of every owner found, by room id. `owners` is the
 * space itself, keyed only by the ids that were asked. Neither is proven to
 * be the caller's to know: the caller of this function decides that
 * (`proveAccess`), and returns `logos` to nobody.
 */
function roomLocalpart(roomId: string): string {
  const colon = roomId.indexOf(':');
  return colon === -1 ? roomId : roomId.slice(0, colon);
}

async function spacesByJoinedRoom(
  db: DbConfig['db'],
  roomIds: readonly string[],
): Promise<{ logos: Map<string, string>; owners: Map<string, RoomOwner> }> {
  const nothing = () => ({
    logos: new Map<string, string>(),
    owners: new Map<string, RoomOwner>(),
  });
  if (roomIds.length === 0) return nothing();
  const ids = [...roomIds];
  const locals = [
    ...new Set(
      ids.map((id) => roomLocalpart(id)).filter((id) => id.length > 1),
    ),
  ];
  const sameRoom = (column: Parameters<typeof inArray>[0]) =>
    or(
      inArray(column, ids),
      sql`split_part(btrim(${column}), ':', 1) in (${sql.join(
        locals.map((local) => sql`${local}`),
        sql`, `,
      )})`,
    );
  const [
    signalHits,
    dealHits,
    proposalHits,
    sectionHits,
    questHits,
    spaceHits,
  ] = await Promise.all([
    db
      .select({ roomId: coherences.roomId, spaceId: coherences.spaceId })
      .from(coherences)
      .where(sameRoom(coherences.roomId)),
    db
      .select({ roomId: deals.chatRoomId, spaceId: deals.spaceId })
      .from(deals)
      .where(sameRoom(deals.chatRoomId)),
    db
      .select({ roomId: documents.chatRoomId, spaceId: documents.spaceId })
      .from(documents)
      .where(sameRoom(documents.chatRoomId)),
    db
      .select({
        roomId: spaceContextSections.chatRoomId,
        spaceId: spaceContextSections.spaceId,
      })
      .from(spaceContextSections)
      .where(sameRoom(spaceContextSections.chatRoomId)),
    db
      .select({
        roomId: spaceQuests.chatRoomId,
        spaceId: spaceQuests.spaceId,
      })
      .from(spaceQuests)
      .where(sameRoom(spaceQuests.chatRoomId)),
    db
      .select({ roomId: spaces.chatRoomId, spaceId: spaces.id })
      .from(spaces)
      .where(sameRoom(spaces.chatRoomId)),
  ]);

  const askedByLocal = new Map<string, string[]>();
  for (const id of ids) {
    const local = roomLocalpart(id);
    const list = askedByLocal.get(local) ?? [];
    list.push(id);
    askedByLocal.set(local, list);
  }
  const roomToSpace = new Map<string, number>();
  /** Per asked id: the first owner row found, an exact room id before a local-part match. */
  const askedOwner = new Map<
    string,
    { spaceId: number; ownerRoomId: string }
  >();
  const remember = (roomId: string | null, spaceId: number | null) => {
    const room = roomId?.trim();
    if (!room || spaceId == null) return;
    const local = roomLocalpart(room);
    const asked = askedByLocal.get(local) ?? [];
    const keys = new Set<string>([room, local, ...asked]);
    for (const key of keys) {
      if (!key || roomToSpace.has(key)) continue;
      roomToSpace.set(key, spaceId);
    }
    for (const id of asked) {
      const known = askedOwner.get(id);
      if (!known || (known.ownerRoomId !== id && room === id)) {
        askedOwner.set(id, { spaceId, ownerRoomId: room });
      }
    }
  };
  for (const row of signalHits) remember(row.roomId, row.spaceId);
  for (const row of dealHits) remember(row.roomId, row.spaceId);
  for (const row of proposalHits) remember(row.roomId, row.spaceId);
  for (const row of sectionHits) remember(row.roomId, row.spaceId);
  for (const row of questHits) remember(row.roomId, row.spaceId);
  for (const row of spaceHits) remember(row.roomId, row.spaceId);
  if (roomToSpace.size === 0) return nothing();

  const seed = new Map<number, MessageInboxSpaceNode>();
  let pending = [...new Set(roomToSpace.values())];
  for (let hop = 0; hop < 8 && pending.length > 0; hop += 1) {
    const rows = await db
      .select(spaceMarkColumns)
      .from(spaces)
      .where(inArray(spaces.id, pending));
    pending = [];
    for (const row of rows) {
      const node = toNode(row);
      if (!node || seed.has(node.id)) continue;
      seed.set(node.id, node);
      if (node.parentId != null && !seed.has(node.parentId)) {
        pending.push(node.parentId);
      }
    }
  }
  const labeled = new Map(
    labelInboxSpaces([...seed.values()]).map((space) => [space.id, space]),
  );
  const logos = new Map<string, string>();
  for (const [room, spaceId] of roomToSpace) {
    const logo = labeled.get(spaceId)?.logoUrl?.trim();
    if (logo) logos.set(room, logo);
  }
  const owners = new Map<string, RoomOwner>();
  for (const [room, { spaceId, ownerRoomId }] of askedOwner) {
    const space = labeled.get(spaceId);
    if (space) owners.set(room, { space, ownerRoomId });
  }
  return { logos, owners };
}

function withRoomLogo<T extends { roomId: string; logoUrl: string | null }>(
  rows: T[],
  logos: ReadonlyMap<string, string>,
): T[] {
  return rows.map((row) => {
    const logo = row.logoUrl?.trim() || logos.get(row.roomId.trim()) || null;
    if (logo === (row.logoUrl ?? null)) return row;
    return { ...row, logoUrl: logo };
  });
}

function spaceBySlugFromLabels(
  byId: Map<number, MessageInboxSpaceLabel>,
  slug: string | null | undefined,
): MessageInboxSpaceLabel | null {
  const key = slug?.trim().toLowerCase();
  if (!key) return null;
  for (const space of byId.values()) {
    if (space.slug.trim().toLowerCase() === key) return space;
  }
  return null;
}
