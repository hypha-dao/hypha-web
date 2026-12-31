import { spaceQuestDetailHref } from '@hypha-platform/core/client';
import { SPACE_CONTEXT_PATH_SEGMENT } from '@hypha-platform/core/space/screen-layout';
import { signalDetailPath } from '../../coherence/lib/signal-detail-path';

/**
 * How an existing conversation is shown on Messages.
 * Kinds follow `m.room.create` types when those exist. Rooms created before
 * that type was written are still recognized from their alias, or from the
 * space and signal room ids already stored. This module does not create
 * rooms or change those types.
 */
export type InboxChannelKind =
  | 'dm'
  | 'group'
  | 'space'
  | 'space-public'
  | 'signal'
  | 'pipeline'
  | 'quest'
  | 'proposal'
  | 'context'
  | 'ecosystem'
  | 'network';

export type InboxFilter =
  | 'all'
  | 'direct'
  | 'spaces'
  | 'rooms'
  | 'proposals'
  | 'signals'
  | 'pipeline'
  | 'quests'
  | 'context'
  | 'ecosystem'
  | 'network';

export const INBOX_FILTERS: readonly InboxFilter[] = [
  'all',
  'direct',
  'spaces',
  'rooms',
  'proposals',
  'signals',
  'quests',
  'pipeline',
  'context',
  'ecosystem',
  'network',
];

/** Alias localparts written when those rooms are created. */
const NETWORK_ALIAS = 'hypha-network';
const ECOSYSTEM_ALIAS_PREFIX = 'hypha-ecosystem';
const PUBLIC_ALIAS_PREFIX = 'hypha-public';

const ROOM_TYPE_KIND: Record<string, InboxChannelKind> = {
  'io.hypha.room.dm': 'dm',
  'io.hypha.room.group': 'group',
  'io.hypha.room.space': 'space',
  'io.hypha.room.space-public': 'space-public',
  'io.hypha.room.signal': 'signal',
  'io.hypha.room.pipeline': 'pipeline',
  'io.hypha.room.quest': 'quest',
  'io.hypha.room.proposal': 'proposal',
  'io.hypha.room.context': 'context',
  'io.hypha.room.ecosystem': 'ecosystem',
  'io.hypha.room.network': 'network',
};

export type InboxPlace = {
  kind: InboxChannelKind;
  spaceTitle: string | null;
  spaceSlug: string | null;
  /** Space mark from the channel label when the spaces list lookup would miss. */
  logoUrl: string | null;
  ecosystemTitle: string | null;
  ecosystemSlug: string | null;
  signalTitle: string | null;
  signalType: string | null;
  signalSlug: string | null;
  questTitle: string | null;
  questSlug: string | null;
  proposalTitle: string | null;
  proposalSlug: string | null;
  contextSectionKey: string | null;
  contextSectionTitle: string | null;
  pipelineTitle: string | null;
  pipelineDealId: number | null;
};

export type InboxSpaceLabel = {
  id: number;
  slug: string;
  title: string;
  parentId: number | null;
  chatRoomId: string | null;
  logoUrl: string | null;
  rootSlug: string;
  rootTitle: string;
};

export type InboxSignalLabel = {
  roomId: string;
  title: string;
  type: string;
  slug: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  /** Space mark — prefer this over looking up `spaces` by slug. */
  logoUrl?: string | null;
  /** The member is an assignee, so signal messages notify them. */
  notified: boolean;
};

/** Pipeline item the member can discuss. */
export type InboxPipelineLabel = {
  roomId: string;
  title: string;
  dealId: number;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl?: string | null;
};

/** Quest channel opened when a Quest proposal passes. */
export type InboxQuestLabel = {
  roomId: string;
  title: string;
  slug: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl?: string | null;
};

/** Open proposal (`documents.state = proposal`) the member can vote on. */
export type InboxProposalLabel = {
  roomId: string;
  title: string;
  slug: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl?: string | null;
};

/** Context section discussion room in a space the member belongs to. */
export type InboxContextSectionLabel = {
  roomId: string;
  sectionKey: string;
  title: string;
  spaceSlug: string;
  spaceTitle: string;
  rootSlug: string;
  rootTitle: string;
  logoUrl?: string | null;
};

export type InboxContext = {
  spaces: readonly InboxSpaceLabel[];
  signals: readonly InboxSignalLabel[];
  proposals?: readonly InboxProposalLabel[];
  contexts?: readonly InboxContextSectionLabel[];
  quests?: readonly InboxQuestLabel[];
  pipelines?: readonly InboxPipelineLabel[];
  /** Space mark keyed by Matrix room id. Used when the channel label has none. */
  roomLogos?: Readonly<Record<string, string>>;
  /** The space that owns each joined room, also where no label names it. */
  roomSpaces?: Readonly<Record<string, InboxRoomSpace>>;
};

export type InboxRoomSpace = {
  slug: string;
  title: string;
  logoUrl?: string | null;
};

/**
 * The space a joined room belongs to, as the server found it on the row that
 * owns the room. For a room whose channel label is missing: it names the
 * space, and lists nothing.
 */
export function inboxRoomSpace(
  context: Pick<InboxContext, 'roomSpaces'> | null | undefined,
  roomId: string,
): InboxRoomSpace | null {
  const spaces = context?.roomSpaces;
  const id = roomId.trim();
  if (!spaces || !id) return null;
  const colon = id.indexOf(':');
  const local = colon === -1 ? id : id.slice(0, colon);
  const found = spaces[id] ?? (local ? spaces[local] : undefined);
  const slug = found?.slug?.trim();
  const title = found?.title?.trim();
  if (!slug || !title) return null;
  return { slug, title, logoUrl: found?.logoUrl?.trim() || null };
}

export type JoinedChannelSnapshot = {
  roomId: string;
  roomType: string;
  name: string;
  aliases: readonly string[];
  preview: string;
  mine: boolean;
  /** Matrix user id of the person who sent the preview. */
  senderUserId?: string | null;
  lastTs: number | null;
  unread: number;
  /** Latest signal-team list already loaded in this room includes the member. */
  onSignalTeam?: boolean;
  /** A loaded message in this room @-mentions the member. */
  mentioned?: boolean;
  /**
   * The live timeline still has older pages. A blank preview then means the
   * message is not loaded yet — not that the room is empty.
   */
  hasOlderMessages?: boolean;
};

/** Channels with no message in this window stay out of the inbox. */
export const INBOX_CHANNEL_ACTIVE_MONTHS = 3;

const EMPTY_CONTEXT: InboxContext = {
  spaces: [],
  signals: [],
  proposals: [],
  contexts: [],
  quests: [],
  pipelines: [],
};

export function isInboxFilter(
  value: string | null | undefined,
): value is InboxFilter {
  return INBOX_FILTERS.some((filter) => filter === value);
}

export function inboxKindForRoomType(
  roomType: string | null | undefined,
): InboxChannelKind | null {
  const typed = roomType?.trim();
  if (!typed) return null;
  return ROOM_TYPE_KIND[typed] ?? null;
}

/** Rooms the messages list can show besides direct and group chats. */
export function isInboxChannelKind(
  kind: InboxChannelKind | null | undefined,
): kind is Exclude<InboxChannelKind, 'dm' | 'group'> {
  return (
    kind === 'space' ||
    kind === 'space-public' ||
    kind === 'signal' ||
    kind === 'pipeline' ||
    kind === 'quest' ||
    kind === 'proposal' ||
    kind === 'context' ||
    kind === 'ecosystem' ||
    kind === 'network'
  );
}

export function inboxChannelActiveSince(now = Date.now()): number {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - INBOX_CHANNEL_ACTIVE_MONTHS);
  return cutoff.getTime();
}

/** A channel is active when it has a message inside the last three months. */
export function channelHasRecentActivity(
  lastTs: number | null | undefined,
  now = Date.now(),
): boolean {
  if (lastTs == null || !Number.isFinite(lastTs) || lastTs <= 0) return false;
  return lastTs >= inboxChannelActiveSince(now);
}

function normalizedSlug(value: string | null | undefined): string | null {
  const slug = value?.trim().toLowerCase();
  return slug || null;
}

/**
 * A joined channel is relevant when the member belongs there:
 * a space they are in, an ecosystem one of those spaces sits in,
 * a signal they are on or notified about, or the network.
 * Everyone belongs to the network.
 */
export function channelIsRelevantToMember(
  snapshot: Pick<
    JoinedChannelSnapshot,
    'roomId' | 'onSignalTeam' | 'mentioned'
  >,
  place: InboxPlace,
  context: InboxContext,
): boolean {
  // One network room, and every member belongs to it.
  if (place.kind === 'network') return true;
  // Space chat notifications go to everyone joined to the member room.
  // Hiding that room when a membership lookup misses them would leave a
  // notification with nowhere to open.
  if (place.kind === 'space') return true;
  if (place.kind === 'ecosystem') {
    const slug = normalizedSlug(place.ecosystemSlug);
    if (!slug) return false;
    return context.spaces.some(
      (space) =>
        normalizedSlug(space.rootSlug) === slug ||
        normalizedSlug(space.slug) === slug,
    );
  }
  if (place.kind === 'space-public') {
    const slug = normalizedSlug(place.spaceSlug);
    const roomId = snapshot.roomId.trim();
    return context.spaces.some(
      (space) =>
        (slug != null && normalizedSlug(space.slug) === slug) ||
        (roomId.length > 0 && space.chatRoomId?.trim() === roomId),
    );
  }
  if (place.kind === 'signal') {
    if (snapshot.onSignalTeam || snapshot.mentioned) return true;
    const roomId = snapshot.roomId.trim();
    return context.signals.some(
      (signal) => signal.notified && signal.roomId.trim() === roomId,
    );
  }
  if (place.kind === 'quest') {
    // Quest channels are listed for the space; the server only returns quests
    // in spaces the member belongs to.
    const roomId = snapshot.roomId.trim();
    return (context.quests ?? []).some(
      (quest) => quest.roomId.trim() === roomId,
    );
  }
  if (place.kind === 'proposal') {
    const roomId = snapshot.roomId.trim();
    return (context.proposals ?? []).some(
      (proposal) => proposal.roomId.trim() === roomId,
    );
  }
  if (place.kind === 'context') {
    const roomId = snapshot.roomId.trim();
    return (context.contexts ?? []).some(
      (section) => section.roomId.trim() === roomId,
    );
  }
  if (place.kind === 'pipeline') {
    // The member has already joined this room. It still stays out of the list
    // until it has a message — see channelRowsFromSnapshots.
    return true;
  }
  return false;
}

/**
 * Phone list tabs. Channels are every space thread (the room, proposals,
 * signals, quests, and context) plus ecosystem and network rooms.
 */
export const MOBILE_INBOX_TABS = [
  'all',
  'direct',
  'groups',
  'channels',
] as const;

export type MobileInboxTab = (typeof MOBILE_INBOX_TABS)[number];

/**
 * A conversation belongs to this space when the room is tagged with it.
 * A parent ecosystem tag counts, so a space channel opened from its ecosystem
 * still matches. Sibling spaces do not.
 */
export function conversationInSpace(
  place: { spaceSlug?: string | null; ecosystemSlug?: string | null },
  spaceSlug: string,
): boolean {
  const wanted = spaceSlug.trim().toLowerCase();
  if (!wanted) return false;
  const space = place.spaceSlug?.trim().toLowerCase() ?? '';
  const ecosystem = place.ecosystemSlug?.trim().toLowerCase() ?? '';
  return space === wanted || ecosystem === wanted;
}

/**
 * Space messages. Direct chats and groups stay, unless a tag says they belong
 * to a different space. Channels count only when their own space is this one.
 * Network rooms and a parent ecosystem's other rooms stay out.
 */
export function memberConversationInSpace(
  place: {
    kind: InboxChannelKind;
    spaceSlug?: string | null;
    ecosystemSlug?: string | null;
  },
  spaceSlug: string,
): boolean {
  if (place.kind === 'network' || place.kind === 'ecosystem') return false;
  if (place.kind === 'dm' || place.kind === 'group') {
    const tagged = place.spaceSlug?.trim() || place.ecosystemSlug?.trim();
    if (!tagged) return true;
    return conversationInSpace(place, spaceSlug);
  }
  const wanted = spaceSlug.trim().toLowerCase();
  if (!wanted) return false;
  return (place.spaceSlug?.trim().toLowerCase() ?? '') === wanted;
}

export function rowMatchesMobileInboxTab(
  kind: InboxChannelKind,
  tab: MobileInboxTab,
): boolean {
  if (tab === 'all') return true;
  if (tab === 'direct') return kind === 'dm';
  if (tab === 'groups') return kind === 'group';
  return (
    kind === 'space' ||
    kind === 'space-public' ||
    kind === 'signal' ||
    kind === 'pipeline' ||
    kind === 'quest' ||
    kind === 'proposal' ||
    kind === 'context' ||
    kind === 'ecosystem' ||
    kind === 'network'
  );
}

/** Totals for the phone tabs. Channels includes every space thread. */
export function mobileInboxTabCounts(
  rows: readonly { kind: InboxChannelKind }[],
): Record<MobileInboxTab, number> {
  const counts: Record<MobileInboxTab, number> = {
    all: 0,
    direct: 0,
    groups: 0,
    channels: 0,
  };
  for (const row of rows) {
    counts.all += 1;
    if (row.kind === 'dm') counts.direct += 1;
    else if (row.kind === 'group') counts.groups += 1;
    else if (rowMatchesMobileInboxTab(row.kind, 'channels')) {
      counts.channels += 1;
    }
  }
  return counts;
}

/**
 * Totals for the Everywhere / this-space scope control. `space` is how many
 * of `rows` belong to `spaceSlug`; `all` is the full list length.
 */
export function messagesScopeCounts(
  rows: readonly {
    kind: InboxChannelKind;
    spaceSlug?: string | null;
    ecosystemSlug?: string | null;
  }[],
  spaceSlug: string,
): { all: number; space: number } {
  const wanted = spaceSlug.trim();
  let space = 0;
  for (const row of rows) {
    if (wanted && memberConversationInSpace(row, wanted)) space += 1;
  }
  return { all: rows.length, space };
}

export function rowMatchesInboxFilter(
  kind: InboxChannelKind,
  filter: InboxFilter,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'direct') return kind === 'dm' || kind === 'group';
  if (filter === 'spaces') {
    return (
      kind === 'space' ||
      kind === 'space-public' ||
      kind === 'signal' ||
      kind === 'pipeline' ||
      kind === 'quest' ||
      kind === 'proposal' ||
      kind === 'context'
    );
  }
  if (filter === 'rooms') return kind === 'space' || kind === 'space-public';
  if (filter === 'proposals') return kind === 'proposal';
  if (filter === 'signals') return kind === 'signal';
  if (filter === 'pipeline') return kind === 'pipeline';
  if (filter === 'quests') return kind === 'quest';
  if (filter === 'context') return kind === 'context';
  if (filter === 'ecosystem') return kind === 'ecosystem';
  return kind === 'network';
}

/**
 * Pipeline is a space channel group, but it stays out of the menu until this
 * member has a pipeline conversation with a message. Empty rooms and a quiet
 * inbox do not add the group.
 */
export function inboxFilterIsListed(
  filter: InboxFilter,
  counts: { total: number },
): boolean {
  if (filter === 'pipeline') return counts.total > 0;
  return true;
}

export function inboxFilterCounts(
  rows: readonly { kind: InboxChannelKind; unread: number }[],
): Record<InboxFilter, { total: number; unread: number }> {
  const counts = Object.fromEntries(
    INBOX_FILTERS.map((filter) => [filter, { total: 0, unread: 0 }]),
  ) as Record<InboxFilter, { total: number; unread: number }>;
  for (const row of rows) {
    const unread = row.unread > 0 ? row.unread : 0;
    for (const filter of INBOX_FILTERS) {
      if (!rowMatchesInboxFilter(row.kind, filter)) continue;
      counts[filter].total += 1;
      counts[filter].unread += unread;
    }
  }
  return counts;
}

/**
 * Direct / All totals and the default Direct list only include joined
 * conversations. Directory people without a room must not inflate the count
 * (that was the "12 by default" from People around).
 */
export function isInboxDirectConversation(row: {
  roomId?: string | null;
}): boolean {
  return Boolean(row.roomId?.trim());
}

/** About one screen of conversations beside the channel menu. */
export const INBOX_LIST_PAGE = 8;

/**
 * The rows to paint. Counts and unread badges stay on the full list;
 * this only shortens what is on screen until the list scrolls to the end.
 */
export function inboxListWindow<T>(
  rows: readonly T[],
  visibleCount: number,
): { rows: T[]; hasMore: boolean } {
  const count = Number.isFinite(visibleCount)
    ? Math.max(0, Math.floor(visibleCount))
    : 0;
  const shown = rows.slice(0, count);
  return { rows: shown, hasMore: shown.length < rows.length };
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
): Partial<InboxPlace> | null {
  for (const alias of aliases) {
    const local = aliasLocalpart(alias);
    if (!local) continue;
    if (local === NETWORK_ALIAS) {
      return { kind: 'network' };
    }
    const ecosystem = slugAfterPrefix(local, ECOSYSTEM_ALIAS_PREFIX);
    if (ecosystem) return { kind: 'ecosystem', ecosystemSlug: ecosystem };
    const space = slugAfterPrefix(local, PUBLIC_ALIAS_PREFIX);
    if (space) return { kind: 'space-public', spaceSlug: space };
  }
  return null;
}

function spaceBySlug(spaces: readonly InboxSpaceLabel[], slug: string | null) {
  const key = slug?.trim().toLowerCase();
  if (!key) return null;
  return (
    spaces.find((space) => space.slug.trim().toLowerCase() === key) ??
    spaces.find((space) => space.rootSlug.trim().toLowerCase() === key) ??
    null
  );
}

function spaceByRoomId(spaces: readonly InboxSpaceLabel[], roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return spaces.find((space) => space.chatRoomId?.trim() === id) ?? null;
}

function signalByRoomId(signals: readonly InboxSignalLabel[], roomId: string) {
  const id = roomId.trim();
  if (!id) return null;
  return signals.find((signal) => signal.roomId.trim() === id) ?? null;
}

function questByRoomId(
  quests: readonly InboxQuestLabel[] | undefined,
  roomId: string,
) {
  const id = roomId.trim();
  if (!id) return null;
  return quests?.find((quest) => quest.roomId.trim() === id) ?? null;
}

function proposalByRoomId(
  proposals: readonly InboxProposalLabel[] | undefined,
  roomId: string,
) {
  const id = roomId.trim();
  if (!id) return null;
  return proposals?.find((proposal) => proposal.roomId.trim() === id) ?? null;
}

function pipelineByRoomId(
  pipelines: readonly InboxPipelineLabel[] | undefined,
  roomId: string,
) {
  const id = roomId.trim();
  if (!id) return null;
  return pipelines?.find((deal) => deal.roomId.trim() === id) ?? null;
}

function contextSectionByRoomId(
  contexts: readonly InboxContextSectionLabel[] | undefined,
  roomId: string,
) {
  const id = roomId.trim();
  if (!id) return null;
  return contexts?.find((section) => section.roomId.trim() === id) ?? null;
}

function clean(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text || null;
}

/**
 * Channel kind for a room the member has already joined.
 * A direct or group type is never a channel. A room with no type can still
 * be the network, an ecosystem, a public room, or a stored space or signal room.
 */
export function inboxKindForJoinedRoom(input: {
  roomType?: string | null;
  aliases?: readonly string[];
  roomId: string;
  context?: InboxContext;
}): InboxChannelKind | null {
  const typed = inboxKindForRoomType(input.roomType);
  if (typed === 'dm' || typed === 'group') return null;
  if (isInboxChannelKind(typed)) return typed;
  if (input.roomType?.trim()) return null;
  const fromAlias = placeFromAliases(input.aliases ?? []);
  if (fromAlias?.kind && isInboxChannelKind(fromAlias.kind)) {
    return fromAlias.kind;
  }
  const context = input.context;
  if (!context) return null;
  if (spaceByRoomId(context.spaces, input.roomId)) return 'space';
  if (signalByRoomId(context.signals, input.roomId)) return 'signal';
  if (questByRoomId(context.quests, input.roomId)) return 'quest';
  if (proposalByRoomId(context.proposals, input.roomId)) return 'proposal';
  if (contextSectionByRoomId(context.contexts, input.roomId)) return 'context';
  if (pipelineByRoomId(context.pipelines, input.roomId)) return 'pipeline';
  return null;
}

export function resolveInboxPlace(
  snapshot: Pick<JoinedChannelSnapshot, 'roomId' | 'roomType' | 'aliases'>,
  context: InboxContext = EMPTY_CONTEXT,
): InboxPlace | null {
  const kind = inboxKindForJoinedRoom({
    roomType: snapshot.roomType,
    aliases: snapshot.aliases,
    roomId: snapshot.roomId,
    context,
  });
  if (!isInboxChannelKind(kind)) return null;
  const alias = placeFromAliases(snapshot.aliases);
  // A label is this room's identity only when the room is that channel.
  // Sharing a room id with a signal must not stamp signalSlug onto a proposal
  // (or the reverse): the Messages panel writes `?signal=` from that slug and
  // the deep link then replaces the room that was opened.
  const signal =
    kind === 'signal' ? signalByRoomId(context.signals, snapshot.roomId) : null;
  const quest =
    kind === 'quest' ? questByRoomId(context.quests, snapshot.roomId) : null;
  const proposal =
    kind === 'proposal'
      ? proposalByRoomId(context.proposals, snapshot.roomId)
      : null;
  const section =
    kind === 'context'
      ? contextSectionByRoomId(context.contexts, snapshot.roomId)
      : null;
  const pipeline =
    kind === 'pipeline'
      ? pipelineByRoomId(context.pipelines, snapshot.roomId)
      : null;
  const owner = signal ?? quest ?? proposal ?? section ?? pipeline;
  const byRoom = spaceByRoomId(context.spaces, snapshot.roomId);
  const bySlug = spaceBySlug(
    context.spaces,
    owner?.spaceSlug ??
      (alias?.spaceSlug as string | undefined) ??
      (alias?.ecosystemSlug as string | undefined) ??
      null,
  );
  const space = byRoom ?? bySlug;
  const ecosystemSlug =
    clean(owner?.rootSlug) ??
    clean(space?.rootSlug) ??
    clean(alias?.ecosystemSlug as string | undefined);
  const ecosystemTitle =
    clean(owner?.rootTitle) ?? clean(space?.rootTitle) ?? null;
  const ownerLogo = clean(
    signal?.logoUrl ??
      quest?.logoUrl ??
      proposal?.logoUrl ??
      section?.logoUrl ??
      pipeline?.logoUrl ??
      null,
  );
  return {
    kind,
    spaceTitle: clean(owner?.spaceTitle) ?? clean(space?.title),
    spaceSlug: clean(owner?.spaceSlug) ?? clean(space?.slug),
    logoUrl: ownerLogo ?? clean(space?.logoUrl),
    ecosystemTitle,
    ecosystemSlug,
    signalTitle: clean(signal?.title),
    signalType: clean(signal?.type),
    signalSlug: clean(signal?.slug),
    questTitle: clean(quest?.title),
    questSlug: clean(quest?.slug),
    proposalTitle: clean(proposal?.title),
    proposalSlug: clean(proposal?.slug),
    contextSectionKey: clean(section?.sectionKey),
    contextSectionTitle: clean(section?.title),
    pipelineTitle: clean(pipeline?.title),
    pipelineDealId:
      pipeline && Number.isInteger(pipeline.dealId) && pipeline.dealId > 0
        ? pipeline.dealId
        : null,
  };
}

/**
 * Slug the chat panel needs to open this channel as its own thread.
 * Signals use `signalSlug`, quests use `questSlug`, and pipeline uses the
 * deal id (join/ensure + agent context). Other channels open by room id —
 * a slug on those rows is written to `?signal=` and would replace the room.
 * Pipeline does not sync `?signal=` (`channelSyncsSignalQuery`).
 */
export function inboxCoherenceSlug(
  place: Pick<
    InboxPlace,
    'kind' | 'signalSlug' | 'questSlug' | 'pipelineDealId'
  >,
): string {
  if (place.kind === 'signal') return place.signalSlug?.trim() ?? '';
  if (place.kind === 'quest') return place.questSlug?.trim() ?? '';
  if (
    place.kind === 'pipeline' &&
    place.pipelineDealId != null &&
    Number.isInteger(place.pipelineDealId) &&
    place.pipelineDealId > 0
  ) {
    return String(place.pipelineDealId);
  }
  return '';
}

export function inboxContextLine(
  place: InboxPlace,
  signalTypeLabel: string | null,
): string | null {
  const space = place.spaceTitle;
  const root =
    place.ecosystemTitle && place.ecosystemTitle !== space
      ? place.ecosystemTitle
      : null;
  if (place.kind === 'signal') {
    const parts = [signalTypeLabel, space, root].filter(
      (part): part is string => Boolean(part),
    );
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  if (
    place.kind === 'space' ||
    place.kind === 'space-public' ||
    place.kind === 'quest' ||
    place.kind === 'proposal' ||
    place.kind === 'context' ||
    place.kind === 'pipeline'
  ) {
    const parts = [space, root].filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  return null;
}

export function channelDisplayName(
  snapshot: Pick<JoinedChannelSnapshot, 'name'>,
  place: InboxPlace,
  networkFallback: string,
): string {
  if (place.kind === 'signal' && place.signalTitle) return place.signalTitle;
  if (place.kind === 'quest' && place.questTitle) return place.questTitle;
  if (place.kind === 'proposal' && place.proposalTitle) {
    return place.proposalTitle;
  }
  if (place.kind === 'context' && place.contextSectionTitle) {
    return place.contextSectionTitle;
  }
  if (place.kind === 'pipeline' && place.pipelineTitle) {
    return place.pipelineTitle;
  }
  if (place.kind === 'network') {
    const named = snapshot.name.trim();
    return named || networkFallback;
  }
  if (place.kind === 'ecosystem' && place.ecosystemTitle) {
    return place.ecosystemTitle;
  }
  if (
    (place.kind === 'space' || place.kind === 'space-public') &&
    place.spaceTitle
  ) {
    return place.spaceTitle;
  }
  return snapshot.name.trim() || networkFallback;
}

export function peopleInboxKind(row: {
  faces?: readonly unknown[];
}): 'dm' | 'group' {
  return row.faces ? 'group' : 'dm';
}

/** Where the channel icon sends someone. Direct chats stay in the inbox. */
export function inboxContextHref(
  lang: string,
  place: InboxPlace | null | undefined,
): string | null {
  const locale = lang.trim();
  if (!locale || !place) return null;
  if (place.kind === 'dm' || place.kind === 'group') return null;
  // Same `?spaceChat=` opener as space rooms — network has no DHO slug.
  if (place.kind === 'network') return `/${locale}/network?spaceChat=network`;
  const space = place.spaceSlug?.trim() || '';
  if (place.kind === 'signal') {
    if (!space) return null;
    const signal = place.signalSlug?.trim();
    if (!signal) return `/${locale}/dho/${space}/overview?spaceChat=space`;
    // The signal's own page; it opens the discussion itself.
    return signalDetailPath(locale, space, signal);
  }
  if (place.kind === 'quest') {
    if (!space) return null;
    const quest = place.questSlug?.trim();
    return quest
      ? spaceQuestDetailHref(locale, space, quest)
      : `/${locale}/dho/${space}/quests`;
  }
  if (place.kind === 'proposal') {
    const proposal = place.proposalSlug?.trim();
    if (!space || !proposal) return null;
    return `/${locale}/dho/${space}/agreements/proposal/${encodeURIComponent(
      proposal,
    )}`;
  }
  if (place.kind === 'pipeline') {
    const dealId = place.pipelineDealId;
    if (!space || dealId == null) return null;
    return `/${locale}/dho/${space}/pipeline/deal/${dealId}`;
  }
  if (place.kind === 'context') {
    if (!space) return null;
    const section = place.contextSectionKey?.trim();
    return section
      ? `/${locale}/dho/${space}/${SPACE_CONTEXT_PATH_SEGMENT}?section=${encodeURIComponent(
          section,
        )}`
      : `/${locale}/dho/${space}/${SPACE_CONTEXT_PATH_SEGMENT}`;
  }
  if (place.kind === 'space') {
    // Space dashboard with the member space room open.
    return space ? `/${locale}/dho/${space}/overview?spaceChat=space` : null;
  }
  if (place.kind === 'space-public') {
    return space ? `/${locale}/dho/${space}/overview?spaceChat=public` : null;
  }
  // Ecosystem channel → space dashboard with the ecosystem room open.
  const ecosystemSpace = space || place.ecosystemSlug?.trim() || '';
  return ecosystemSpace
    ? `/${locale}/dho/${ecosystemSpace}/overview?spaceChat=ecosystem`
    : null;
}

export function directInboxPlace(kind: 'dm' | 'group'): InboxPlace {
  return {
    kind,
    spaceTitle: null,
    spaceSlug: null,
    logoUrl: null,
    ecosystemTitle: null,
    ecosystemSlug: null,
    signalTitle: null,
    signalType: null,
    signalSlug: null,
    questTitle: null,
    questSlug: null,
    proposalTitle: null,
    proposalSlug: null,
    contextSectionKey: null,
    contextSectionTitle: null,
    pipelineTitle: null,
    pipelineDealId: null,
  };
}

export type InboxChannelRow = {
  person: {
    id: number;
    name: string | null;
    surname: null;
    nickname: null;
    avatarUrl: null;
    slug: string | null;
    sharedSpaceCount: 0;
  };
  name: string;
  preview: string;
  mine: boolean;
  senderUserId?: string | null;
  lastTs: number | null;
  unread: number;
  roomId: string;
  inbox: InboxPlace;
  /** Space mark for the channel list — null falls back to the default avatar. */
  logoUrl: string | null;
  searchMembers: { name: string }[];
};

function channelPersonId(roomId: string) {
  let hash = 0;
  for (let index = 0; index < roomId.length; index += 1) {
    hash = (Math.imul(hash, 31) + roomId.charCodeAt(index)) | 0;
  }
  const id = -Math.abs(hash);
  return id === 0 ? -1 : id;
}

function isCanonicalNetworkRoom(snapshot: JoinedChannelSnapshot): boolean {
  return snapshot.aliases.some(
    (alias) => aliasLocalpart(alias) === NETWORK_ALIAS,
  );
}

/**
 * Quest channels are created when a proposal passes, and only the lead and
 * quest members are invited. The inbox still lists every accepted quest in a
 * space the member belongs to, including ones they have not joined yet.
 */
function snapshotsWithListedQuests(
  snapshots: readonly JoinedChannelSnapshot[],
  context: InboxContext,
): readonly JoinedChannelSnapshot[] {
  const quests = context.quests;
  if (!quests || quests.length === 0) return snapshots;
  const known = new Set(snapshots.map((snapshot) => snapshot.roomId.trim()));
  const extras: JoinedChannelSnapshot[] = [];
  for (const quest of quests) {
    const roomId = quest.roomId.trim();
    if (!roomId || roomId.startsWith('provisioning:') || known.has(roomId)) {
      continue;
    }
    known.add(roomId);
    extras.push({
      roomId,
      roomType: 'io.hypha.room.quest',
      name: quest.title,
      aliases: [],
      preview: '',
      mine: false,
      lastTs: null,
      unread: 0,
    });
  }
  return extras.length === 0 ? snapshots : [...snapshots, ...extras];
}

/**
 * One row per channel the member belongs to. Most channels need a message in
 * the last three months. Quest channels are listed from the member's spaces
 * even before they join and when the room has been quiet. The room id is the
 * one Matrix already has, or the quest's stored room id. There is a single
 * network room, and it stays listed even when its latest message is old or
 * not loaded yet.
 */
export function channelRowsFromSnapshots(
  snapshots: readonly JoinedChannelSnapshot[],
  context: InboxContext,
  networkFallback: string,
  now = Date.now(),
): InboxChannelRow[] {
  const rows: InboxChannelRow[] = [];
  const listed = snapshotsWithListedQuests(snapshots, context);
  const logoBySlug = new Map<string, string>();
  for (const space of context.spaces) {
    const logo = space.logoUrl?.trim();
    if (!logo) continue;
    const slug = space.slug.trim().toLowerCase();
    if (slug && !logoBySlug.has(slug)) logoBySlug.set(slug, logo);
    const root = space.rootSlug.trim().toLowerCase();
    if (root && !logoBySlug.has(root)) logoBySlug.set(root, logo);
  }
  const seen = new Set<string>();
  let networkSlot: {
    index: number;
    canonical: boolean;
    lastTs: number;
  } | null = null;
  for (const snapshot of listed) {
    const roomId = snapshot.roomId.trim();
    if (!roomId || seen.has(roomId)) continue;
    const place = resolveInboxPlace(snapshot, context);
    if (!place || !channelIsRelevantToMember(snapshot, place, context)) {
      continue;
    }
    // Assignees, the signal team, and people who were mentioned are notified
    // even when nobody has written in the room lately. Quest channels stay
    // listed once a quest proposal has passed: space members see them before
    // they join, and a quiet room is still that quest's channel. The network
    // room is the one room every member belongs to, so a missing or old
    // timestamp must not leave the Network filter empty. Proposal and Context
    // section chats stay visible once someone has written — opening a section
    // creates its room before anyone speaks, and empty rooms would flood the
    // inbox. Other channels stay hidden until they have a message in the last
    // three months.
    if (
      place.kind === 'proposal' ||
      place.kind === 'context' ||
      place.kind === 'pipeline'
    ) {
      // Blank preview with unread still belongs in the inbox — the member has
      // something to open even when the last line has not loaded yet. Pipeline
      // also needs a loaded message, unread, or older scrollback still to
      // fetch: a recent-activity timestamp alone can come from membership
      // events with no message.
      if (
        !snapshot.preview.trim() &&
        snapshot.unread <= 0 &&
        !snapshot.hasOlderMessages
      ) {
        continue;
      }
    } else if (
      place.kind !== 'signal' &&
      place.kind !== 'quest' &&
      place.kind !== 'network' &&
      !channelHasRecentActivity(snapshot.lastTs, now)
    ) {
      continue;
    }
    if (place.kind === 'network' && networkSlot) {
      const canonical = isCanonicalNetworkRoom(snapshot);
      const lastTs = snapshot.lastTs ?? 0;
      const replace =
        (canonical && !networkSlot.canonical) ||
        (canonical === networkSlot.canonical && lastTs > networkSlot.lastTs);
      if (!replace) continue;
      rows.splice(networkSlot.index, 1);
      networkSlot = null;
    }
    seen.add(roomId);
    if (place.kind === 'network') {
      networkSlot = {
        index: rows.length,
        canonical: isCanonicalNetworkRoom(snapshot),
        lastTs: snapshot.lastTs ?? 0,
      };
    }
    const name = channelDisplayName(snapshot, place, networkFallback);
    const searchNames = [
      name,
      place.spaceTitle,
      place.spaceSlug,
      place.ecosystemTitle,
      place.ecosystemSlug,
      place.signalTitle,
      place.signalType,
      place.signalSlug,
      place.questTitle,
      place.proposalTitle,
      place.proposalSlug,
      place.contextSectionTitle,
    ].filter((value): value is string => Boolean(value));
    const spaceSlug = place.spaceSlug?.trim().toLowerCase() ?? '';
    const ecosystemSlug = place.ecosystemSlug?.trim().toLowerCase() ?? '';
    // Prefer the logo on the place (from the channel label). A spaces-list
    // lookup alone misses labeled rows when that space is not in `spaces`.
    const colon = roomId.indexOf(':');
    const roomLocal = colon === -1 ? roomId : roomId.slice(0, colon);
    const logoUrl =
      place.logoUrl?.trim() ||
      context.roomLogos?.[roomId]?.trim() ||
      (roomLocal ? context.roomLogos?.[roomLocal]?.trim() : null) ||
      (spaceSlug ? logoBySlug.get(spaceSlug) : null) ||
      (ecosystemSlug ? logoBySlug.get(ecosystemSlug) : null) ||
      null;
    rows.push({
      person: {
        id: channelPersonId(roomId),
        name,
        surname: null,
        nickname: null,
        avatarUrl: null,
        slug: place.spaceSlug,
        sharedSpaceCount: 0,
      },
      name,
      preview: snapshot.preview,
      mine: snapshot.mine,
      senderUserId: snapshot.senderUserId ?? null,
      lastTs: snapshot.lastTs,
      unread: snapshot.unread,
      roomId,
      inbox: place,
      logoUrl,
      searchMembers: searchNames.map((label) => ({ name: label })),
    });
  }
  return rows;
}
