import type { MemberExpiringSpace } from './member-home-activation';
import type { MemberOrientation } from './member-intelligence-guidance';
import type { NetworkHorizon, NetworkHorizonSignal } from './network-horizon';

/** Same logo fields the space switcher resolves into an avatar. */
export type MemberSpaceLogo = {
  logoUrl: string | null;
  ecosystemLogoUrlLight: string | null;
  ecosystemLogoUrlDark: string | null;
};

export type MemberAttentionItem = {
  id: string;
  kind: 'proposal' | 'signal';
  title: string;
  detail: string;
  spaceSlug: string;
  spaceTitle: string;
  targetSlug: string;
  /** When the proposal was created, or the signal last changed. Newest first. */
  at?: string;
  spaceLogo?: MemberSpaceLogo | null;
  /** Signal type, or the proposal label when one is set. */
  category?: string | null;
  summary?: string | null;
  creatorId?: number | null;
  creatorName?: string | null;
  creatorAvatarUrl?: string | null;
};

export type MemberIntelligence = {
  person: {
    id: number;
    slug: string;
    name: string | null;
    surname: string | null;
    nickname: string | null;
    avatarUrl: string | null;
    description: string | null;
    address: string | null;
    preferredCurrency: string | null;
    primaryOrientation: MemberOrientation | null;
    /** Where the member lives. Used when they listen beyond their spaces. */
    location?: string | null;
  };
  /**
   * `spaces` stays with the member's spaces. `network` also receives
   * needs and opportunities other spaces chose to share.
   * Absent on older payloads; treat that as `spaces`.
   */
  networkHorizon?: NetworkHorizon;
  /**
   * Shared needs and opportunities from other spaces, already ranked.
   * Empty when the horizon is `spaces`.
   */
  networkSignals?: NetworkHorizonSignal[];
  counts: {
    spaces: number;
    openProposals: number;
    signals: number;
    connections: number;
    notifications: number;
    capitalAsks: number;
  };
  /**
   * Shell payload: spaces, proposals, and signals are in. The chain roster,
   * vote checks, and creator captions are still loading.
   */
  partial?: boolean;
  guidance: {
    narrative: string;
  };
  attention: MemberAttentionItem[];
  spaces: Array<{
    id: number;
    slug: string;
    title: string;
    description: string;
    logoUrl: string | null;
    ecosystemLogoUrlLight?: string | null;
    ecosystemLogoUrlDark?: string | null;
    /** On-chain address a transfer can use. */
    address?: string | null;
    /** Chain id used to publish a proposal without leaving home. */
    web3SpaceId?: number | null;
    /** Parent space id; null for an ecosystem root. */
    parentId?: number | null;
  }>;
  /**
   * Spaces whose payment ends within two weeks. The home chat offers
   * activation with Hypha. Absent on older payloads.
   */
  expiringSpaces?: MemberExpiringSpace[];
  proposals: Array<{
    id: number;
    slug: string | null;
    title: string;
    state: string | null;
    label: string | null;
    spaceSlug: string;
    spaceTitle: string;
    spaceLogo?: MemberSpaceLogo | null;
    createdAt: string;
    authoredByMember: boolean;
    /** On-chain proposal id used to vote without leaving home. Null for discussions. */
    web3ProposalId: number | null;
    /** On-chain space id for quorum and unity targets. */
    web3SpaceId?: number | null;
    leadImage?: string | null;
    description: string | null;
    creatorId: number | null;
    creatorName: string | null;
    creatorAvatarUrl: string | null;
    /** Profile text, when the person record has one. */
    creatorAbout?: string | null;
    /** People they share a space with. Absent when the record has none. */
    creatorWith?: string[];
    /**
     * True when this member's wallet is already in the on-chain vote.
     * Absent when the vote could not be read. Do not treat absence as a vote.
     */
    memberHasVoted?: boolean;
    /**
     * True when the chain says this proposal is expired, executed, or past
     * its end time. False when it is still open, or when the chain could
     * not be read. A failed read is not expiry.
     */
    expired?: boolean;
    /**
     * True when the creator (or owner) withdrew this proposal on-chain.
     * Withdrawn ids still look open on getProposalCore (0% tallies, future
     * end time) — Agreements already hides them; Home must too.
     */
    withdrawn?: boolean;
    /**
     * Set when the chain vote has closed. Participation is the share of
     * voting power that voted. Unity is the yes share of the votes cast.
     */
    outcome?: {
      passed: boolean;
      participation: number;
      unity: number;
    } | null;
  }>;
  signals: Array<{
    id: number;
    slug: string | null;
    /** Matrix room for this signal, when one already exists. */
    roomId?: string | null;
    title: string;
    type: string;
    priority: string | null;
    /** When it is due. Absent on older payloads. */
    dueAt?: string | null;
    /** When it was raised. Absent on older payloads. */
    createdAt?: string | null;
    /** Workflow status. Done and cancelled are not waiting. */
    progressStatus?: string | null;
    spaceSlug: string;
    spaceTitle: string;
    spaceLogo?: MemberSpaceLogo | null;
    assignedToMember: boolean;
    description: string | null;
    creatorId: number | null;
    creatorName: string | null;
    creatorAvatarUrl: string | null;
    /** Profile text, when the person record has one. */
    creatorAbout?: string | null;
    /** People they share a space with. Absent when the record has none. */
    creatorWith?: string[];
  }>;
  notifications: MemberAttentionItem[];
  connections: Array<{
    id: number;
    slug: string | null;
    name: string | null;
    surname: string | null;
    nickname: string | null;
    avatarUrl: string | null;
    sharedSpaceCount: number;
    /** Wallet a direct transfer can use. */
    address?: string | null;
    /** How they show up. Absent until they have chosen. */
    primaryOrientation?: 'member' | 'builder' | 'investor' | null;
  }>;
  wallet: {
    address: string | null;
    preferredCurrency: string | null;
  };
  chatSpaceSlug: string | null;
  /** Space join links still waiting on the member. Hidden after they join. */
  invites: MemberSpaceInvite[];
  /**
   * Recent movement inside their spaces: someone joined, the treasury
   * moved, voice changed, or the space agreed. Capped. Not a second queue.
   */
  movement?: MemberMovement[];
};

export type MemberMovementKind = 'joined' | 'treasury' | 'voice' | 'agreed';

export type MemberMovement = {
  id: string;
  kind: MemberMovementKind;
  title: string;
  spaceSlug: string;
  spaceTitle: string;
  spaceLogo?: MemberSpaceLogo | null;
  documentSlug: string | null;
  at: string;
};

export type MemberSpaceInvite = {
  id: number;
  token: string;
  spaceId: number;
  web3SpaceId: number | null;
  spaceSlug: string;
  spaceTitle: string;
  /** Layout the inviter chose: focus, expanded, or complete. */
  layout?: string | null;
  /** Locale the inviter chose. */
  locale?: string | null;
  /** Appearance the inviter chose: light or dark. */
  theme?: string | null;
};

export type MemberSpaceRow = {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  logoUrl: string | null;
  ecosystemLogoUrlLight?: string | null;
  ecosystemLogoUrlDark?: string | null;
  address?: string | null;
  web3SpaceId?: number | null;
  /** Parent space id; null for an ecosystem root. */
  parentId?: number | null;
};

/** Chain memberships first, then any database rows not already included. */
export function mergeMemberSpaces(
  chainSpaces: MemberSpaceRow[],
  databaseSpaces: MemberSpaceRow[],
): MemberSpaceRow[] {
  const seen = new Set<number>();
  const merged: MemberSpaceRow[] = [];
  for (const space of [...chainSpaces, ...databaseSpaces]) {
    if (seen.has(space.id)) continue;
    seen.add(space.id);
    merged.push(space);
  }
  return merged;
}

export type SharedSpacePerson = {
  id: number;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  address: string | null;
  sub: string | null;
};

/** First page of people on the connections screen. */
export const MEMBER_CONNECTION_LIMIT = 12;
/** Further pages stop here so one request cannot return the whole network. */
export const MEMBER_CONNECTION_MAX = 120;
/** Search scans every shared-space member, then returns this many matches. */
export const MEMBER_CONNECTION_SEARCH_MAX = 500;

/**
 * How many shared-space people to return. The home stays on the first page.
 * A connections request can ask for the next page, up to the maximum.
 */
export function resolveMemberConnectionLimit(
  listLimit: number,
  requested?: number,
) {
  const asked =
    typeof requested === 'number' && Number.isFinite(requested)
      ? Math.max(0, Math.floor(requested))
      : 0;
  return Math.min(
    MEMBER_CONNECTION_MAX,
    Math.max(listLimit, MEMBER_CONNECTION_LIMIT, asked),
  );
}

export type SharedSpaceConnection = {
  id: number;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  sharedSpaceCount: number;
  address?: string | null;
};

/**
 * Distinct other people whose wallets appear in the caller's space member
 * lists. The caller and space-actor profiles are left out. Each person is
 * counted once; `sharedSpaceCount` is how many of those spaces include them.
 */
export function peopleSharingMemberSpaces({
  callerPersonId,
  membersBySpace,
  people,
  spaceActorSubPrefix,
  limit,
  query,
}: {
  callerPersonId: number;
  membersBySpace: ReadonlyArray<{
    spaceId: number;
    addresses: readonly string[];
  }>;
  people: readonly SharedSpacePerson[];
  spaceActorSubPrefix: string;
  limit: number;
  query?: string;
}): { count: number; connections: SharedSpaceConnection[] } {
  const spaceIdsByAddress = new Map<string, Set<number>>();
  for (const space of membersBySpace) {
    const seenInSpace = new Set<string>();
    for (const raw of space.addresses) {
      const key = raw.trim().toLowerCase();
      if (!key || seenInSpace.has(key)) continue;
      seenInSpace.add(key);
      const spaceIds = spaceIdsByAddress.get(key) ?? new Set<number>();
      spaceIds.add(space.spaceId);
      spaceIdsByAddress.set(key, spaceIds);
    }
  }

  const byId = new Map<number, SharedSpaceConnection>();
  for (const person of people) {
    if (person.id === callerPersonId || byId.has(person.id)) continue;
    if (person.sub?.startsWith(spaceActorSubPrefix)) continue;
    const key = person.address?.trim().toLowerCase();
    if (!key) continue;
    const sharedSpaceIds = spaceIdsByAddress.get(key);
    if (!sharedSpaceIds || sharedSpaceIds.size === 0) continue;
    byId.set(person.id, {
      id: person.id,
      slug: person.slug,
      name: person.name,
      surname: person.surname,
      nickname: person.nickname,
      avatarUrl: person.avatarUrl,
      address: person.address,
      sharedSpaceCount: sharedSpaceIds.size,
    });
  }

  const ranked = [...byId.values()].sort(
    (left, right) =>
      right.sharedSpaceCount - left.sharedSpaceCount || left.id - right.id,
  );
  const needle = query?.trim().toLowerCase() ?? '';
  const matched = needle
    ? ranked.filter((person) => personMatchesQuery(person, needle))
    : ranked;

  return {
    count: needle ? matched.length : ranked.length,
    connections: matched.slice(0, Math.max(limit, 0)),
  };
}

function compactUsername(value: string) {
  return value.toLowerCase().replace(/[@._\s-]/g, '');
}

function personMatchesQuery(
  person: {
    name: string | null;
    surname: string | null;
    nickname: string | null;
    slug: string | null;
  },
  needle: string,
) {
  const fields = [person.name, person.surname, person.nickname, person.slug]
    .filter((part): part is string => Boolean(part?.trim()))
    .map((part) => part.toLowerCase());
  if (fields.join(' ').includes(needle)) return true;
  const compact = compactUsername(needle);
  if (!compact) return false;
  return fields.some((part) => compactUsername(part).includes(compact));
}

/**
 * For each focus person, the other people who share at least one of these
 * spaces with them, closest overlap first. The caller and space actors are
 * left out. A person with no overlap is omitted.
 */
export function peerNamesByPerson({
  callerPersonId,
  membersBySpace,
  people,
  spaceActorSubPrefix,
  focusPersonIds,
  limit,
}: {
  callerPersonId: number;
  membersBySpace: ReadonlyArray<{
    spaceId: number;
    addresses: readonly string[];
  }>;
  people: readonly SharedSpacePerson[];
  spaceActorSubPrefix: string;
  focusPersonIds: readonly number[];
  limit: number;
}): Map<number, string[]> {
  const cap = Math.max(limit, 0);
  const focus = new Set(focusPersonIds);
  const spaceIdsByAddress = new Map<string, Set<number>>();
  for (const space of membersBySpace) {
    const seenInSpace = new Set<string>();
    for (const raw of space.addresses) {
      const key = raw.trim().toLowerCase();
      if (!key || seenInSpace.has(key)) continue;
      seenInSpace.add(key);
      const spaceIds = spaceIdsByAddress.get(key) ?? new Set<number>();
      spaceIds.add(space.spaceId);
      spaceIdsByAddress.set(key, spaceIds);
    }
  }

  const roster: Array<{
    id: number;
    label: string;
    spaceIds: Set<number>;
  }> = [];
  const seenIds = new Set<number>();
  for (const person of people) {
    if (person.id === callerPersonId || seenIds.has(person.id)) continue;
    if (person.sub?.startsWith(spaceActorSubPrefix)) continue;
    const key = person.address?.trim().toLowerCase();
    if (!key) continue;
    const spaceIds = spaceIdsByAddress.get(key);
    if (!spaceIds || spaceIds.size === 0) continue;
    const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
    const label = full || person.nickname?.trim() || '';
    if (!label) continue;
    seenIds.add(person.id);
    roster.push({ id: person.id, label, spaceIds });
  }

  const peers = new Map<number, string[]>();
  if (cap === 0) return peers;
  for (const person of roster) {
    if (!focus.has(person.id)) continue;
    const ranked = roster
      .filter((other) => other.id !== person.id)
      .map((other) => {
        let overlap = 0;
        for (const spaceId of person.spaceIds) {
          if (other.spaceIds.has(spaceId)) overlap += 1;
        }
        return { label: other.label, overlap, id: other.id };
      })
      .filter((other) => other.overlap > 0)
      .sort(
        (left, right) => right.overlap - left.overlap || left.id - right.id,
      );
    const names = ranked.slice(0, cap).map((other) => other.label);
    if (names.length > 0) peers.set(person.id, names);
  }
  return peers;
}

export type DatedAttentionItem = MemberAttentionItem & { at: string };

/**
 * Newest item from each space first, then any remaining newest items.
 * A busy space cannot crowd out notifications from the caller's other spaces.
 */
export function pickNotificationsAcrossSpaces(
  items: readonly DatedAttentionItem[],
  limit: number,
): MemberAttentionItem[] {
  const cap = Math.max(limit, 0);
  if (cap === 0 || items.length === 0) return [];

  const sorted = [...items].sort((left, right) => {
    if (left.at !== right.at) return left.at < right.at ? 1 : -1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });

  const picked: DatedAttentionItem[] = [];
  const seenSpaces = new Set<string>();
  for (const item of sorted) {
    if (picked.length >= cap) break;
    if (seenSpaces.has(item.spaceSlug)) continue;
    seenSpaces.add(item.spaceSlug);
    picked.push(item);
  }

  if (picked.length < cap) {
    const pickedIds = new Set(picked.map((item) => item.id));
    for (const item of sorted) {
      if (picked.length >= cap) break;
      if (pickedIds.has(item.id)) continue;
      picked.push(item);
    }
  }

  return picked.map(({ at, ...item }) => ({ ...item, at }));
}

/** Every recent item, newest first. A new proposal is not hidden behind an older one. */
export function recentNotifications(
  items: readonly DatedAttentionItem[],
  limit: number,
): MemberAttentionItem[] {
  const cap = Math.max(limit, 0);
  if (cap === 0 || items.length === 0) return [];
  return [...items]
    .sort((left, right) => {
      if (left.at !== right.at) return left.at < right.at ? 1 : -1;
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    })
    .slice(0, cap)
    .map(({ at, ...item }) => ({ ...item, at }));
}

export type NetworkCapitalAsk = {
  id: number;
  slug: string | null;
  title: string;
  excerpt: string;
  state: string | null;
  spaceSlug: string;
  spaceTitle: string;
  createdAt: string;
};
