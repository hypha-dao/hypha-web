/**
 * The entrance of the mycelium layout (#2597 Step E): one moment of "entering the network" when a
 * large view (maximized, full screen) first shows the mycelium.
 *
 * What is seen, all of it a pure function of the time since the start (`tMs`) and a `strength`:
 * - a wave of light leaves the centre of the stage and runs out to its corners, behind the tiles;
 * - the threads light up where the wave passes, and stay lit for a moment;
 * - glints flash at the junctions of the network as the wave reaches them;
 * - every person's edge swells when the wave reaches their tile, then settles down to the level
 *   of their real voice.
 *
 * `strength` 1 is the full entrance (the first time in a joined call), a small value the quiet one
 * shown afterwards (the wave and a soft swell only), 0 nothing at all (reduced motion).
 *
 * No clock and no randomness here: `call-mycelium-engine.ts` feeds the time of its one animation
 * loop, and stops asking when `callMyceliumIntroDone` says so.
 */

/** The wave needs this long from the centre to the far corner. */
export const CALL_MYCELIUM_INTRO_WAVE_MS = 1150;
/** After this nothing of the entrance is left: only the real voices. */
export const CALL_MYCELIUM_INTRO_MS = 2400;
/** The entrance shown after the first time. */
export const CALL_MYCELIUM_INTRO_SUBTLE = 0.3;
/** Glints are part of the full entrance only. */
export const CALL_MYCELIUM_INTRO_SPARK_MIN_STRENGTH = 0.6;
export const CALL_MYCELIUM_INTRO_SPARK_MAX = 12;
const SPARK_LIFE_MS = 460;
/** A tile's edge takes this long to swell once the wave is there. */
const SWELL_ATTACK_MS = 90;
const SWELL_PEAK = 0.96;
const SWELL_DECAY_MS = 520;
/** The last stretch, where whatever is left goes to exactly nothing. */
const SETTLE_MS = 500;

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

export function callMyceliumIntroDone(tMs: number): boolean {
  return !(tMs < CALL_MYCELIUM_INTRO_MS);
}

/**
 * How far the wave has run, 0 (the centre) to 1 (the far corner): fast at first, slowing down as
 * it leaves the stage.
 */
export function callMyceliumIntroFront(tMs: number): number {
  const x = clamp01(tMs / CALL_MYCELIUM_INTRO_WAVE_MS);
  return 1 - (1 - x) * (1 - x);
}

/** When the wave is at `reach` (0 the centre, 1 the far corner): the inverse of the front. */
export function callMyceliumIntroArrivalMs(reach: number): number {
  return CALL_MYCELIUM_INTRO_WAVE_MS * (1 - Math.sqrt(1 - clamp01(reach)));
}

/** 0..1: where a point is between the centre of the stage and its far corner. */
export function callMyceliumIntroReach(
  x: number,
  y: number,
  width: number,
  height: number,
): number {
  const radius = Math.hypot(width, height) / 2;
  if (!(radius > 0)) return 0;
  return clamp01(Math.hypot(x - width / 2, y - height / 2) / radius);
}

/**
 * The level the entrance gives a tile at `reach`: nothing until the wave is there, then a quick
 * swell to a high level that settles down. The engine shows the higher of this and the real
 * voice, so a tile ends on its own level; this is exactly 0 from `CALL_MYCELIUM_INTRO_MS` on.
 */
export function callMyceliumIntroLevel(
  tMs: number,
  reach: number,
  strength: number,
): number {
  const s = clamp01(strength);
  if (s === 0 || !(tMs >= 0) || callMyceliumIntroDone(tMs)) return 0;
  const since = tMs - callMyceliumIntroArrivalMs(reach);
  if (since <= 0) return 0;
  const swell =
    since < SWELL_ATTACK_MS
      ? smooth(since / SWELL_ATTACK_MS)
      : Math.exp(-(since - SWELL_ATTACK_MS) / SWELL_DECAY_MS);
  const settle =
    1 - smooth((tMs - (CALL_MYCELIUM_INTRO_MS - SETTLE_MS)) / SETTLE_MS);
  return clamp01(SWELL_PEAK * s * swell * settle);
}

export type CallMyceliumIntroGlare = {
  /** Scale of the ring, 1 = its edge at the far corner. */
  scale: number;
  opacity: number;
  /** The soft bloom at the centre, in the first moments. */
  bloom: number;
};

/** The wave of light itself: a ring that grows with the front and thins out as it goes. */
export function callMyceliumIntroGlare(
  tMs: number,
  strength: number,
): CallMyceliumIntroGlare {
  const s = clamp01(strength);
  if (s === 0 || !(tMs >= 0) || tMs >= CALL_MYCELIUM_INTRO_WAVE_MS) {
    return { scale: 1, opacity: 0, bloom: 0 };
  }
  const x = tMs / CALL_MYCELIUM_INTRO_WAVE_MS;
  const rise = smooth(tMs / 70);
  const fade = Math.pow(1 - x, 1.35);
  const full = s >= CALL_MYCELIUM_INTRO_SPARK_MIN_STRENGTH;
  return {
    scale: Math.max(0.02, callMyceliumIntroFront(tMs)),
    opacity: clamp01(0.85 * s * rise * fade),
    bloom: full
      ? clamp01(0.5 * s * rise * Math.pow(1 - smooth(x * 2.4), 2))
      : 0,
  };
}

/**
 * How lit the threads are behind the wave, 0..1: on at once, held while the wave runs, then
 * fading back to the resting hairlines.
 */
export function callMyceliumIntroThreads(
  tMs: number,
  strength: number,
): number {
  const s = clamp01(strength);
  if (s === 0 || !(tMs >= 0) || callMyceliumIntroDone(tMs)) return 0;
  const rise = smooth(tMs / 90);
  const hold = CALL_MYCELIUM_INTRO_WAVE_MS * 0.8;
  const fade =
    1 - smooth((tMs - hold) / (CALL_MYCELIUM_INTRO_MS - SETTLE_MS / 2 - hold));
  return clamp01(s * rise * fade);
}

export type CallMyceliumIntroSpark = { scale: number; opacity: number };

/**
 * A glint at `reach`: it flashes when the wave gets there (`jitter` 0..1 delays it a little, so
 * two glints at the same distance do not blink as one) and is gone in under half a second.
 */
export function callMyceliumIntroSpark(
  tMs: number,
  reach: number,
  jitter: number,
  strength: number,
): CallMyceliumIntroSpark {
  const s = clamp01(strength);
  if (s < CALL_MYCELIUM_INTRO_SPARK_MIN_STRENGTH)
    return { scale: 0, opacity: 0 };
  const since = tMs - callMyceliumIntroArrivalMs(reach) - clamp01(jitter) * 140;
  if (!(since > 0) || since >= SPARK_LIFE_MS) return { scale: 0, opacity: 0 };
  const x = since / SPARK_LIFE_MS;
  /** Quick in, slow out. */
  const flash =
    x < 0.22 ? smooth(x / 0.22) : Math.pow(1 - (x - 0.22) / 0.78, 1.6);
  return {
    scale: 0.35 + 0.65 * smooth(x / 0.3) - 0.25 * smooth((x - 0.3) / 0.7),
    opacity: clamp01(s * flash),
  };
}

export type CallMyceliumIntroSparkPoint = {
  x: number;
  y: number;
  reach: number;
  jitter: number;
};

/**
 * Where the glints sit: on junctions of the network (given as points), spread over the stage,
 * never two close together, at most `CALL_MYCELIUM_INTRO_SPARK_MAX`. The same points always give
 * the same glints.
 */
export function callMyceliumIntroSparkPoints(
  junctions: ReadonlyArray<readonly [number, number]>,
  width: number,
  height: number,
): CallMyceliumIntroSparkPoint[] {
  if (!(width > 0) || !(height > 0)) return [];
  const apart = Math.max(48, Math.min(width, height) * 0.14);
  const picked: CallMyceliumIntroSparkPoint[] = [];
  const ordered = junctions
    .filter(([x, y]) => x >= 0 && y >= 0 && x <= width && y <= height)
    .map(([x, y]) => ({
      x,
      y,
      reach: callMyceliumIntroReach(x, y, width, height),
    }))
    .sort((a, b) => a.reach - b.reach || a.x - b.x || a.y - b.y);
  for (const point of ordered) {
    if (picked.length >= CALL_MYCELIUM_INTRO_SPARK_MAX) break;
    if (picked.some((p) => Math.hypot(p.x - point.x, p.y - point.y) < apart)) {
      continue;
    }
    /** A fixed, uneven value from the place itself. */
    const mixed = Math.sin(point.x * 12.9898 + point.y * 78.233) * 43758.5453;
    picked.push({ ...point, jitter: mixed - Math.floor(mixed) });
  }
  return picked;
}

/* -------------------------------------------------------------------------- */
/* Once per call: full the first time, quiet afterwards                        */
/* -------------------------------------------------------------------------- */

/**
 * What is remembered of the entrance, for ONE joined call and only in memory: nothing is ever
 * stored, so leaving and joining again, or reloading the page, shows the full entrance again.
 */
export type CallMyceliumIntroSession = {
  /** Entrances shown in this call so far. */
  count: number;
};

export function createCallMyceliumIntroSession(): CallMyceliumIntroSession {
  return { count: 0 };
}

/** One session per joined call: a join makes a new call object, and so a new session. */
const sessions = new WeakMap<object, CallMyceliumIntroSession>();

/**
 * The session of `call` (the object that stands for the joined call, the LiveKit room). Without
 * one, `fallback` is used: the session of the stage itself, which lives as long as the call view.
 */
export function callMyceliumIntroSessionFor(
  call: object | null | undefined,
  fallback: CallMyceliumIntroSession,
): CallMyceliumIntroSession {
  if (!call) return fallback;
  let session = sessions.get(call);
  if (!session) {
    session = createCallMyceliumIntroSession();
    sessions.set(call, session);
  }
  return session;
}

/** What a dev replay asks for (`?intro=1` the full entrance, `?intro=subtle` the quiet one). */
export type CallMyceliumIntroReplay = 'full' | 'subtle';

/** Full the first time in a call, quiet afterwards, nothing with reduced motion. */
export function callMyceliumIntroStrength(input: {
  seenCount: number;
  reducedMotion: boolean;
  replay?: CallMyceliumIntroReplay | null;
}): number {
  if (input.reducedMotion) return 0;
  if (input.replay === 'full') return 1;
  if (input.replay === 'subtle') return CALL_MYCELIUM_INTRO_SUBTLE;
  return input.seenCount > 0 ? CALL_MYCELIUM_INTRO_SUBTLE : 1;
}

/**
 * Decide the strength of this entrance; `count()` records it in the call's session, once, when it
 * really starts playing (its first drawn frame). An entrance that never plays (the tab was hidden
 * and a share removed the network meanwhile) leaves the next one full. Nothing is counted when
 * nothing is shown (reduced motion), nor for a dev replay.
 */
export function planCallMyceliumIntro(input: {
  session: CallMyceliumIntroSession;
  reducedMotion: boolean;
  replay?: CallMyceliumIntroReplay | null;
}): { strength: number; count: () => void } {
  const strength = callMyceliumIntroStrength({
    seenCount: input.session.count,
    reducedMotion: input.reducedMotion,
    replay: input.replay,
  });
  let counted = false;
  return {
    strength,
    count() {
      if (counted || !(strength > 0) || input.replay) return;
      counted = true;
      input.session.count += 1;
    },
  };
}

/** Decide the strength of this entrance and count it at once (see `planCallMyceliumIntro`). */
export function takeCallMyceliumIntro(input: {
  session: CallMyceliumIntroSession;
  reducedMotion: boolean;
  replay?: CallMyceliumIntroReplay | null;
}): number {
  const plan = planCallMyceliumIntro(input);
  plan.count();
  return plan.strength;
}

/**
 * Development only (local preview): `?intro=1` plays the full entrance every time the network
 * appears, `?intro=subtle` the quiet one.
 */
export function callMyceliumIntroReplayRequested(): CallMyceliumIntroReplay | null {
  if (process.env.NODE_ENV === 'production') return null;
  if (typeof window === 'undefined') return null;
  try {
    const value = new URLSearchParams(window.location.search).get('intro');
    return value === '1' ? 'full' : value === 'subtle' ? 'subtle' : null;
  } catch {
    return null;
  }
}

/**
 * One entrance per entry into a large view: `enter()` when the stage becomes large or goes full
 * screen, `take()` when the network is about to be drawn (true once per entry).
 */
export type CallMyceliumIntroGate = {
  enter(): void;
  leave(): void;
  take(): boolean;
};

export function createCallMyceliumIntroGate(): CallMyceliumIntroGate {
  let pending = false;
  return {
    enter() {
      pending = true;
    },
    leave() {
      pending = false;
    },
    take() {
      if (!pending) return false;
      pending = false;
      return true;
    },
  };
}
