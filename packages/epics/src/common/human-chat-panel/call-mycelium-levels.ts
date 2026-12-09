/**
 * Voice levels for the mycelium layout (#2597 Step E): how alive each tile's edge is.
 *
 * The cheapest robust source is used: LiveKit already knows `participant.audioLevel` and
 * `isSpeaking` for everyone in the room, so nothing here opens an `AudioContext`. The values are
 * read once per animation frame by `call-mycelium-engine.ts` (never through React state) and
 * smoothed with an envelope: fast attack, slow release, so a voice lights up at once and fades.
 *
 * Everything is pure or reads plain fields: no clock, no randomness.
 */

/** What is read of a LiveKit participant (structural: the real class and test fakes both fit). */
export type CallMyceliumParticipantLike = {
  identity?: string;
  audioLevel?: number;
  isSpeaking?: boolean;
};

/** What is read of a LiveKit room. */
export type CallMyceliumRoomLike = {
  localParticipant?: CallMyceliumParticipantLike | null;
  remoteParticipants?: {
    values(): Iterable<CallMyceliumParticipantLike>;
  } | null;
};

/** A stage tile, as far as the levels care: its key and the feed that carries the identity. */
export type CallMyceliumTileLike = {
  key: string;
  feed?: unknown;
};

/**
 * Level of a tile, 0..1 and already shaped, or `null` when nothing is known about it (the layer
 * then falls back to the active speaker).
 */
export type CallMyceliumLevelSource = (
  tileKey: string,
  nowMs: number,
) => number | null;

export const CALL_MYCELIUM_ATTACK_MS = 70;
export const CALL_MYCELIUM_RELEASE_MS = 650;
/** Level given to the active speaker when no measured level is known. */
export const CALL_MYCELIUM_SPEAKER_FALLBACK_LEVEL = 0.62;
/**
 * LiveKit's `audioLevel` of normal speech sits around 0.02 to 0.3: lifted before the square root,
 * so a member talking at a normal volume reaches a clear glow (0.04 -> 0.3, 0.25 -> 0.75).
 */
const LEVEL_GAIN = 2.25;

/** Floor while LiveKit says "speaking" but reports no level yet. */
const SPEAKING_FLOOR = 0.35;

export function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/**
 * LiveKit levels are linear and small for normal speech (about 0.02 to 0.3): the square root
 * spreads them over the range the drawing uses.
 */
export function shapeCallMyceliumLevel(
  audioLevel: number | null | undefined,
  isSpeaking = false,
): number {
  const shaped = Math.sqrt(clamp01((audioLevel ?? 0) * LEVEL_GAIN));
  return clamp01(Math.max(shaped, isSpeaking ? SPEAKING_FLOOR : 0));
}

/**
 * One step of the envelope: towards `target` with the attack constant when rising and the
 * release constant when falling. Frame-rate independent; never overshoots; stays in 0..1.
 */
export function stepCallMyceliumEnvelope(
  current: number,
  target: number,
  dtMs: number,
): number {
  const from = clamp01(current);
  const to = clamp01(target);
  if (!(dtMs > 0)) return from;
  const tau = to > from ? CALL_MYCELIUM_ATTACK_MS : CALL_MYCELIUM_RELEASE_MS;
  const next = from + (to - from) * (1 - Math.exp(-dtMs / tau));
  /** Settle: no endless tail of tiny writes. */
  return Math.abs(to - next) < 0.002 ? to : clamp01(next);
}

function identityOfFeed(feed: unknown): string {
  const identity = (feed as { identity?: unknown } | null | undefined)
    ?.identity;
  return typeof identity === 'string' ? identity : '';
}

/** Tile key -> LiveKit identity, for the tiles that carry a feed. */
export function callMyceliumIdentities(
  tiles: readonly CallMyceliumTileLike[] | null | undefined,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const tile of tiles ?? []) {
    const identity = identityOfFeed(tile.feed);
    if (identity) out.set(tile.key, identity);
  }
  return out;
}

/**
 * Levels from a LiveKit room. Participants are looked up by identity and remembered for half a
 * second, so a reconnect (same identity, new participant object) is picked up without anybody
 * telling this source.
 */
export function createCallMyceliumRoomLevelSource(
  room: CallMyceliumRoomLike | null | undefined,
  identities: ReadonlyMap<string, string>,
): CallMyceliumLevelSource {
  const known = new Map<string, CallMyceliumParticipantLike>();
  let lastScanMs = -Infinity;

  const find = (
    identity: string,
    nowMs: number,
  ): CallMyceliumParticipantLike | null => {
    const local = room?.localParticipant;
    if (local && local.identity === identity) return local;
    /**
     * The room is rescanned at most twice a second (19 tiles, 60 frames a second), hit or miss: a
     * reconnect keeps the identity but brings a new participant object, and the old one never
     * updates its level again.
     */
    if (nowMs - lastScanMs < 500) return known.get(identity) ?? null;
    lastScanMs = nowMs;
    known.clear();
    for (const participant of room?.remoteParticipants?.values() ?? []) {
      if (participant.identity) known.set(participant.identity, participant);
    }
    return known.get(identity) ?? null;
  };

  return (tileKey, nowMs) => {
    if (!room) return null;
    const identity = identities.get(tileKey);
    if (!identity) return null;
    const participant = find(identity, nowMs);
    if (!participant || typeof participant.audioLevel !== 'number') return null;
    return shapeCallMyceliumLevel(
      participant.audioLevel,
      participant.isSpeaking === true,
    );
  };
}

/**
 * Invented levels for the local preview (`?levels=demo`): each tile "talks" in bursts of its own
 * rhythm, a pure function of the tile's order and the time.
 */
export function callMyceliumDemoLevel(index: number, nowMs: number): number {
  const t = nowMs / 1000;
  const turn = Math.sin(t * 0.55 + index * 2.1) + Math.sin(t * 0.21 + index);
  if (turn < 0.55) return 0;
  const syllables = 0.55 + 0.45 * Math.sin(t * 9.5 + index * 1.3);
  return clamp01(((turn - 0.55) / 1.1) * 1.4 * syllables + 0.12);
}

/** Development only: the preview asks for invented levels with `?levels=demo`. */
export function callMyceliumDemoLevelsRequested(): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('levels') === 'demo';
  } catch {
    return false;
  }
}
