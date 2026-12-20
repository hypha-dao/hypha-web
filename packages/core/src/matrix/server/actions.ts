'use server';

/**
 * Server actions for Matrix user link management.
 * These actions must only be called from pre-authenticated API routes
 * that have already verified the auth token (e.g., via PrivyClient).
 * The authToken parameter serves as a guard to ensure callers are
 * authentication-aware, not as a verification mechanism.
 */

import { db } from '@hypha-platform/storage-postgres';
import {
  CreateMatrixUserLinkInput,
  GetAdminUserNameActionInput,
  GetMatrixUserLinkActionInput,
  UpdateEncryptedAccessTokenInput,
} from '../types';
import { createMatrixUserLink, updateMatrixUserLink } from './mutations';
import {
  findAdminUserName,
  findLinkByPrivyUserId,
  findMatrixUserIdsByPersonIds,
  findMatrixUserIdsByPrivyUserIds,
  findBoundChatRoomIdsAmong,
  isRoomBoundToSpaceOrSignal,
} from './queries';
import { getLinkByMatrixUserId } from './web3/get-link-by-matrix-user-id';
import { getLinkByPrivyUserId } from './web3/get-link-by-privy-user-id';
import {
  matrixEnvironmentFallbackOrder,
  preferredMatrixEnvironment,
} from './matrix-environment';
import { HYPHA_ROOM_TYPES } from '../room-types';
import {
  GROUP_ROOM_ARCHIVED_STATE,
  GROUP_ROOM_CREATOR_STATE,
  groupRoomCreatorUserId,
  isGroupRoomArchivedContent,
  isPeopleGroupRoomType,
  normalizeGroupRoomName,
} from '../group-room';
import { countHumanMatrixMembers } from '../matrix-member-display';
import { Environment } from '../../coherence/types';
import { verifyPrivyAuthToken } from '../../common/server/verify-privy-auth-token';
import type { Person } from '../../people/types';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';
import { authorizeSpacePanelInteraction } from '../../space/server/authorize-space-panel-interaction';
import { findSpaceById, findSpaceBySlug } from '../../space/server/queries';
import {
  ECOSYSTEM_ROOM_ALIAS_PREFIX,
  NETWORK_ROOM_ALIAS_LOCALPART,
  PUBLIC_ROOM_ALIAS_PREFIX,
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixAliasLocalpart,
  matrixGetJoinedRoomMembers,
  matrixGetPowerLevels,
  matrixGetRoomType,
  matrixGetStateEvent,
  matrixSendStateEvent,
} from './matrix-http-client';
import {
  createBotOwnedRoom,
  ensureAliasedChatRoom,
  ensureDirectPairRoom,
  joinMatrixUserToRoom,
} from './room-membership';
import {
  checkEcosystemMembership,
  decideRoomAdditions,
  decideRoomJoin,
  readRoomSnapshot,
} from './room-access';
import { findPeopleByMatrixUserIds, findProposalOwner } from './room-records';
import { resolvePersonMatrixUserId } from './person-matrix-user-id';

export async function createMatrixUserLinkAction(
  data: CreateMatrixUserLinkInput,
  { authToken }: { authToken?: string },
) {
  if (!authToken) {
    throw new Error('authToken is required to create Matrix user link');
  }
  return await createMatrixUserLink({ ...data }, { db });
}

export async function updateEncryptedAccessTokenAction(
  data: UpdateEncryptedAccessTokenInput,
  { authToken }: { authToken?: string },
) {
  if (!authToken) {
    throw new Error(
      'authToken is required to update Matrix user link encrypted access token',
    );
  }
  return await updateMatrixUserLink(data, { db });
}

export async function getMatrixUserLinkAction(
  data: GetMatrixUserLinkActionInput,
  { authToken }: { authToken?: string },
) {
  if (!authToken) {
    throw new Error('authToken is required to get Matrix user link');
  }
  return await findLinkByPrivyUserId(data, { db });
}

export async function getAdminUserNameAction(
  data: GetAdminUserNameActionInput,
  { authToken }: { authToken?: string },
) {
  if (!authToken) {
    throw new Error('authToken is required to get admin user name');
  }
  return await findAdminUserName(data, { db });
}

/** Batch map Privy subs → Matrix MXIDs for the mention picker (space roster merge). */
export async function getMatrixUserIdsByPrivySubsAction(
  {
    privyUserIds,
    environment,
  }: {
    privyUserIds: string[];
    environment: Environment;
  },
  { authToken }: { authToken?: string } = {},
): Promise<Array<{ privyUserId: string; matrixUserId: string }>> {
  if (!authToken) {
    throw new Error('authToken is required for matrix user id batch lookup');
  }
  const wanted = new Set(privyUserIds.map((sub) => sub.trim()).filter(Boolean));
  const bySub = new Map<string, string>();
  for (const env of matrixEnvironmentFallbackOrder(environment)) {
    const rows = await findMatrixUserIdsByPrivyUserIds(
      { privyUserIds, environment: env },
      { db },
    );
    for (const row of rows) {
      if (!bySub.has(row.privyUserId)) {
        bySub.set(row.privyUserId, row.matrixUserId);
      }
    }
    if (bySub.size >= wanted.size) break;
  }
  return [...bySub.entries()].map(([privyUserId, matrixUserId]) => ({
    privyUserId,
    matrixUserId,
  }));
}

/** Batch map space roster person ids → Matrix MXIDs without exposing Privy subs. */
export async function getMatrixUserIdsByPersonIdsAction(
  {
    personIds,
    environment,
  }: {
    personIds: number[];
    environment: Environment;
  },
  { authToken }: { authToken?: string } = {},
): Promise<Array<{ personId: number; matrixUserId: string }>> {
  if (!authToken) {
    throw new Error('authToken is required for matrix user id batch lookup');
  }
  const byPersonId = new Map<number, string>();
  const wanted = new Set(
    personIds.filter((id) => Number.isFinite(id) && id > 0),
  );
  for (const env of matrixEnvironmentFallbackOrder(environment)) {
    const rows = await findMatrixUserIdsByPersonIds(
      { personIds, environment: env },
      { db },
    );
    for (const row of rows) {
      if (!byPersonId.has(row.personId)) {
        byPersonId.set(row.personId, row.matrixUserId);
      }
    }
    if (byPersonId.size >= wanted.size) break;
  }
  return [...byPersonId.entries()].map(([personId, matrixUserId]) => ({
    personId,
    matrixUserId,
  }));
}

/** The verified caller and their own Matrix account; `matrixUserId` is null when none is linked. */
async function roomCaller(person: Person) {
  return {
    person,
    matrixUserId: await resolvePersonMatrixUserId(
      { personId: person.id },
      { db },
    ),
  };
}

function warnRoomStep(step: string, error: unknown) {
  console.warn(
    `[MatrixBot] ${step} failed:`,
    error instanceof Error ? error.message : error,
  );
}

/** A room the caller may open, a refusal to tell them about, or a failure. */
export type OpenRoomResult =
  | { roomId: string }
  | { roomId: null; reason: 'members_only' }
  | null;

const MEMBERS_ONLY = { roomId: null, reason: 'members_only' } as const;

/**
 * Join the caller, and only the caller, into a room they may be in. See `./room-access` for who
 * may be in which room.
 */
export async function ensureMemberJoinedRoomAction(
  { roomId }: { roomId: string },
  { authToken }: { authToken?: string } = {},
): Promise<{ joined: boolean; reason?: 'members_only' }> {
  const person = await requireSignedInPerson(authToken, { db });
  try {
    const { matrixUserId } = await roomCaller(person);
    if (!matrixUserId) return { joined: false };
    const decision = await decideRoomJoin(
      {
        roomIdOrAlias: roomId,
        personId: person.id,
        matrixUserId,
        authToken: authToken as string,
      },
      { db },
    );
    if (!decision.allowed) {
      return decision.reason === 'members_only'
        ? { joined: false, reason: decision.reason }
        : { joined: false };
    }
    return await joinMatrixUserToRoom({
      roomId: decision.roomId,
      matrixUserId,
    });
  } catch (error) {
    warnRoomStep('Joining a room', error);
    return { joined: false };
  }
}

/** How many people one call may add; the browser sends larger lists in batches. */
const MAX_ADDITIONS_PER_CALL = 50;

/**
 * Add other people to a room the caller may add to: a Messages group they are in, or a signal,
 * proposal or Context room of a space they and each invitee belong to. Returns who was not added.
 */
export async function addRoomMembersAction(
  { roomId, matrixUserIds }: { roomId: string; matrixUserIds: string[] },
  { authToken }: { authToken?: string } = {},
): Promise<{ failed: string[] }> {
  const person = await requireSignedInPerson(authToken, { db });
  const requested = [
    ...new Set(
      (Array.isArray(matrixUserIds) ? matrixUserIds : [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean),
    ),
  ];
  const invitees = requested.slice(0, MAX_ADDITIONS_PER_CALL);
  const overLimit = requested.slice(MAX_ADDITIONS_PER_CALL);
  try {
    const { matrixUserId } = await roomCaller(person);
    if (!matrixUserId || invitees.length === 0) return { failed: requested };
    const additions = await decideRoomAdditions(
      {
        roomId,
        matrixUserIds: invitees,
        caller: {
          personId: person.id,
          matrixUserId,
          authToken: authToken as string,
        },
      },
      { db },
    );
    const failed = [...additions.refused, ...overLimit];
    for (const invitee of additions.join) {
      const { joined } = await joinMatrixUserToRoom({
        roomId: additions.roomId,
        matrixUserId: invitee,
      });
      if (!joined) failed.push(invitee);
    }
    return { failed };
  } catch (error) {
    warnRoomStep('Adding people to a room', error);
    return { failed: requested };
  }
}

/** The room kinds the browser may ask the bot to create. All others are made by server code. */
export type CreateRoomRequest =
  | { title: string; roomType: typeof HYPHA_ROOM_TYPES.group }
  | {
      title: string;
      roomType: typeof HYPHA_ROOM_TYPES.space | typeof HYPHA_ROOM_TYPES.context;
      spaceSlug: string;
    }
  | {
      title: string;
      roomType: typeof HYPHA_ROOM_TYPES.proposal;
      documentSlug: string;
    };

/**
 * Whether the caller may create this room, and which account gets full rights in it: a proposal's
 * creator, a group's creator, and otherwise the bots alone.
 */
async function planNewRoom(
  request: CreateRoomRequest,
  caller: { personId: number; matrixUserId: string; authToken: string },
): Promise<{ allowed: false } | { allowed: true; admin?: string }> {
  const refused = { allowed: false } as const;
  const isMemberOf = async (spaceSlug: string) =>
    (
      await authorizeSpacePanelInteraction({
        spaceSlug,
        authToken: caller.authToken,
      })
    ).authorized;

  switch (request.roomType) {
    case HYPHA_ROOM_TYPES.group:
      return { allowed: true, admin: caller.matrixUserId };
    case HYPHA_ROOM_TYPES.space:
    case HYPHA_ROOM_TYPES.context:
      return (await isMemberOf(request.spaceSlug))
        ? { allowed: true }
        : refused;
    case HYPHA_ROOM_TYPES.proposal: {
      const proposal = await findProposalOwner(
        { documentSlug: request.documentSlug },
        { db },
      );
      if (proposal?.spaceId == null) return refused;
      const space = await findSpaceById({ id: proposal.spaceId }, { db });
      if (!space) return refused;
      // Someone asking to join is not a member yet, and may discuss their own request.
      const isApplicant =
        proposal.joinRequest && proposal.creatorId === caller.personId;
      if (!isApplicant && !(await isMemberOf(space.slug))) return refused;
      const admin =
        proposal.creatorId === null
          ? null
          : await resolvePersonMatrixUserId(
              { personId: proposal.creatorId },
              { db },
            );
      return { allowed: true, admin: admin ?? undefined };
    }
    default:
      return refused;
  }
}

/** Create a group, space, proposal or Context room and join the caller into it. */
export async function createBotOwnedRoomAction(
  request: CreateRoomRequest,
  { authToken }: { authToken?: string } = {},
): Promise<OpenRoomResult> {
  const person = await requireSignedInPerson(authToken, { db });
  try {
    const { matrixUserId } = await roomCaller(person);
    if (!matrixUserId) return null;
    const plan = await planNewRoom(request, {
      personId: person.id,
      matrixUserId,
      authToken: authToken as string,
    });
    if (!plan.allowed) return MEMBERS_ONLY;
    const created = await createBotOwnedRoom({
      title: request.title,
      roomType: request.roomType,
      grantPl100ToMatrixUserId: plan.admin,
    });
    if (!created) return null;
    const { joined } = await joinMatrixUserToRoom({
      roomId: created.roomId,
      matrixUserId,
    });
    return joined ? created : null;
  } catch (error) {
    warnRoomStep('Creating a room', error);
    return null;
  }
}

/** The one network-wide room (`#hypha-network:server`). */
export async function ensureNetworkChatRoomAction({
  authToken,
}: {
  authToken?: string;
}): Promise<{ roomId: string } | null> {
  const person = await requireSignedInPerson(authToken, { db });
  const { matrixUserId } = await roomCaller(person);
  if (!matrixUserId) return null;
  return ensureAliasedChatRoom({
    matrixUserId,
    aliasLocalpart: NETWORK_ROOM_ALIAS_LOCALPART,
    roomName: 'Network',
    roomType: HYPHA_ROOM_TYPES.network,
  });
}

/**
 * One room per ecosystem root (`#hypha-ecosystem-{rootSlug}:server`), for members of any space in
 * the ecosystem. Takes the space being viewed; the root is derived here.
 * Distinct from the root space’s member room (`spaces.chat_room_id`).
 */
export async function ensureEcosystemChatRoomAction(
  { spaceSlug }: { spaceSlug: string },
  { authToken }: { authToken?: string } = {},
): Promise<OpenRoomResult> {
  const person = await requireSignedInPerson(authToken, { db });
  const { matrixUserId } = await roomCaller(person);
  const space = await findSpaceBySlug({ slug: spaceSlug.trim() }, { db });
  if (!matrixUserId || !space) return null;
  const { rootSlug, member } = await checkEcosystemMembership(
    { space, person, authToken: authToken as string },
    { db },
  );
  if (!member) return MEMBERS_ONLY;
  return ensureAliasedChatRoom({
    matrixUserId,
    aliasLocalpart: matrixAliasLocalpart(ECOSYSTEM_ROOM_ALIAS_PREFIX, rootSlug),
    roomName: `Ecosystem · ${rootSlug}`,
    roomType: HYPHA_ROOM_TYPES.ecosystem,
  });
}

/** True when the bot reads this id as a member room it created. */
async function isBotSpaceRoom(roomId: string): Promise<boolean> {
  try {
    const room = await readRoomSnapshot(roomId);
    return Boolean(room?.createdByBot && room.type === HYPHA_ROOM_TYPES.space);
  } catch (error) {
    warnRoomStep('Reading the hinted member room', error);
    return false;
  }
}

/**
 * One public room per space (`#hypha-public-{spaceSlug}:server`).
 * Open to anyone connecting from the network; not the members-only space room.
 */
export async function ensurePublicChatRoomAction(
  {
    spaceSlug,
    memberRoomId,
  }: {
    spaceSlug: string;
    /** Member room the client is showing, when it is not yet stored on the space. */
    memberRoomId?: string | null;
  },
  { authToken }: { authToken?: string } = {},
): Promise<{ roomId: string } | null> {
  const person = await requireSignedInPerson(authToken, { db });
  const { matrixUserId } = await roomCaller(person);
  const space = await findSpaceBySlug({ slug: spaceSlug.trim() }, { db });
  if (!matrixUserId || !space) return null;
  const memberRoomIds = new Set<string>();
  const stored = space.chatRoomId?.trim();
  if (stored) memberRoomIds.add(stored);
  const hinted = memberRoomId?.trim();
  if (hinted && (await isBotSpaceRoom(hinted))) memberRoomIds.add(hinted);
  return ensureAliasedChatRoom({
    matrixUserId,
    aliasLocalpart: matrixAliasLocalpart(PUBLIC_ROOM_ALIAS_PREFIX, space.slug),
    roomName: `Public · ${space.slug}`,
    roomType: HYPHA_ROOM_TYPES.spacePublic,
    requireRoomType: HYPHA_ROOM_TYPES.spacePublic,
    memberRoomIds: [...memberRoomIds],
  });
}

/** The direct room of the caller and one other Hypha person. Both are joined. */
export async function ensureDirectPairRoomAction(
  { otherMatrixUserId, title }: { otherMatrixUserId: string; title?: string },
  { authToken }: { authToken?: string } = {},
): Promise<{ roomId: string } | null> {
  const person = await requireSignedInPerson(authToken, { db });
  const { matrixUserId } = await roomCaller(person);
  const other = otherMatrixUserId?.trim();
  if (!matrixUserId || !other) return null;
  const linked = await findPeopleByMatrixUserIds(
    { matrixUserIds: [other] },
    { db },
  );
  if (!linked.some((row) => row.personId !== person.id)) return null;
  return ensureDirectPairRoom({
    matrixUserId,
    otherMatrixUserId: other,
    title,
  });
}

export async function getLinkByMatrixUserIdAction(
  {
    matrixUserId,
    environment,
  }: {
    matrixUserId: string;
    environment: Environment;
  },
  { authToken }: { authToken?: string } = {},
) {
  if (!authToken) {
    throw new Error('authToken is required to get Matrix user link by ID');
  }
  for (const env of matrixEnvironmentFallbackOrder(environment)) {
    try {
      const link = await getLinkByMatrixUserId({
        matrixUserId,
        environment: env,
      });
      if (link) return link;
    } catch {
      // Shared Dendrite: try the next environment.
    }
  }
  return null;
}

async function resolveCallerMatrixUserId(
  authToken: string | undefined,
): Promise<string | null> {
  if (!authToken?.trim()) return null;
  const verified = await verifyPrivyAuthToken(authToken);
  if (!verified.ok) return null;
  for (const environment of matrixEnvironmentFallbackOrder(
    preferredMatrixEnvironment(),
  )) {
    try {
      const link = await getLinkByPrivyUserId({
        privyUserId: verified.userId,
        environment,
      });
      const userId = link?.matrixUserId?.trim();
      if (userId) return userId;
    } catch {
      // Shared prod/preview DB: try the next environment.
    }
  }
  return null;
}

async function loadPeopleGroupContext(
  roomId: string,
  authToken: string | undefined,
) {
  const trimmedRoomId = roomId.trim();
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  const userId = await resolveCallerMatrixUserId(authToken);
  if (!trimmedRoomId || !userId || !homeserver || !botToken) {
    return null;
  }
  if (await isRoomBoundToSpaceOrSignal({ roomId: trimmedRoomId }, { db })) {
    return null;
  }
  const roomType = await matrixGetRoomType(trimmedRoomId, botToken, homeserver);
  const members = await matrixGetJoinedRoomMembers(
    trimmedRoomId,
    botToken,
    homeserver,
  );
  const createdAsGroup = roomType === HYPHA_ROOM_TYPES.group;
  const humanCount = countHumanMatrixMembers(members);
  // Typed group, or the #2568 legacy untyped 3+ human room. Two-person
  // untyped rooms are never Messages groups.
  if (
    !isPeopleGroupRoomType(roomType, humanCount, {
      createdAsGroup,
    })
  ) {
    return null;
  }
  if (!members.includes(userId)) return null;
  return {
    roomId: trimmedRoomId,
    userId,
    homeserver,
    botToken,
  };
}

/**
 * Any joined member can rename a Messages group. The bot writes `m.room.name`
 * so existing rooms still work when the human is not PL50+.
 */
export async function renameGroupRoomAction({
  roomId,
  name,
  authToken,
}: {
  roomId: string;
  name: string;
  authToken: string;
}): Promise<{ name: string } | null> {
  const title = normalizeGroupRoomName(name);
  if (!title) return null;
  try {
    const ctx = await loadPeopleGroupContext(roomId, authToken);
    if (!ctx) return null;
    await matrixSendStateEvent(
      ctx.roomId,
      'm.room.name',
      '',
      { name: title },
      ctx.botToken,
      ctx.homeserver,
    );
    return { name: title };
  } catch (error) {
    console.warn(
      '[MatrixBot] Failed to rename group room:',
      roomId,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function canArchivePeopleGroup(
  roomId: string,
  userId: string,
  botToken: string,
  homeserver: string,
): Promise<boolean> {
  const creatorState = await matrixGetStateEvent(
    roomId,
    GROUP_ROOM_CREATOR_STATE,
    '',
    botToken,
    homeserver,
  );
  const creator = groupRoomCreatorUserId(creatorState);
  if (creator === userId) return true;
  try {
    const power = await matrixGetPowerLevels(roomId, botToken, homeserver);
    if ((power.users?.[userId] ?? power.users_default ?? 0) >= 100) {
      return true;
    }
  } catch {
    // Fall through: stored creator still wins; legacy rooms stay open.
  }
  if (creator) return false;
  // Older groups have no stored human creator (the bot created the room).
  return true;
}

/**
 * Creator archives a Messages group. The room stays in Matrix; every client
 * hides it once `io.hypha.room.archived` is set. No member consent.
 */
export async function archiveGroupRoomAction({
  roomId,
  authToken,
}: {
  roomId: string;
  authToken: string;
}): Promise<{ archived: true } | null> {
  try {
    const ctx = await loadPeopleGroupContext(roomId, authToken);
    if (!ctx) return null;
    const archivedState = await matrixGetStateEvent(
      ctx.roomId,
      GROUP_ROOM_ARCHIVED_STATE,
      '',
      ctx.botToken,
      ctx.homeserver,
    );
    if (isGroupRoomArchivedContent(archivedState)) {
      return { archived: true };
    }
    const allowed = await canArchivePeopleGroup(
      ctx.roomId,
      ctx.userId,
      ctx.botToken,
      ctx.homeserver,
    );
    if (!allowed) return null;
    await matrixSendStateEvent(
      ctx.roomId,
      GROUP_ROOM_ARCHIVED_STATE,
      '',
      {
        archived: true,
        archivedBy: ctx.userId,
        ts: Date.now(),
      },
      ctx.botToken,
      ctx.homeserver,
    );
    return { archived: true };
  } catch (error) {
    console.warn(
      '[MatrixBot] Failed to archive group room:',
      roomId,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Creator restores a Messages group. The room stays in Matrix; every client
 * shows it in Messages once `io.hypha.room.archived` is cleared.
 */
export async function unarchiveGroupRoomAction({
  roomId,
  authToken,
}: {
  roomId: string;
  authToken: string;
}): Promise<{ archived: false } | null> {
  try {
    const ctx = await loadPeopleGroupContext(roomId, authToken);
    if (!ctx) return null;
    const allowed = await canArchivePeopleGroup(
      ctx.roomId,
      ctx.userId,
      ctx.botToken,
      ctx.homeserver,
    );
    if (!allowed) return null;
    await matrixSendStateEvent(
      ctx.roomId,
      GROUP_ROOM_ARCHIVED_STATE,
      '',
      {
        archived: false,
        archivedBy: ctx.userId,
        ts: Date.now(),
      },
      ctx.botToken,
      ctx.homeserver,
    );
    return { archived: false };
  } catch (error) {
    console.warn(
      '[MatrixBot] Failed to unarchive group room:',
      roomId,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** Space chats and signal threads the client must keep out of Messages. */
const MAX_BOUND_LOOKUP_IDS = 100;

export async function listBoundChatRoomIdsAmongAction(
  roomIds: readonly string[],
  { authToken }: { authToken?: string } = {},
): Promise<string[]> {
  if (!authToken?.trim()) return [];
  const verified = await verifyPrivyAuthToken(authToken);
  if (!verified.ok) return [];
  return findBoundChatRoomIdsAmong(
    { roomIds: roomIds.slice(0, MAX_BOUND_LOOKUP_IDS) },
    { db },
  );
}
