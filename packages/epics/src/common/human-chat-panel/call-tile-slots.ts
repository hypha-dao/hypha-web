/**
 * Stable tile slots for the call stage (#2597). A slot key is what a tile is mounted under, so
 * it must not change when the participant behind it reconnects with a new identity, when a
 * placeholder is replaced by the real feed, or when other people join and leave.
 *
 * Pure reducer, clock injected (`now`, in ms): no timers, no `Date.now()`.
 */

/** How long a vacated slot waits for its user to come back with a new identity. */
export const TILE_SLOT_GRACE_MS = 15_000;

export type SlotParticipant = {
  /** LiveKit identity (`matrixUserId:tabId`); survives a full reconnect, a new tab gets a new one. */
  identity: string;
  userId: string;
  hasFeed: boolean;
};

export type TileSlot = {
  /** Stable React key of the tile. */
  key: string;
  userId: string;
  /** Null for a roster-only placeholder (listed in the room state, no LiveKit participant yet). */
  identity: string | null;
  hasFeed: boolean;
  /** When the participant behind the slot disappeared; null while present (or placeholder). */
  vacantSince: number | null;
};

export type TileSlotsState = {
  slots: TileSlot[];
  nextId: number;
  /**
   * Users whose slot expired after the grace while the roster still lists them (a stale room
   * state): no placeholder is made for them until they leave the roster or a participant returns.
   */
  suppressed: string[];
};

export type TileSlotsInput = {
  /** Ordered participants of the call (the order of the stage). */
  participants: readonly SlotParticipant[];
  /** Matrix user ids listed as in the call by the room state. */
  rosterUserIds: readonly string[];
  now: number;
};

export const INITIAL_TILE_SLOTS: TileSlotsState = {
  slots: [],
  nextId: 1,
  suppressed: [],
};

export function reduceTileSlots(
  prev: TileSlotsState,
  input: TileSlotsInput,
): TileSlotsState {
  const { participants, rosterUserIds, now } = input;
  const roster = new Set(rosterUserIds.filter(Boolean));
  const byIdentity = new Map(participants.map((p) => [p.identity, p]));
  let nextId = prev.nextId;
  let slots: TileSlot[] = prev.slots.map((slot) => ({ ...slot }));

  /** 1. Same identity keeps its slot. */
  const matched = new Set<string>();
  for (const slot of slots) {
    if (slot.identity === null) continue;
    const p = byIdentity.get(slot.identity);
    if (p) {
      slot.userId = p.userId;
      slot.hasFeed = p.hasFeed;
      slot.vacantSince = null;
      matched.add(p.identity);
    } else {
      slot.hasFeed = false;
      if (slot.vacantSince === null) slot.vacantSince = now;
    }
  }

  /** 2. A returning user (new identity) or a placeholder's user takes over their vacant slot. */
  const takenSlots = new Set<string>();
  const unmatched = participants.filter((p) => !matched.has(p.identity));
  const stillUnmatched: SlotParticipant[] = [];
  for (const p of unmatched) {
    const inheritor =
      p.userId === ''
        ? undefined
        : slots.find(
            (slot) =>
              !takenSlots.has(slot.key) &&
              slot.userId === p.userId &&
              (slot.identity === null ||
                (slot.vacantSince !== null &&
                  now - slot.vacantSince <= TILE_SLOT_GRACE_MS)),
          );
    if (!inheritor) {
      stillUnmatched.push(p);
      continue;
    }
    takenSlots.add(inheritor.key);
    inheritor.identity = p.identity;
    inheritor.hasFeed = p.hasFeed;
    inheritor.vacantSince = null;
  }

  /** 3. Everyone else is new: two sessions of one user get two slots. */
  for (const p of stillUnmatched) {
    slots.push({
      key: `slot-${nextId}`,
      userId: p.userId,
      identity: p.identity,
      hasFeed: p.hasFeed,
      vacantSince: null,
    });
    nextId += 1;
  }

  /** 4. Vacant slots: gone at once when the roster dropped the user, else after the grace. */
  const suppressed = new Set(prev.suppressed);
  slots = slots.filter((slot) => {
    if (slot.identity === null) return roster.has(slot.userId);
    if (slot.vacantSince === null) return true;
    if (!roster.has(slot.userId)) return false;
    if (now - slot.vacantSince > TILE_SLOT_GRACE_MS) {
      suppressed.add(slot.userId);
      return false;
    }
    return true;
  });

  /** 5. Roster-only users get a placeholder slot (in roster order, after the existing slots). */
  const presentUserIds = new Set(slots.map((slot) => slot.userId));
  for (const userId of rosterUserIds) {
    if (!userId || presentUserIds.has(userId) || suppressed.has(userId)) {
      continue;
    }
    presentUserIds.add(userId);
    slots.push({
      key: `slot-${nextId}`,
      userId,
      identity: null,
      hasFeed: false,
      vacantSince: null,
    });
    nextId += 1;
  }

  /** A suppression ends once the roster drops the user or a participant is back. */
  const liveUserIds = new Set(participants.map((p) => p.userId));
  const nextSuppressed = [...suppressed].filter(
    (userId) => roster.has(userId) && !liveUserIds.has(userId),
  );

  return { slots, nextId, suppressed: nextSuppressed };
}

/** Slot keys in stage order. */
export function tileSlotKeys(state: TileSlotsState): string[] {
  return state.slots.map((slot) => slot.key);
}
