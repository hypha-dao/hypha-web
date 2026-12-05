/**
 * The threads of whoever is talking (#2597 Step E): pure numbers and a small simulation, no DOM,
 * no clock, no randomness (jitter comes from hashes of the thread keys).
 *
 * A voice excites the threads that leave its tile:
 * - EXCITATION (0..1) follows the level envelope of the tile at either end of a thread, so the
 *   thread takes a stronger accent the louder the voice is and eases back with it;
 * - SIGNALS travel out of the speaker's tile along each of its threads, into the neighbours (or
 *   off the canvas, on a root): more of them and faster with a louder voice;
 * - a RIPPLE (a longer, softer band of light) runs down every thread once when a voice starts.
 *
 * Several people talking each excite their own threads; a thread between two of them carries
 * signals both ways. The number of signals is capped three times: per thread, per speaker (by how
 * many threads they have and how loud they are) and for the whole stage (the pool).
 *
 * `call-mycelium-engine.ts` steps the field once a frame and writes what it says to the DOM.
 */
import { myceliumTextHash, myceliumUnit } from './call-layout-mycelium';

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? clamp(n, 0, 1) : 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/** Below this level a tile is not talking: its threads rest. */
export const CALL_MYCELIUM_EXCITE_FROM = 0.08;
/** From this level on the threads are as excited as they get. */
export const CALL_MYCELIUM_EXCITE_FULL = 0.75;
/** Signals (and ripples) the whole stage can have on their way at once. */
export const CALL_MYCELIUM_SIGNAL_POOL = 24;
/** The most signals one speaker has on their way, however many threads they have. */
export const CALL_MYCELIUM_SIGNALS_PER_SPEAKER = 8;
/** The most signals travelling one thread in one direction. */
export const CALL_MYCELIUM_SIGNALS_PER_THREAD = 2;
/** A voice that rises past this level sends a ripple down its threads... */
export const CALL_MYCELIUM_RIPPLE_ON = 0.3;
/** ...once it has been below this one... */
export const CALL_MYCELIUM_RIPPLE_REARM = 0.12;
/** ...and not more often than this, in seconds. */
export const CALL_MYCELIUM_RIPPLE_MIN_GAP_S = 1.4;

/**
 * How excited the threads of a tile are at this voice level, 0..1: nothing for a silent tile,
 * rising evenly with the voice (a quiet speaker is clearly less than a loud one).
 */
export function callMyceliumThreadExcitation(level: number): number {
  return clamp01(
    (clamp01(level) - CALL_MYCELIUM_EXCITE_FROM) /
      (CALL_MYCELIUM_EXCITE_FULL - CALL_MYCELIUM_EXCITE_FROM),
  );
}

/** Signals a second leaving along ONE thread: none when silent, a few a second when loud. */
export function callMyceliumSignalRate(level: number): number {
  const excitation = callMyceliumThreadExcitation(level);
  return excitation > 0 ? 0.45 + 1.9 * excitation : 0;
}

/** Pixels a second a signal born at this level travels. */
export function callMyceliumSignalSpeed(level: number): number {
  return 70 + 210 * callMyceliumThreadExcitation(level);
}

/** Seconds a signal takes for a thread of `length` pixels: never a blink, never a crawl. */
export function callMyceliumSignalTravelS(
  length: number,
  level: number,
): number {
  const px = Number.isFinite(length) ? Math.max(0, length) : 0;
  return clamp(px / callMyceliumSignalSpeed(level), 0.45, 1.8);
}

/**
 * How many signals one speaker may have on their way at once: about one for every two threads
 * when quiet, up to two a thread when loud, within the limit for one speaker.
 */
export function callMyceliumSignalBudget(
  level: number,
  threadCount: number,
): number {
  const excitation = callMyceliumThreadExcitation(level);
  if (!(excitation > 0) || !(threadCount > 0)) return 0;
  return clamp(
    Math.round(threadCount * (0.4 + 1.6 * excitation)),
    1,
    CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
  );
}

/** Signals one thread carries in one direction at this level: one, two when the voice is strong. */
export function callMyceliumSignalsPerThread(level: number): number {
  const excitation = callMyceliumThreadExcitation(level);
  if (!(excitation > 0)) return 0;
  return excitation >= 0.55 ? CALL_MYCELIUM_SIGNALS_PER_THREAD : 1;
}

export type CallMyceliumSignalKind = 'signal' | 'ripple';

/**
 * A signal at `progress` (0..1 of its way): how visible it is (`alpha`, 0..1). A signal appears
 * as it leaves the tile and dissolves as it arrives; a ripple is brightest at the tile and thins
 * out all the way down the thread.
 */
export function callMyceliumSignalAlpha(
  progress: number,
  kind: CallMyceliumSignalKind,
): number {
  const p = clamp01(progress);
  if (kind === 'ripple') {
    return smoothstep(0, 0.1, p) * Math.pow(1 - p, 1.5);
  }
  return smoothstep(0, 0.12, p) * (1 - smoothstep(0.68, 1, p));
}

/**
 * Length of the lit part, in pixels, on a thread of `length` pixels: a signal is a short dash
 * (a little longer when the voice is strong), a ripple a band of a good part of the thread.
 */
export function callMyceliumSignalDashPx(
  length: number,
  strength: number,
  kind: CallMyceliumSignalKind,
): number {
  const px = Number.isFinite(length) ? Math.max(0, length) : 0;
  if (kind === 'ripple') return Math.min(clamp(px * 0.45, 26, 110), px);
  return Math.min(9 + 11 * clamp01(strength), px * 0.5);
}

/** Length of a polyline, in pixels. */
export function callMyceliumSpanLength(
  points: readonly (readonly [number, number])[],
): number {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(
      points[i]![0] - points[i - 1]![0],
      points[i]![1] - points[i - 1]![1],
    );
  }
  return length;
}

export type CallMyceliumRoutePoint = readonly [number, number];
export type CallMyceliumRouteRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Where the way from `inside` (a point in `rect`) to `towards` leaves the rectangle. */
function leave(
  inside: CallMyceliumRoutePoint,
  towards: CallMyceliumRoutePoint,
  rect: CallMyceliumRouteRect,
): CallMyceliumRoutePoint {
  const dx = towards[0] - inside[0];
  const dy = towards[1] - inside[1];
  const tx =
    dx > 0
      ? (rect.x + rect.w - inside[0]) / dx
      : dx < 0
      ? (rect.x - inside[0]) / dx
      : Infinity;
  const ty =
    dy > 0
      ? (rect.y + rect.h - inside[1]) / dy
      : dy < 0
      ? (rect.y - inside[1]) / dy
      : Infinity;
  const t = clamp(Math.min(tx, ty), 0, 1);
  return [
    Math.round((inside[0] + dx * t) * 10) / 10,
    Math.round((inside[1] + dy * t) * 10) / 10,
  ];
}

/**
 * The part of a thread that is not under a tile, exactly on the drawn line: from where it leaves
 * the tile it starts in (`from`), over its junction, to where it enters the tile it reaches
 * (`to`; a root has none and runs to its end). Signals and pulses travel it.
 */
export function callMyceliumThreadRoute(
  path: readonly [
    CallMyceliumRoutePoint,
    CallMyceliumRoutePoint,
    CallMyceliumRoutePoint,
  ],
  from: CallMyceliumRouteRect | null | undefined,
  to: CallMyceliumRouteRect | null | undefined,
): [CallMyceliumRoutePoint, CallMyceliumRoutePoint, CallMyceliumRoutePoint] {
  const [start, junction, end] = path;
  return [
    from ? leave(start, junction, from) : start,
    junction,
    to ? leave(end, junction, to) : end,
  ];
}

/** A thread, as far as the signals care. */
export type CallMyceliumSignalThread = {
  key: string;
  /** Tile at the start of the thread. */
  from: string;
  /** Tile at its end; `null` for a root. */
  to: string | null;
  /** Pixels of the visible part (what a signal travels). */
  length: number;
};

export type CallMyceliumSignal = {
  alive: boolean;
  kind: CallMyceliumSignalKind;
  /** Key of the thread it travels. */
  thread: string;
  /** The tile it left. */
  source: string;
  /** `true`: from the thread's `from` to its `to`; `false`: the other way. */
  forward: boolean;
  /** 0..1 of the way. */
  at: number;
  /** Share of the way a second. */
  pace: number;
  /** 0..1: how bright at its brightest (the voice when it was born). */
  strength: number;
  /** Pixels of the thread when it was born. */
  length: number;
};

export type CallMyceliumSignalField = {
  /** The threads of the stage. State of a thread that stays is kept; signals of one that went die. */
  setThreads(threads: readonly CallMyceliumSignalThread[]): void;
  /**
   * `dtS` seconds later. `levelOf` gives the smoothed voice of a tile (0..1). With
   * `moving: false` (reduced motion) only the excitation is kept: nothing travels.
   */
  step(
    dtS: number,
    levelOf: (tileKey: string) => number,
    moving?: boolean,
  ): void;
  /** How excited a thread is, 0..1. */
  excitation(threadKey: string): number;
  /** One entry per slot of the pool, always the same objects in the same order. */
  readonly signals: readonly CallMyceliumSignal[];
  aliveCount(): number;
};

/** One end of a thread: the tile that can send signals from there. */
type End = {
  thread: CallMyceliumSignalThread;
  tile: string;
  forward: boolean;
  seed: number;
  charge: number;
  full: number;
  count: number;
  alive: number;
};

type Speaker = {
  ends: End[];
  alive: number;
  /** A ripple is sent at the next rise. */
  armed: boolean;
  /** Seconds since the last ripple. */
  sinceRipple: number;
};

function restCharge(seed: number): number {
  /** Not everybody's first signal leaves in the same frame, but none waits long. */
  return 0.35 + 0.6 * myceliumUnit(seed, 7);
}

export function createCallMyceliumSignalField(
  pool: number = CALL_MYCELIUM_SIGNAL_POOL,
): CallMyceliumSignalField {
  const signals: CallMyceliumSignal[] = Array.from(
    { length: Math.max(0, Math.floor(pool)) },
    () => ({
      alive: false,
      kind: 'signal' as const,
      thread: '',
      source: '',
      forward: true,
      at: 0,
      pace: 0,
      strength: 0,
      length: 0,
    }),
  );
  /** The end each slot's signal left from, while it is alive. */
  const owners: (End | null)[] = signals.map(() => null);
  let ends = new Map<string, End>();
  let speakers = new Map<string, Speaker>();
  let excitations = new Map<string, number>();
  let threadList: readonly CallMyceliumSignalThread[] = [];
  /** Where the round of the ends starts: nobody is always first in line for a free slot. */
  let cursor = 0;

  function kill(slot: number): void {
    const signal = signals[slot]!;
    if (!signal.alive) return;
    signal.alive = false;
    const end = owners[slot];
    owners[slot] = null;
    /** Ripples are not counted: only the pool limits them. */
    if (!end || signal.kind !== 'signal') return;
    end.alive = Math.max(0, end.alive - 1);
    const speaker = speakers.get(end.tile);
    if (speaker) speaker.alive = Math.max(0, speaker.alive - 1);
  }

  function spawn(
    end: End,
    speaker: Speaker,
    kind: CallMyceliumSignalKind,
    level: number,
  ): boolean {
    const slot = signals.findIndex((signal) => !signal.alive);
    if (slot < 0) return false;
    const signal = signals[slot]!;
    const length = end.thread.length;
    signal.alive = true;
    signal.kind = kind;
    signal.thread = end.thread.key;
    signal.source = end.tile;
    signal.forward = end.forward;
    signal.at = 0;
    signal.length = length;
    signal.strength =
      kind === 'ripple'
        ? 0.5 + 0.5 * callMyceliumThreadExcitation(level)
        : 0.4 + 0.6 * callMyceliumThreadExcitation(level);
    /** A ripple runs ahead of the signals. */
    signal.pace =
      (kind === 'ripple' ? 1.5 : 1) / callMyceliumSignalTravelS(length, level);
    owners[slot] = end;
    if (kind === 'signal') {
      end.alive += 1;
      speaker.alive += 1;
    }
    return true;
  }

  function setThreads(threads: readonly CallMyceliumSignalThread[]): void {
    threadList = threads;
    const previous = ends;
    ends = new Map();
    const nextSpeakers = new Map<string, Speaker>();
    const add = (
      thread: CallMyceliumSignalThread,
      tile: string,
      forward: boolean,
    ) => {
      const id = `${thread.key}\n${forward ? 'f' : 'b'}`;
      const seed = myceliumTextHash(id);
      const kept = previous.get(id);
      const end: End = kept
        ? { ...kept, thread, tile }
        : {
            thread,
            tile,
            forward,
            seed,
            charge: restCharge(seed),
            full: 1,
            count: 0,
            alive: 0,
          };
      /** Signals on their way stay with the end they left. */
      if (kept) {
        owners.forEach((owner, slot) => {
          if (owner === kept) owners[slot] = end;
        });
      }
      ends.set(id, end);
      let speaker = nextSpeakers.get(tile);
      if (!speaker) {
        const before = speakers.get(tile);
        speaker = {
          ends: [],
          alive: before?.alive ?? 0,
          armed: before?.armed ?? true,
          sinceRipple: before?.sinceRipple ?? Infinity,
        };
        nextSpeakers.set(tile, speaker);
      }
      speaker.ends.push(end);
    };
    for (const thread of threads) {
      add(thread, thread.from, true);
      if (thread.to != null) add(thread, thread.to, false);
    }
    speakers = nextSpeakers;
    const live = new Set(ends.values());
    owners.forEach((owner, slot) => {
      if (owner && !live.has(owner)) {
        /** Its thread is gone. */
        signals[slot]!.alive = false;
        owners[slot] = null;
      }
    });
    /** Counted again: what is on its way now. */
    for (const end of ends.values()) end.alive = 0;
    for (const speaker of speakers.values()) speaker.alive = 0;
    owners.forEach((owner, slot) => {
      if (!owner || signals[slot]!.kind !== 'signal') return;
      owner.alive += 1;
      const speaker = speakers.get(owner.tile);
      if (speaker) speaker.alive += 1;
    });
    const nextExcitations = new Map<string, number>();
    for (const thread of threads) {
      nextExcitations.set(thread.key, excitations.get(thread.key) ?? 0);
    }
    excitations = nextExcitations;
  }

  function step(
    dtS: number,
    levelOf: (tileKey: string) => number,
    moving = true,
  ): void {
    const dt = Number.isFinite(dtS) ? Math.max(0, dtS) : 0;

    for (const thread of threadList) {
      const from = callMyceliumThreadExcitation(levelOf(thread.from));
      const to =
        thread.to != null
          ? callMyceliumThreadExcitation(levelOf(thread.to))
          : 0;
      excitations.set(thread.key, Math.max(from, to));
    }

    if (!moving) {
      for (let slot = 0; slot < signals.length; slot += 1) kill(slot);
      return;
    }

    for (let slot = 0; slot < signals.length; slot += 1) {
      const signal = signals[slot]!;
      if (!signal.alive) continue;
      signal.at += signal.pace * dt;
      if (signal.at >= 1) kill(slot);
    }

    const budgets = new Map<string, number>();
    for (const [tile, speaker] of speakers) {
      const level = clamp01(levelOf(tile));
      budgets.set(tile, callMyceliumSignalBudget(level, speaker.ends.length));
      speaker.sinceRipple += dt;
      if (level < CALL_MYCELIUM_RIPPLE_REARM) speaker.armed = true;
      if (
        speaker.armed &&
        level >= CALL_MYCELIUM_RIPPLE_ON &&
        speaker.sinceRipple >= CALL_MYCELIUM_RIPPLE_MIN_GAP_S
      ) {
        speaker.armed = false;
        speaker.sinceRipple = 0;
        for (const end of speaker.ends) spawn(end, speaker, 'ripple', level);
      }
    }

    const round = [...ends.values()];
    const n = round.length;
    cursor = n > 0 ? (cursor + 1) % n : 0;
    for (let i = 0; i < n; i += 1) {
      const end = round[(cursor + i) % n]!;
      const level = clamp01(levelOf(end.tile));
      const rate = callMyceliumSignalRate(level);
      if (!(rate > 0)) {
        /** Silent: ready for the next time, a little out of step with the others. */
        end.charge = restCharge(end.seed);
        continue;
      }
      end.charge += dt * rate;
      if (end.charge < end.full) continue;
      const speaker = speakers.get(end.tile)!;
      if (
        end.alive >= callMyceliumSignalsPerThread(level) ||
        speaker.alive >= (budgets.get(end.tile) ?? 0)
      ) {
        continue;
      }
      if (!spawn(end, speaker, 'signal', level)) continue;
      end.charge = 0;
      end.count += 1;
      /** Slightly irregular: never a metronome. */
      end.full = 0.75 + 0.5 * myceliumUnit(end.seed, 20 + end.count);
    }
  }

  return {
    setThreads,
    step,
    excitation: (threadKey) => excitations.get(threadKey) ?? 0,
    signals,
    aliveCount: () => signals.filter((signal) => signal.alive).length,
  };
}
