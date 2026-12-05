/**
 * The per-person attention map (#2864): chat mentions the person has not answered yet, one entry
 * per room. It lives in the person's own Matrix account data under `io.hypha.attention`, written
 * as that person by the Application Service when the receiver sees a mention, and cleared when
 * the person writes or reacts in that room afterwards. It is not Matrix's unread state: receipts,
 * the "New" label and unread badges never touch it, and it touches none of them.
 *
 * Pure functions only; the HTTP side is `server/attention-store.ts`.
 */

export const ATTENTION_ACCOUNT_DATA_TYPE = 'io.hypha.attention';

/** Entries older than this are dropped whenever the map is written. */
export const ATTENTION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type AttentionEntry = {
  /** The Matrix event that mentioned the person (the newest one in that room). */
  eventId: string;
  /** `origin_server_ts` of that event, in ms since epoch. */
  ts: number;
};

export type AttentionMap = {
  rooms: Record<string, AttentionEntry>;
};

export const emptyAttentionMap = (): AttentionMap => ({ rooms: {} });

/** Reads account-data content defensively: anything malformed is skipped, never thrown. */
export function parseAttentionMap(raw: unknown): AttentionMap {
  const out = emptyAttentionMap();
  if (!raw || typeof raw !== 'object') return out;
  const rooms = (raw as { rooms?: unknown }).rooms;
  if (!rooms || typeof rooms !== 'object' || Array.isArray(rooms)) return out;
  for (const [roomId, value] of Object.entries(rooms)) {
    if (!roomId.startsWith('!') || !value || typeof value !== 'object') {
      continue;
    }
    const eventId = (value as { eventId?: unknown }).eventId;
    const ts = (value as { ts?: unknown }).ts;
    if (typeof eventId !== 'string' || !eventId) continue;
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) continue;
    out.rooms[roomId] = { eventId, ts };
  }
  return out;
}

function pruned(map: AttentionMap, now: number): AttentionMap {
  const rooms: Record<string, AttentionEntry> = {};
  for (const [roomId, entry] of Object.entries(map.rooms)) {
    if (now - entry.ts <= ATTENTION_MAX_AGE_MS) rooms[roomId] = entry;
  }
  return { rooms };
}

/**
 * Records a mention in a room. A newer mention replaces an older one; an older or equal one
 * (a replay) changes nothing. Old entries are dropped on the way.
 */
export function withMention(
  map: AttentionMap,
  mention: { roomId: string; eventId: string; ts: number },
  now: number,
): { map: AttentionMap; changed: boolean } {
  const next = pruned(map, now);
  const pruneChanged =
    Object.keys(next.rooms).length !== Object.keys(map.rooms).length;
  if (now - mention.ts > ATTENTION_MAX_AGE_MS) {
    return { map: next, changed: pruneChanged };
  }
  const current = next.rooms[mention.roomId];
  if (current && current.ts >= mention.ts) {
    return { map: next, changed: pruneChanged };
  }
  next.rooms[mention.roomId] = { eventId: mention.eventId, ts: mention.ts };
  return { map: next, changed: true };
}

/**
 * The person wrote or reacted in a room: their entry there ends, if it is not newer than this
 * response (a response replayed out of order never clears a later mention). Old entries are
 * dropped on the way.
 */
export function withResponse(
  map: AttentionMap,
  response: { roomId: string; eventId: string; ts: number },
  now: number,
): { map: AttentionMap; changed: boolean } {
  const next = pruned(map, now);
  let changed =
    Object.keys(next.rooms).length !== Object.keys(map.rooms).length;
  const current = next.rooms[response.roomId];
  if (
    current &&
    current.eventId !== response.eventId &&
    current.ts <= response.ts
  ) {
    delete next.rooms[response.roomId];
    changed = true;
  }
  return { map: next, changed };
}

/** The live entries of a map as a list, for the signals list. */
export function attentionEntries(
  map: AttentionMap,
  now: number,
): { roomId: string; ts: number }[] {
  return Object.entries(pruned(map, now).rooms).map(([roomId, entry]) => ({
    roomId,
    ts: entry.ts,
  }));
}
