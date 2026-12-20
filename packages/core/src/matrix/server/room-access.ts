import 'server-only';

import type { DbConfig } from '../../server';
import { publicClient } from '../../common/web3/public-client';
import type { Person } from '../../people/types';
import { getDelegatesForSpace } from '../../space/client/web3/dao-space-factory/get-delegates-for-space';
import { getDelegators } from '../../space/client/web3/dao-space-factory/get-delegators';
import { getMemberSpaces } from '../../space/client/web3/dao-space-factory/get-member-spaces';
import { getSpacesForDelegate } from '../../space/client/web3/dao-space-factory/get-spaces-for-delegate';
import { authorizeSpacePanelInteraction } from '../../space/server/authorize-space-panel-interaction';
import { isOnChainMemberOrDelegate } from '../../space/server/is-on-chain-member-or-delegate';
import {
  findAllOrganizationSpacesForNodeById,
  findSpaceById,
} from '../../space/server/queries';
import { getSpaceDetails } from '../../space/shared/web3/get-space-details';
import { SPACE_CONTEXT_DOCUMENT_LABEL } from '../../space-context/constants';
import { questDraftVisibleToViewer } from '../../space-quests/server/drafts';
import {
  GROUP_ROOM_ARCHIVED_STATE,
  isGroupRoomArchivedContent,
  isPeopleGroupRoomType,
} from '../group-room';
import {
  configuredHyphaBotUserIds,
  countHumanMatrixMembers,
} from '../matrix-member-display';
import { HYPHA_ROOM_TYPES, type HyphaRoomType } from '../room-types';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixGetRoomState,
  matrixResolveRoomAlias,
  matrixWhoAmI,
} from './matrix-http-client';
import { resolvePersonMatrixUserId } from './person-matrix-user-id';
import {
  findMemberPersonIds,
  findPeopleByMatrixUserIds,
  findProposalOwner,
  findQuestDraftAudiences,
  findRoomOwner,
  findRoomRecords,
  findSectionDocumentIds,
  QUEST_SHARING_KINDS,
  ROOM_TYPE_OF_RECORD,
  ROOM_ALREADY_LINKED_MESSAGE,
  ROOM_NOT_LINKABLE_MESSAGE,
  roomTypesOfRecord,
  SHARED_RECORD_CAP,
  type LinkedPerson,
  type RoomOwner,
  type RoomRecord,
} from './room-records';

/**
 * Who may be joined into which room. Every rule fails closed: a room, a record or a membership
 * that cannot be established admits nobody.
 */

/** The signed-in person; all three belong to the same verified session. */
type RoomCaller = { personId: number; matrixUserId: string; authToken: string };

type BotAccess = { homeserver: string; botToken: string };

export type RoomSnapshot = {
  roomId: string;
  createdByBot: boolean;
  /** `m.room.create` type; null for rooms made before rooms had a type. */
  type: string | null;
  archived: boolean;
  /** Membership by Matrix user id, as the room state records it. */
  memberships: Map<string, string>;
};

function botAccess(): BotAccess | null {
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  return homeserver && botToken ? { homeserver, botToken } : null;
}

async function isBotSender(sender: string, bot: BotAccess): Promise<boolean> {
  if (!sender) return false;
  if (configuredHyphaBotUserIds().includes(sender)) return true;
  return sender === (await matrixWhoAmI(bot.botToken, bot.homeserver));
}

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** What the bot sees of a room (id or alias); null when there is no such room to look at. */
export async function readRoomSnapshot(
  roomIdOrAlias: string,
): Promise<RoomSnapshot | null> {
  const bot = botAccess();
  const target = roomIdOrAlias.trim();
  if (!bot || !target) return null;
  const roomId = target.startsWith('#')
    ? await matrixResolveRoomAlias(target, bot.botToken, bot.homeserver)
    : target;
  if (!roomId) return null;

  const events = await matrixGetRoomState(roomId, bot.botToken, bot.homeserver);
  const memberships = new Map<string, string>();
  let createdByBot = false;
  let type: string | null = null;
  let archived = false;
  for (const event of events) {
    if (event.type === 'm.room.create') {
      createdByBot = await isBotSender(event.sender?.trim() ?? '', bot);
      type = textOf(event.content?.type);
    } else if (event.type === 'm.room.member' && event.state_key) {
      const membership = textOf(event.content?.membership);
      if (membership) memberships.set(event.state_key, membership);
    } else if (event.type === GROUP_ROOM_ARCHIVED_STATE) {
      archived = isGroupRoomArchivedContent(event.content);
    }
  }
  return { roomId, createdByBot, type, archived, memberships };
}

export function isJoinedOrInvited(
  room: RoomSnapshot,
  matrixUserId: string,
): boolean {
  const membership = room.memberships.get(matrixUserId);
  return membership === 'join' || membership === 'invite';
}

/**
 * A linked room may be of its record's type, set by a bot, or of no type at all (made before
 * rooms had one). Anything else means the stored id points at a room of another kind.
 */
function matchesRecord(room: RoomSnapshot, record: RoomRecord): boolean {
  if (room.type === null) return true;
  return (
    room.createdByBot &&
    roomTypesOfRecord(record.kind).includes(room.type as HyphaRoomType)
  );
}

/**
 * One record; a quest's records (the quest or its draft, with any of its proposals); or a
 * Compass section with the proposals that carried its discussion.
 */
function isOneRoomOwner(records: RoomRecord[]): boolean {
  if (records.length === 1) return true;
  const count = (kind: RoomRecord['kind']) =>
    records.filter((record) => record.kind === kind).length;
  const proposals = count('proposal');
  if (
    count('context') === 1 &&
    proposals === records.length - 1 &&
    proposals < SHARED_RECORD_CAP
  ) {
    return true;
  }
  return (
    records.every((record) => QUEST_SHARING_KINDS.includes(record.kind)) &&
    QUEST_SHARING_KINDS.every((kind) => count(kind) < SHARED_RECORD_CAP) &&
    count('quest') + count('questDraft') > 0
  );
}

/**
 * While a room belongs only to quest drafts, it is as private as they are: the author and the
 * people invited onto the draft.
 */
async function draftsVisibleTo(
  records: RoomRecord[],
  matrixUserId: string,
  { db }: DbConfig,
): Promise<boolean> {
  if (!records.every((record) => record.kind === 'questDraft')) return true;
  const [drafts, people] = await Promise.all([
    findQuestDraftAudiences({ draftIds: records.map((r) => r.id) }, { db }),
    findPeopleByMatrixUserIds({ matrixUserIds: [matrixUserId] }, { db }),
  ]);
  return (
    drafts.length === records.length &&
    drafts.every((draft) =>
      people.some((p) => questDraftVisibleToViewer(p.personId, draft)),
    )
  );
}

/** The one space of a linked room, or null when its records do not stand. */
async function spaceOfRecords(
  room: RoomSnapshot,
  records: RoomRecord[],
  { db }: DbConfig,
) {
  if (records.length === 0 || !isOneRoomOwner(records)) return null;
  const spaceIds = new Set(records.map((record) => record.spaceId));
  const [spaceId] = [...spaceIds];
  if (spaceIds.size !== 1 || spaceId == null) return null;
  if (!records.every((record) => matchesRecord(room, record))) return null;
  return findSpaceById({ id: spaceId }, { db });
}

async function isSpaceMember(
  spaceSlug: string,
  authToken: string,
): Promise<boolean> {
  const access = await authorizeSpacePanelInteraction({ spaceSlug, authToken });
  return access.authorized;
}

export type RoomJoinDecision =
  | { allowed: true; roomId: string }
  | { allowed: false; reason: 'members_only' | 'refused' };

const REFUSED = { allowed: false, reason: 'refused' } as const;

/** The discussion of a request to join is open to the person who made it, not a member yet. */
async function isOwnJoinRequest(
  records: RoomRecord[],
  personId: number | undefined,
  { db }: DbConfig,
): Promise<boolean> {
  const [record] = records;
  if (personId === undefined) return false;
  if (records.length !== 1 || record?.kind !== 'proposal') return false;
  const proposal = await findProposalOwner({ documentId: record.id }, { db });
  return proposal?.joinRequest === true && proposal.creatorId === personId;
}

/**
 * May the signed-in caller be put into this room? `matrixUserId`, `authToken` and `personId`
 * belong to the same verified session. Without `personId`, no creator is recognised.
 */
export async function decideRoomJoin(
  {
    roomIdOrAlias,
    personId,
    matrixUserId,
    authToken,
  }: {
    roomIdOrAlias: string;
    personId?: number;
    matrixUserId: string;
    authToken: string;
  },
  { db }: DbConfig,
): Promise<RoomJoinDecision> {
  const room = await readRoomSnapshot(roomIdOrAlias);
  if (!room) return REFUSED;
  const allowed = { allowed: true, roomId: room.roomId } as const;
  // Already in, or asked in by someone who could: accepting that changes no one's access.
  if (isJoinedOrInvited(room, matrixUserId)) return allowed;

  const records = await findRoomRecords({ roomId: room.roomId }, { db });
  if (records.length === 0) {
    // Rooms open to any signed-in person. They are not linked to a record.
    const open =
      room.type === HYPHA_ROOM_TYPES.network ||
      room.type === HYPHA_ROOM_TYPES.spacePublic;
    return open && room.createdByBot ? allowed : REFUSED;
  }
  const space = await spaceOfRecords(room, records, { db });
  if (!space) return REFUSED;
  if (
    !(await isSpaceMember(space.slug, authToken)) &&
    !(await isOwnJoinRequest(records, personId, { db }))
  ) {
    return { allowed: false, reason: 'members_only' };
  }
  return (await draftsVisibleTo(records, matrixUserId, { db }))
    ? allowed
    : REFUSED;
}

export type RoomLinkCheck = 'ok' | 'linked' | 'unfit';

/** A Compass section and the proposal or agreement it is linked to may share one room. */
async function sharesCompassRoom(
  kind: RoomOwner['kind'],
  holder: { id: number; spaceId: number | null },
  others: RoomRecord[],
  { db }: DbConfig,
): Promise<boolean> {
  if (!others.every((record) => record.spaceId === holder.spaceId)) {
    return false;
  }
  const sections = others.filter((record) => record.kind === 'context');
  const proposals = others.filter((record) => record.kind === 'proposal');
  if (sections.length + proposals.length !== others.length) return false;

  if (kind === 'context') {
    if (sections.length > 0) return false;
    const linked = await findSectionDocumentIds(
      { sectionId: holder.id },
      { db },
    );
    return proposals.every((record) => linked.includes(record.id));
  }
  const [section] = sections;
  if (kind !== 'proposal' || !section || sections.length > 1) return false;
  const linked = await findSectionDocumentIds(
    { sectionId: section.id },
    { db },
  );
  return linked.includes(holder.id);
}

/**
 * May the browser store this room on this record? A room already stored there stays as it is.
 * A new one must be made by the bot, be of the record's type, and belong to no other record
 * (a quest's proposal may take the quest's room, though not while only a draft holds it; a
 * Compass section and its linked proposal may take each other's). The person storing it must be in
 * the room.
 */
export async function checkRoomLink(
  {
    roomId,
    owner,
    personId,
  }: { roomId: string; owner: RoomOwner; personId: number },
  { db }: DbConfig,
): Promise<RoomLinkCheck> {
  const target = roomId.trim();
  const holder = await findRoomOwner(owner, { db });
  // A record that is not there cannot take a room: fail closed.
  if (!holder) return 'unfit';
  if (holder.chatRoomId?.trim() === target) return 'ok';

  const others = (await findRoomRecords({ roomId: target }, { db })).filter(
    (record) => record.kind !== owner.kind || record.id !== holder.id,
  );
  const sharesQuest =
    owner.kind === 'proposal' &&
    // A draft alone would open its private room to the whole space.
    others.some((record) => record.kind === 'quest') &&
    others.every(
      (record) =>
        QUEST_SHARING_KINDS.includes(record.kind) &&
        record.spaceId === holder.spaceId,
    );
  const sharesCompass =
    !sharesQuest &&
    others.length > 0 &&
    (await sharesCompassRoom(owner.kind, holder, others, { db }));
  if (others.length > 0 && !sharesQuest && !sharesCompass) return 'linked';

  const { proposal, quest, context } = HYPHA_ROOM_TYPES;
  // A Compass proposal's room is made as a Context room.
  const isCompassProposal = holder.label === SPACE_CONTEXT_DOCUMENT_LABEL;
  const allowedTypes: HyphaRoomType[] = sharesQuest
    ? [proposal, quest]
    : sharesCompass
    ? [context, proposal]
    : owner.kind === 'proposal' && isCompassProposal
    ? [proposal, context]
    : [ROOM_TYPE_OF_RECORD[owner.kind]];

  const room = target.startsWith('!')
    ? await readRoomSnapshot(target).catch(() => null)
    : null;
  const matrixUserId = room
    ? await resolvePersonMatrixUserId({ personId }, { db })
    : null;
  const fits =
    room?.createdByBot &&
    matrixUserId !== null &&
    room.memberships.get(matrixUserId) === 'join' &&
    room.type !== null &&
    allowedTypes.includes(room.type as HyphaRoomType);
  return fits ? 'ok' : 'unfit';
}

/** What to tell the browser when a room may not be stored; null when it may. */
export function roomLinkRefusal(check: RoomLinkCheck): string | null {
  if (check === 'linked') return ROOM_ALREADY_LINKED_MESSAGE;
  return check === 'unfit' ? ROOM_NOT_LINKABLE_MESSAGE : null;
}

/** Which of these accounts belong to a member or delegate of the space; one roster read. */
async function membersAmong(
  space: { id: number; web3SpaceId: number | null },
  people: LinkedPerson[],
  { db }: DbConfig,
): Promise<Set<string>> {
  const stored = new Set(
    await findMemberPersonIds(
      { spaceIds: [space.id], personIds: people.map((p) => p.personId) },
      { db },
    ),
  );
  const members = new Set(
    people.filter((p) => stored.has(p.personId)).map((p) => p.matrixUserId),
  );
  const rest = people.filter((p) => !members.has(p.matrixUserId) && p.address);
  if (space.web3SpaceId == null || rest.length === 0) return members;

  const spaceId = BigInt(space.web3SpaceId);
  const [details, delegates] = await Promise.all([
    publicClient.readContract(getSpaceDetails({ spaceId })),
    publicClient.readContract(getDelegatesForSpace({ spaceId })),
  ]);
  const onChain = new Set(details[4].map((m: string) => m.toLowerCase()));
  const delegated = new Set(delegates.map((d: string) => d.toLowerCase()));
  for (const person of rest) {
    const address = person.address!.toLowerCase();
    if (onChain.has(address)) {
      members.add(person.matrixUserId);
    } else if (delegated.has(address)) {
      const delegators = await publicClient.readContract(
        getDelegators({ user: person.address as `0x${string}`, spaceId }),
      );
      if (delegators.some((d: string) => onChain.has(d.toLowerCase()))) {
        members.add(person.matrixUserId);
      }
    }
  }
  return members;
}

/** A Messages group the caller is in and may add people to. */
function isOpenGroup(room: RoomSnapshot, callerMatrixUserId: string): boolean {
  const joined = [...room.memberships]
    .filter(([, membership]) => membership === 'join')
    .map(([userId]) => userId);
  return (
    room.createdByBot &&
    !room.archived &&
    isPeopleGroupRoomType(room.type, countHumanMatrixMembers(joined)) &&
    isJoinedOrInvited(room, callerMatrixUserId)
  );
}

/**
 * A quest's room is the discussion of its proposal only until the vote passes. From then on it is
 * the quest's own chat, and opening the proposal brings nobody into it.
 */
function isProposedQuest(records: RoomRecord[]): boolean {
  const quests = records.filter((record) => record.kind === 'quest');
  return (
    quests.some((quest) => quest.status === 'proposed') &&
    quests.every(
      (quest) => quest.status === 'proposed' || quest.status === 'archived',
    )
  );
}

/** The invitees the caller may add to this room. */
async function addableInvitees(
  room: RoomSnapshot,
  invitees: string[],
  caller: RoomCaller,
  { db }: DbConfig,
): Promise<Set<string>> {
  const none = new Set<string>();
  const records = await findRoomRecords({ roomId: room.roomId }, { db });
  const [record] = records;
  if (!record) {
    if (!isOpenGroup(room, caller.matrixUserId)) return none;
    const people = await findPeopleByMatrixUserIds(
      { matrixUserIds: invitees },
      { db },
    );
    return new Set(people.map((p) => p.matrixUserId));
  }
  // Space, quest and deal rooms are filled by their own server paths. A proposed quest's room is
  // also its proposal's discussion; while only a draft holds a room, nobody is added from here.
  const isDiscussion =
    records.length === 1
      ? ['signal', 'proposal', 'context'].includes(record.kind)
      : records.some((r) => r.kind === 'proposal') &&
        (records.some((r) => r.kind === 'context') || isProposedQuest(records));
  if (!isDiscussion) return none;
  const space = await spaceOfRecords(room, records, { db });
  if (!space) return none;
  if (
    !(await isSpaceMember(space.slug, caller.authToken)) &&
    !(await isOwnJoinRequest(records, caller.personId, { db }))
  ) {
    return none;
  }
  const people = await findPeopleByMatrixUserIds(
    { matrixUserIds: invitees },
    { db },
  );
  return membersAmong(space, people, { db });
}

/**
 * Sorts the invitees into those to join now and those refused. Invitees already in the room are
 * in neither list, and only when the caller may add people at all.
 */
export async function decideRoomAdditions(
  {
    roomId,
    matrixUserIds,
    caller,
  }: {
    roomId: string;
    matrixUserIds: string[];
    caller: RoomCaller;
  },
  { db }: DbConfig,
): Promise<{ roomId: string; join: string[]; refused: string[] }> {
  const room = await readRoomSnapshot(roomId);
  if (!room) return { roomId, join: [], refused: matrixUserIds };
  const allowed = await addableInvitees(room, matrixUserIds, caller, { db });
  return {
    roomId: room.roomId,
    join: matrixUserIds.filter(
      (id) => allowed.has(id) && room.memberships.get(id) !== 'join',
    ),
    refused: matrixUserIds.filter((id) => !allowed.has(id)),
  };
}

/** Member or delegate of any space of the ecosystem `space` belongs to; returns its root slug. */
export async function checkEcosystemMembership(
  {
    space,
    person,
    authToken,
  }: {
    space: { id: number; slug: string };
    person: Person;
    authToken: string;
  },
  { db }: DbConfig,
): Promise<{ rootSlug: string; member: boolean }> {
  const tree = await findAllOrganizationSpacesForNodeById(
    { id: space.id },
    { db },
  );
  const rootSlug = tree.find((s) => s.parentId == null)?.slug ?? space.slug;
  const answer = (member: boolean) => ({ rootSlug, member });
  // The space being viewed first; the rest only when that says no.
  if (await isSpaceMember(space.slug, authToken)) return answer(true);

  const stored = await findMemberPersonIds(
    { spaceIds: tree.map((s) => s.id), personIds: [person.id] },
    { db },
  );
  if (stored.length > 0) return answer(true);

  const address = person.address as `0x${string}` | undefined;
  const web3Ids = new Set(
    tree.flatMap((s) => (s.web3SpaceId == null ? [] : [s.web3SpaceId])),
  );
  if (!address || web3Ids.size === 0) return answer(false);

  const [memberOf, delegateFor] = await Promise.all([
    publicClient.readContract(getMemberSpaces({ memberAddress: address })),
    publicClient.readContract(getSpacesForDelegate({ user: address })),
  ]);
  if (memberOf.some((id: bigint) => web3Ids.has(Number(id)))) {
    return answer(true);
  }
  for (const id of delegateFor) {
    if (!web3Ids.has(Number(id))) continue;
    if (await isOnChainMemberOrDelegate(Number(id), address)) {
      return answer(true);
    }
  }
  return answer(false);
}
