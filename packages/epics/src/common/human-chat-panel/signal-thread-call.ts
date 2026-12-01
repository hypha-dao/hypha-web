export type SignalThreadCallPlan =
  | { action: 'refuse'; reason: 'not-signal' | 'other-room' }
  | { action: 'start'; roomId: string }
  | { action: 'ensure-then-start' };

export class SignalThreadCallAborted extends Error {
  readonly name = 'SignalThreadCallAborted';
  constructor() {
    super('Signal thread call selection changed');
  }
}

/**
 * A persisted signal room with no Matrix type is a legacy signal room.
 * Any other Hypha room type (space, DM, group, proposal, …) is not this signal.
 */
export function signalCallRoomIsOwned(
  roomType: string | null | undefined,
  ownedRoomType: string,
): boolean {
  if (!roomType) return true;
  return roomType === ownedRoomType;
}

/**
 * Each signal calls in its own room. A signal with no room yet does not refuse: the caller asks
 * the server for the signal's room (the stored one, or one linked now) and starts there. A stored
 * room is never replaced (#2837): when it is known to be another chat (the space room, or a room
 * of another Hypha type), the call refuses.
 */
export function planSignalThreadCall({
  isSignalThread,
  signalSlug,
  coherenceRoomId,
  coherenceRoomType,
  ownedRoomType,
  spaceRoomId,
}: {
  isSignalThread: boolean;
  signalSlug?: string | null;
  coherenceRoomId?: string | null;
  coherenceRoomType?: string | null;
  /** Matrix `m.room.create` type of a signal discussion room. */
  ownedRoomType: string;
  spaceRoomId?: string | null;
}): SignalThreadCallPlan {
  const slug = signalSlug?.trim() ?? '';
  if (!isSignalThread || !slug) {
    return { action: 'refuse', reason: 'not-signal' };
  }
  const coherence = coherenceRoomId?.trim() || '';
  if (!coherence) return { action: 'ensure-then-start' };
  const space = spaceRoomId?.trim() || '';
  if (
    (space && coherence === space) ||
    !signalCallRoomIsOwned(coherenceRoomType, ownedRoomType)
  ) {
    return { action: 'refuse', reason: 'other-room' };
  }
  return { action: 'start', roomId: coherence };
}

/**
 * The room a signal call may start in. Throws for an empty id or the space room. Never returns a
 * forbidden id.
 */
export function assertSignalCallRoom({
  roomId,
  spaceRoomId,
}: {
  roomId: string;
  spaceRoomId?: string | null;
}): string {
  const id = roomId.trim();
  if (!id) throw new Error('Signal call requires a Matrix room');
  const space = spaceRoomId?.trim() || '';
  if (space && id === space) {
    throw new Error('Signal call must not use the space room');
  }
  return id;
}

/**
 * The room the server gave for a call on a signal that had none here (#2837). Throws, so the call
 * does not start, for an empty id, the space room, a room this client does not have yet (its kind
 * is not known), or a room of another kind.
 */
export function assertEnsuredSignalCallRoom({
  roomId,
  spaceRoomId,
  ownedRoomType,
  readRoom,
}: {
  roomId: string;
  spaceRoomId?: string | null;
  ownedRoomType: string;
  readRoom: (roomId: string) => { type: string | null } | null;
}): string {
  const id = assertSignalCallRoom({ roomId, spaceRoomId });
  const room = readRoom(id);
  if (!room) throw new Error('Signal call room is not available yet');
  if (!signalCallRoomIsOwned(room.type, ownedRoomType)) {
    throw new Error('Signal call must not use another chat');
  }
  return id;
}

/**
 * One in-flight request per signal slug: simultaneous callers share it. Nothing is kept after it
 * settles or times out, so a later call asks again and gets the room the server has now (#2837).
 */
export function shareSignalRoomRequest<T>(
  inFlight: Map<string, Promise<T>>,
  slug: string,
  request: () => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const pending = inFlight.get(slug);
  if (pending) return pending;
  const started = new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Signal room open timed out')),
      timeoutMs,
    );
    request()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
  inFlight.set(slug, started);
  const clear = () => {
    if (inFlight.get(slug) === started) inFlight.delete(slug);
  };
  started.then(clear, clear);
  return started;
}

/**
 * Join the signal room when this client is not already in it, then start.
 * `ensureRoom` must persist the room before resolving. A changed selection
 * (`isCurrent` false) skips start and does not join a room the user left.
 */
export async function runSignalThreadCallPlan({
  plan,
  ensureRoom,
  joinRoom,
  currentRoomId,
  onStart,
  isCurrent,
}: {
  plan: SignalThreadCallPlan;
  ensureRoom: () => Promise<string>;
  joinRoom?: (roomId: string) => Promise<void>;
  currentRoomId?: string | null;
  onStart: (roomId: string) => void;
  isCurrent?: () => boolean;
}): Promise<void> {
  if (plan.action === 'refuse') return;
  const current = () => (isCurrent ? isCurrent() : true);
  if (!current()) return;

  const target =
    plan.action === 'start' ? plan.roomId.trim() : (await ensureRoom()).trim();
  if (!target) throw new Error('Signal call requires a Matrix room');
  if (!current()) return;

  const alreadyHere = (currentRoomId?.trim() || '') === target;
  if (!alreadyHere && joinRoom) {
    await joinRoom(target);
    if (!current()) return;
  }
  onStart(target);
}

/** Call chrome, including a signal thread whose room does not exist yet. */
export function signalCallChromeAllowed({
  isMatrixAvailable,
  isMatrixAuthenticated,
  isSpaceMember,
  isDirectConversation,
  roomId,
  isStartConversation,
  isSignalCallThread,
  blockSpaceChatForMembership,
}: {
  isMatrixAvailable: boolean;
  isMatrixAuthenticated: boolean;
  isSpaceMember: boolean;
  isDirectConversation: boolean;
  roomId?: string | null;
  isStartConversation: boolean;
  isSignalCallThread: boolean;
  blockSpaceChatForMembership: boolean;
}): boolean {
  if (blockSpaceChatForMembership) return false;
  if (!isMatrixAvailable || !isMatrixAuthenticated) return false;
  if (!isSpaceMember && !isDirectConversation) return false;
  return Boolean(roomId?.trim()) || isStartConversation || isSignalCallThread;
}

/**
 * Space, proposal, and context chats keep their toolbar. A coherence slug is
 * a signal call only when it is that signal's private thread — not a public
 * or space-slug room.
 */
export function showSignalCallToolbar({
  showSidebarCallChrome,
  isSignalThread,
  isSignalCallThread,
}: {
  showSidebarCallChrome: boolean;
  isSignalThread: boolean;
  isSignalCallThread: boolean;
}): boolean {
  return showSidebarCallChrome && (!isSignalThread || isSignalCallThread);
}
