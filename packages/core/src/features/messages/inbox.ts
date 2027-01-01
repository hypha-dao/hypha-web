import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { MessageInboxContext } from '../../data-access/message-inbox';
import { peopleConversationKind } from '../../matrix/group-room';

/** Kinds the Messages inbox can show. Matches the Hypha Messages context switcher. */
export const MESSAGES_INBOX_KINDS = [
  'dm',
  'group',
  'space',
  'space-public',
  'signal',
  'pipeline',
  'quest',
  'proposal',
  'context',
  'ecosystem',
  'network',
] as const;

export type MessagesInboxKind = (typeof MESSAGES_INBOX_KINDS)[number];

/** Context switcher in Hypha Messages. `kind` still narrows to one room type. */
export const MESSAGES_INBOX_CONTEXTS = [
  'all',
  'direct',
  'spaces',
  'ecosystem',
  'network',
] as const;

export type MessagesInboxContextFilter =
  (typeof MESSAGES_INBOX_CONTEXTS)[number];

export type MessagesInboxContext = Exclude<MessagesInboxContextFilter, 'all'>;

export type ChatPlace = {
  context: MessagesInboxContext;
  spaceSlug: string | null;
  spaceTitle: string | null;
  ecosystemSlug: string | null;
  ecosystemTitle: string | null;
  signalSlug: string | null;
  questSlug: string | null;
  proposalSlug: string | null;
  sectionKey: string | null;
  dealId: number | null;
  labelTitle: string | null;
  /** Owning space row id; null for Direct, Network, and unmapped rooms. */
  spaceId: number | null;
  /** On-chain id of that space; grant-aware callers need it. */
  web3SpaceId: number | null;
};

export const EMPTY_INBOX: MessageInboxContext = {
  spaces: [],
  signals: [],
  proposals: [],
  contexts: [],
  quests: [],
  pipelines: [],
  roomLogos: {},
  roomSpaces: {},
};

/** Quiet space / public / ecosystem rooms stay off the Messages list after this. */
export const INBOX_CHANNEL_ACTIVE_MONTHS = 3;

const NETWORK_ALIAS = 'hypha-network';
const ECOSYSTEM_ALIAS_PREFIX = 'hypha-ecosystem';
const PUBLIC_ALIAS_PREFIX = 'hypha-public';

const ROOM_TYPE_KIND: Record<string, MessagesInboxKind> = {
  [HYPHA_ROOM_TYPES.dm]: 'dm',
  [HYPHA_ROOM_TYPES.group]: 'group',
  [HYPHA_ROOM_TYPES.space]: 'space',
  [HYPHA_ROOM_TYPES.spacePublic]: 'space-public',
  [HYPHA_ROOM_TYPES.signal]: 'signal',
  [HYPHA_ROOM_TYPES.pipeline]: 'pipeline',
  [HYPHA_ROOM_TYPES.quest]: 'quest',
  [HYPHA_ROOM_TYPES.proposal]: 'proposal',
  [HYPHA_ROOM_TYPES.context]: 'context',
  [HYPHA_ROOM_TYPES.ecosystem]: 'ecosystem',
  [HYPHA_ROOM_TYPES.network]: 'network',
};

const KIND_RANK: Record<MessagesInboxKind, number> = {
  dm: 0,
  group: 1,
  space: 2,
  'space-public': 3,
  signal: 4,
  pipeline: 5,
  quest: 6,
  proposal: 7,
  context: 8,
  ecosystem: 9,
  network: 10,
};

export function inboxContextOf(kind: MessagesInboxKind): MessagesInboxContext {
  if (kind === 'dm' || kind === 'group') return 'direct';
  if (kind === 'ecosystem') return 'ecosystem';
  if (kind === 'network') return 'network';
  return 'spaces';
}

export function matchesInboxContext(
  kind: MessagesInboxKind,
  context: MessagesInboxContextFilter | undefined,
): boolean {
  if (!context || context === 'all') return true;
  return inboxContextOf(kind) === context;
}

export function compareInboxKinds(
  a: MessagesInboxKind,
  b: MessagesInboxKind,
): number {
  return KIND_RANK[a] - KIND_RANK[b];
}

export function inboxKindForRoomType(
  roomType: string | null | undefined,
): MessagesInboxKind | null {
  const typed = roomType?.trim();
  if (!typed) return null;
  return ROOM_TYPE_KIND[typed] ?? null;
}

function clean(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text || null;
}

function normalizedSlug(value: string | null | undefined): string | null {
  const slug = value?.trim().toLowerCase();
  return slug || null;
}

export function aliasLocalpart(
  alias: string | null | undefined,
): string | null {
  const trimmed = alias?.trim();
  if (!trimmed) return null;
  const body = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  const colon = body.indexOf(':');
  const local = (colon === -1 ? body : body.slice(0, colon))
    .trim()
    .toLowerCase();
  return local || null;
}

function slugAfterPrefix(localpart: string, prefix: string): string | null {
  const head = `${prefix}-`;
  if (!localpart.startsWith(head)) return null;
  const slug = localpart.slice(head.length).trim();
  return slug || null;
}

export function placeFromAliases(
  aliases: readonly string[],
): { kind: MessagesInboxKind; slug: string | null } | null {
  for (const alias of aliases) {
    const local = aliasLocalpart(alias);
    if (!local) continue;
    if (local === NETWORK_ALIAS) return { kind: 'network', slug: null };
    const ecosystem = slugAfterPrefix(local, ECOSYSTEM_ALIAS_PREFIX);
    if (ecosystem) return { kind: 'ecosystem', slug: ecosystem };
    const space = slugAfterPrefix(local, PUBLIC_ALIAS_PREFIX);
    if (space) return { kind: 'space-public', slug: space };
  }
  return null;
}

function spaceByRoomId(inbox: MessageInboxContext, roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return inbox.spaces.find((space) => space.chatRoomId?.trim() === id) ?? null;
}

function spaceBySlug(inbox: MessageInboxContext, slug: string | null) {
  const key = normalizedSlug(slug);
  if (!key) return null;
  return (
    inbox.spaces.find((space) => space.slug.trim().toLowerCase() === key) ??
    inbox.spaces.find((space) => space.rootSlug.trim().toLowerCase() === key) ??
    null
  );
}

function signalByRoomId(inbox: MessageInboxContext, roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return inbox.signals.find((signal) => signal.roomId.trim() === id) ?? null;
}

function questByRoomId(inbox: MessageInboxContext, roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return inbox.quests.find((quest) => quest.roomId.trim() === id) ?? null;
}

function proposalByRoomId(inbox: MessageInboxContext, roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return inbox.proposals.find((row) => row.roomId.trim() === id) ?? null;
}

function contextByRoomId(inbox: MessageInboxContext, roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return inbox.contexts.find((row) => row.roomId.trim() === id) ?? null;
}

function pipelineByRoomId(inbox: MessageInboxContext, roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return inbox.pipelines.find((row) => row.roomId.trim() === id) ?? null;
}

function kindFromLabels(
  inbox: MessageInboxContext,
  roomId: string,
): MessagesInboxKind | null {
  if (spaceByRoomId(inbox, roomId)) return 'space';
  if (signalByRoomId(inbox, roomId)) return 'signal';
  if (questByRoomId(inbox, roomId)) return 'quest';
  if (proposalByRoomId(inbox, roomId)) return 'proposal';
  if (contextByRoomId(inbox, roomId)) return 'context';
  if (pipelineByRoomId(inbox, roomId)) return 'pipeline';
  return null;
}

export function directPlace(_kind: 'dm' | 'group'): ChatPlace {
  return {
    context: 'direct',
    spaceSlug: null,
    spaceTitle: null,
    ecosystemSlug: null,
    ecosystemTitle: null,
    signalSlug: null,
    questSlug: null,
    proposalSlug: null,
    sectionKey: null,
    dealId: null,
    labelTitle: null,
    spaceId: null,
    web3SpaceId: null,
  };
}

export function placeForRoom(
  kind: MessagesInboxKind,
  roomId: string,
  inbox: MessageInboxContext,
  aliases: readonly string[] = [],
): ChatPlace {
  if (kind === 'dm' || kind === 'group') return directPlace(kind);
  const alias = placeFromAliases(aliases);
  const signal = kind === 'signal' ? signalByRoomId(inbox, roomId) : null;
  const quest = kind === 'quest' ? questByRoomId(inbox, roomId) : null;
  const proposal = kind === 'proposal' ? proposalByRoomId(inbox, roomId) : null;
  const section = kind === 'context' ? contextByRoomId(inbox, roomId) : null;
  const pipeline = kind === 'pipeline' ? pipelineByRoomId(inbox, roomId) : null;
  const owner = signal ?? quest ?? proposal ?? section ?? pipeline;
  // Same lookup as Messages: any labeled space whose chat room is this one,
  // then by slug. For an ecosystem room that slug is the ecosystem's, which
  // `spaceBySlug` can match on a child's `rootSlug`.
  const byRoom = spaceByRoomId(inbox, roomId);
  const bySlug = spaceBySlug(
    inbox,
    owner?.spaceSlug ??
      (alias?.kind === 'space-public' ? alias.slug : null) ??
      (alias?.kind === 'ecosystem' ? alias.slug : null),
  );
  const space = byRoom ?? bySlug;
  const ecosystemSlug =
    clean(owner?.rootSlug) ??
    clean(space?.rootSlug) ??
    (alias?.kind === 'ecosystem' ? alias.slug : null);
  const ecosystemTitle =
    clean(owner?.rootTitle) ??
    clean(space?.rootTitle) ??
    (normalizedSlug(space?.slug) === normalizedSlug(ecosystemSlug)
      ? clean(space?.title)
      : null);
  const labelTitle =
    clean(signal?.title) ??
    clean(quest?.title) ??
    clean(proposal?.title) ??
    clean(section?.title) ??
    clean(pipeline?.title) ??
    (kind === 'ecosystem' ? ecosystemTitle ?? ecosystemSlug : null) ??
    clean(space?.title);
  return {
    context: inboxContextOf(kind),
    spaceSlug: clean(owner?.spaceSlug) ?? clean(space?.slug),
    spaceTitle: clean(owner?.spaceTitle) ?? clean(space?.title),
    ecosystemSlug,
    ecosystemTitle,
    signalSlug: clean(signal?.slug),
    questSlug: clean(quest?.slug),
    proposalSlug: clean(proposal?.slug),
    sectionKey: clean(section?.sectionKey),
    dealId:
      pipeline && Number.isInteger(pipeline.dealId) && pipeline.dealId > 0
        ? pipeline.dealId
        : null,
    labelTitle,
    spaceId: space?.id ?? null,
    web3SpaceId: space?.web3SpaceId ?? null,
  };
}

/**
 * Classify a joined room the way Messages does. `untyped` means try the DM/group
 * fallback (bindings first). `null` is not Messages (quest-task, unknown type).
 */
export function classifyInboxRoom(input: {
  roomId: string;
  roomType: string | null;
  aliases: readonly string[];
  inbox: MessageInboxContext;
  humanCount?: number;
}): { kind: MessagesInboxKind; place: ChatPlace } | { kind: 'untyped' } | null {
  if (input.roomType === HYPHA_ROOM_TYPES.questTask) return null;
  const typed = inboxKindForRoomType(input.roomType);
  if (typed) {
    return {
      kind: typed,
      place: placeForRoom(typed, input.roomId, input.inbox, input.aliases),
    };
  }
  if (input.roomType?.trim()) return null;
  const fromAlias = placeFromAliases(input.aliases);
  if (fromAlias) {
    return {
      kind: fromAlias.kind,
      place: placeForRoom(
        fromAlias.kind,
        input.roomId,
        input.inbox,
        input.aliases,
      ),
    };
  }
  const labeled = kindFromLabels(input.inbox, input.roomId);
  if (labeled) {
    return {
      kind: labeled,
      place: placeForRoom(labeled, input.roomId, input.inbox, input.aliases),
    };
  }
  if (input.humanCount !== undefined) {
    const people = peopleConversationKind(null, input.humanCount);
    if (people === 'group') {
      return { kind: 'group', place: directPlace('group') };
    }
    if (people === 'person') {
      return { kind: 'dm', place: directPlace('dm') };
    }
    return null;
  }
  return { kind: 'untyped' };
}

export function channelIsRelevant(
  kind: MessagesInboxKind,
  roomId: string,
  inbox: MessageInboxContext,
  place?: ChatPlace,
): boolean {
  if (kind === 'dm' || kind === 'group') return true;
  if (kind === 'network') return true;
  if (kind === 'space') return true;
  if (kind === 'pipeline') return true;
  if (kind === 'ecosystem') {
    const slug = normalizedSlug(
      place?.ecosystemSlug ?? placeForRoom(kind, roomId, inbox).ecosystemSlug,
    );
    if (!slug) return false;
    return inbox.spaces.some(
      (space) =>
        normalizedSlug(space.rootSlug) === slug ||
        normalizedSlug(space.slug) === slug,
    );
  }
  if (kind === 'space-public') {
    const slug = normalizedSlug(
      place?.spaceSlug ?? placeForRoom(kind, roomId, inbox).spaceSlug,
    );
    const id = roomId.trim();
    return inbox.spaces.some(
      (space) =>
        (slug != null && normalizedSlug(space.slug) === slug) ||
        (id.length > 0 && space.chatRoomId?.trim() === id),
    );
  }
  if (kind === 'signal') {
    // Labeled is not enough: Messages only lists a signal the member is
    // assigned to (`notified`), on the team of, or mentioned in. Team and
    // mention are read from the room in `inspectJoinedChat`.
    return Boolean(signalByRoomId(inbox, roomId));
  }
  if (kind === 'quest') return Boolean(questByRoomId(inbox, roomId));
  if (kind === 'proposal') return Boolean(proposalByRoomId(inbox, roomId));
  if (kind === 'context') return Boolean(contextByRoomId(inbox, roomId));
  return false;
}

export function inboxChannelActiveSince(now: number): number {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - INBOX_CHANNEL_ACTIVE_MONTHS);
  return cutoff.getTime();
}

export function channelHasRecentActivity(
  lastTs: number | null | undefined,
  now: number,
): boolean {
  if (lastTs == null || !Number.isFinite(lastTs) || lastTs <= 0) return false;
  return lastTs >= inboxChannelActiveSince(now);
}

/** Space / public / ecosystem rows need a message in the last three months. */
export function kindNeedsRecentActivity(kind: MessagesInboxKind): boolean {
  return kind === 'space' || kind === 'space-public' || kind === 'ecosystem';
}

/**
 * Proposal, Compass, and Pipeline stay off the list until someone has written.
 * Signal, quest, and network stay listed even when quiet.
 */
export function kindNeedsAnyMessage(kind: MessagesInboxKind): boolean {
  return kind === 'proposal' || kind === 'context' || kind === 'pipeline';
}

export function isProvisioningRoomId(roomId: string): boolean {
  return roomId.trim().startsWith('provisioning:');
}
