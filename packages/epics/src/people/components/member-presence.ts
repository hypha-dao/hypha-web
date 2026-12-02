/** Discord-like presence on Hypha, backed by Matrix. */
export type PresenceLevel = 'active' | 'idle' | 'offline';

export function presenceRank(level: PresenceLevel): number {
  if (level === 'active') return 0;
  if (level === 'idle') return 1;
  return 2;
}

/** A message this recent means the person is at the keyboard. */
const RECENT_ACTIVE_MS = 5 * 60 * 1000;
/** Still around, but not in the last few minutes. */
const RECENT_IDLE_MS = 30 * 60 * 1000;
/** How many live events to scan per room when presence itself is missing. */
const ACTIVITY_SCAN = 40;
/**
 * After the homeserver rejects presence reads (401/403), skip further
 * `/presence` calls for a while. One unauthorized response was fanning out
 * into a console error per person.
 */
const PRESENCE_READ_PAUSE_MS = 2 * 60 * 1000;
let presenceReadsPausedUntil = 0;
let presenceReadsPausedClient: object | null = null;

export function matrixPresenceReadsPaused(
  client: object,
  now = Date.now(),
): boolean {
  return presenceReadsPausedClient === client && now < presenceReadsPausedUntil;
}

/** Test-only. Production pause state must not leak across cases. */
export function resetPresenceReadPauseForTests(): void {
  presenceReadsPausedUntil = 0;
  presenceReadsPausedClient = null;
}

function presenceHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const status = (error as { httpStatus?: unknown; statusCode?: unknown })
    .httpStatus;
  if (typeof status === 'number') return status;
  const fallback = (error as { statusCode?: unknown }).statusCode;
  return typeof fallback === 'number' ? fallback : null;
}

function notePresenceReadFailure(
  client: object,
  error: unknown,
  now: number,
): void {
  const status = presenceHttpStatus(error);
  if (status !== 401 && status !== 403) return;
  presenceReadsPausedClient = client;
  presenceReadsPausedUntil = now + PRESENCE_READ_PAUSE_MS;
}

/**
 * Matrix `online` + active → green. `unavailable`, or online but not
 * currently active → yellow. A recent `last_active_ago` still counts when
 * the homeserver has already flipped the flag to offline.
 */
export function presenceFromMatrixStatus(status: {
  presence?: string | null;
  currently_active?: boolean | null;
  last_active_ago?: number | null;
}): PresenceLevel {
  const presence = status.presence?.trim().toLowerCase() ?? '';
  if (presence === 'unavailable') return 'idle';
  if (presence === 'online') {
    if (status.currently_active === false) return 'idle';
    return 'active';
  }
  const ago = status.last_active_ago;
  if (typeof ago === 'number' && ago > 0) {
    if (ago <= RECENT_ACTIVE_MS) return 'active';
    if (ago <= RECENT_IDLE_MS) return 'idle';
  }
  return 'offline';
}

/** The more present of the two. Unknown levels are ignored. */
export function preferPresence(
  levels: readonly (PresenceLevel | null | undefined)[],
): PresenceLevel {
  let best: PresenceLevel = 'offline';
  for (const level of levels) {
    if (!level) continue;
    if (presenceRank(level) < presenceRank(best)) best = level;
  }
  return best;
}

/**
 * Combine person-id and MXID registry probes. A direct Matrix id that says
 * online must win over a lagged/missing person→MXID batch that still reads
 * offline (Messages list vs open-DM header mismatch).
 */
export function resolveRegisteredPresence(
  byPerson: PresenceLevel | null | undefined,
  byMatrix: PresenceLevel | null | undefined,
): PresenceLevel | null {
  if (byPerson == null && byMatrix == null) return null;
  return preferPresence([byPerson, byMatrix]);
}

export function presenceFromRecency(
  lastTs: number | null | undefined,
  now = Date.now(),
): PresenceLevel | null {
  if (lastTs == null || !Number.isFinite(lastTs) || lastTs <= 0) return null;
  const ago = now - lastTs;
  if (ago <= RECENT_ACTIVE_MS) return 'active';
  if (ago <= RECENT_IDLE_MS) return 'idle';
  return null;
}

type PresenceEvent = {
  getSender?: () => string | undefined;
  getTs?: () => number;
  getType?: () => string;
};

type PresenceClient = {
  getPresence: (userId: string) => Promise<{
    presence?: string | null;
    currently_active?: boolean | null;
    last_active_ago?: number | null;
  }>;
  getUserId?: () => string | null;
  getUser?: (userId: string) => {
    presence?: string;
    currentlyActive?: boolean;
    lastPresenceTs?: number;
    lastActiveAgo?: number;
    getLastActiveTs?: () => number;
  } | null;
  getRooms?: () => Array<{
    getLiveTimeline?: () => { getEvents?: () => PresenceEvent[] };
  }>;
};

/** Presence plus a last-active timestamp for DM header copy. */
export type MemberPresenceDetail = {
  level: PresenceLevel;
  /**
   * Matrix presence only (live + cached + self) — ignores message-recency.
   * Used for the DM "online" subtitle so a recent message cannot outrank
   * an explicit homeserver `offline` status.
   */
  matrixLevel: PresenceLevel | null;
  /** Absolute ms of last activity when known. */
  lastActiveAt: number | null;
  /** False when the homeserver gave no usable presence signal. */
  known: boolean;
};

/** Header line for a DM peer. Hidden when we have nothing trustworthy. */
export type PeerLastSeenLine =
  | { kind: 'online' }
  | { kind: 'lastSeenAt'; at: number }
  | { kind: 'hidden' };

function lastActiveAtFromStatus(
  status: {
    last_active_ago?: number | null;
  },
  now: number,
): number | null {
  const ago = status.last_active_ago;
  if (typeof ago !== 'number' || !Number.isFinite(ago) || ago < 0) return null;
  return now - ago;
}

function cachedLastActiveAt(
  client: PresenceClient,
  matrixUserId: string,
  now: number,
): number | null {
  const known = client.getUser?.(matrixUserId);
  if (!known) return null;
  const fromMethod = known.getLastActiveTs?.();
  if (typeof fromMethod === 'number' && fromMethod > 0) return fromMethod;
  if (
    typeof known.lastActiveAgo === 'number' &&
    Number.isFinite(known.lastActiveAgo) &&
    known.lastActiveAgo >= 0 &&
    known.lastPresenceTs
  ) {
    return now - known.lastActiveAgo;
  }
  // `lastPresenceTs` is when we received the presence event, not the peer's
  // last activity — never surface it as "last seen".
  return null;
}

/**
 * Pick the chat-header line from a presence detail. Online only when Matrix
 * itself reports active; otherwise last seen when we have a timestamp.
 */
export function peerLastSeenLine(
  detail: MemberPresenceDetail | null | undefined,
): PeerLastSeenLine {
  if (!detail || !detail.known) return { kind: 'hidden' };
  if (detail.matrixLevel === 'active') return { kind: 'online' };
  if (detail.lastActiveAt != null && detail.lastActiveAt > 0) {
    return { kind: 'lastSeenAt', at: detail.lastActiveAt };
  }
  return { kind: 'hidden' };
}

function cachedPresence(
  client: PresenceClient,
  matrixUserId: string,
): PresenceLevel | null {
  const known = client.getUser?.(matrixUserId);
  // An untouched user record defaults to offline and is not evidence.
  if (!known?.lastPresenceTs) return null;
  return presenceFromMatrixStatus({
    presence: known.presence,
    currently_active: known.currentlyActive,
  });
}

/** Latest human message from this account across joined rooms. */
export function latestMessageTs(
  client: Pick<PresenceClient, 'getRooms'>,
  matrixUserId: string,
): number | null {
  const rooms = client.getRooms?.() ?? [];
  let latest = 0;
  for (const room of rooms) {
    const events = room.getLiveTimeline?.().getEvents?.() ?? [];
    const start = Math.max(0, events.length - ACTIVITY_SCAN);
    for (let index = events.length - 1; index >= start; index -= 1) {
      const event = events[index];
      if (event?.getSender?.() !== matrixUserId) continue;
      if (event.getType?.() !== 'm.room.message') break;
      const ts = event.getTs?.() ?? 0;
      if (ts > latest) latest = ts;
      break;
    }
  }
  return latest > 0 ? latest : null;
}

/**
 * Live presence, a presence event already in sync, a recent message, and
 * this signed-in session. An empty homeserver answer must not hide a
 * stronger signal — that is what left every light off.
 */
export async function readMemberPresence(
  client: PresenceClient,
  matrixUserId: string,
  now = Date.now(),
): Promise<PresenceLevel> {
  const detail = await readMemberPresenceDetail(client, matrixUserId, now);
  return detail.level;
}

/**
 * Presence level plus last-active time for DM “online / last seen” copy.
 * `known` is false only when every Matrix probe failed and nothing is cached.
 */
export async function readMemberPresenceDetail(
  client: PresenceClient,
  matrixUserId: string,
  now = Date.now(),
): Promise<MemberPresenceDetail> {
  let liveStatus: {
    presence?: string | null;
    currently_active?: boolean | null;
    last_active_ago?: number | null;
  } | null = null;
  if (!matrixPresenceReadsPaused(client, now)) {
    try {
      liveStatus = await client.getPresence(matrixUserId);
    } catch (error) {
      notePresenceReadFailure(client, error, now);
      liveStatus = null;
    }
  }
  const live = liveStatus ? presenceFromMatrixStatus(liveStatus) : null;
  const cached = cachedPresence(client, matrixUserId);
  const messageTs = latestMessageTs(client, matrixUserId);
  const fromMessages = presenceFromRecency(messageTs, now);
  const self =
    client.getUserId?.() === matrixUserId ? ('active' as const) : null;
  // Dots still use message recency. Header "online" uses Matrix only so a
  // recent message cannot outrank an explicit offline status. A successful
  // live probe also outranks a stale cached `active` — otherwise the DM
  // subtitle can stay "online" after the homeserver already says offline.
  // Last-seen prefers Matrix `last_active_ago`, then the latest message when
  // presence is already known (so a failed probe never invents a time).
  const matrixLevel =
    liveStatus != null
      ? preferPresence([live, self])
      : preferPresence([cached, self]);
  const level = preferPresence([live, cached, fromMessages, self]);
  const presenceKnown = Boolean(liveStatus || cached || self);
  const lastActiveAt =
    (liveStatus ? lastActiveAtFromStatus(liveStatus, now) : null) ??
    cachedLastActiveAt(client, matrixUserId, now) ??
    (presenceKnown && messageTs != null && messageTs > 0 ? messageTs : null);
  // Successful getPresence (even offline) is always known. A failed probe
  // with no cache stays unknown so the header stays empty.
  if (presenceKnown) {
    return {
      level,
      matrixLevel,
      lastActiveAt,
      known: true,
    };
  }
  return { level, matrixLevel: null, lastActiveAt: null, known: false };
}

/**
 * Most recently active first. A live presence with no timestamp still counts
 * as active now, then idle, then unseen.
 */
export function sortByMostRecentlyActive<T extends { id: number }>(
  people: readonly T[],
  presence: ReadonlyMap<number, PresenceLevel>,
  lastActiveAt: ReadonlyMap<number, number | null>,
  now = Date.now(),
): T[] {
  const recency = (id: number) => {
    const at = lastActiveAt.get(id);
    if (at != null && at > 0) return at;
    const level = presence.get(id) ?? 'offline';
    if (level === 'active') return now;
    if (level === 'idle') return now - RECENT_IDLE_MS;
    return 0;
  };
  return people
    .map((person, index) => ({ person, index }))
    .sort((left, right) => {
      const byTime = recency(right.person.id) - recency(left.person.id);
      if (byTime !== 0) return byTime;
      const byPresence =
        presenceRank(presence.get(left.person.id) ?? 'offline') -
        presenceRank(presence.get(right.person.id) ?? 'offline');
      if (byPresence !== 0) return byPresence;
      return left.index - right.index;
    })
    .map((entry) => entry.person);
}

export function sortByPresenceThenShared<
  T extends { id: number; sharedSpaceCount: number },
>(people: readonly T[], presence: ReadonlyMap<number, PresenceLevel>): T[] {
  return [...people].sort((left, right) => {
    const byPresence =
      presenceRank(presence.get(left.id) ?? 'offline') -
      presenceRank(presence.get(right.id) ?? 'offline');
    if (byPresence !== 0) return byPresence;
    const byShared = right.sharedSpaceCount - left.sharedSpaceCount;
    if (byShared !== 0) return byShared;
    return left.id - right.id;
  });
}

export function sortByRecencyThenPresence<
  T extends {
    lastTs: number | null;
    person: { id: number };
    name: string;
    unread?: number;
  },
>(rows: readonly T[], presence: ReadonlyMap<number, PresenceLevel>): T[] {
  return [...rows].sort((left, right) => {
    const byUnread = (right.unread ?? 0) - (left.unread ?? 0);
    if (byUnread !== 0) return byUnread;
    const byTime = (right.lastTs ?? 0) - (left.lastTs ?? 0);
    if (byTime !== 0) return byTime;
    const byPresence =
      presenceRank(presence.get(left.person.id) ?? 'offline') -
      presenceRank(presence.get(right.person.id) ?? 'offline');
    if (byPresence !== 0) return byPresence;
    return left.name.localeCompare(right.name);
  });
}
