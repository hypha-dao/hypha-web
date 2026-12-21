/**
 * #2857: the in-call states on the drawn mycelium, pure: who gets a full effect now, how fast
 * each tile's edge lives, and the energy of the call. No DOM, no clock of its own.
 */
import type { CallMood } from '@hypha-platform/core/client';
import type { CallTileEdgeKind, CallTileStateKind } from './call-tile-state';

/** Full effects drawn at once; everybody else keeps the colored glow and the icon. */
export const CALL_MYCELIUM_EFFECT_SLOTS = 6;

/** How long a mood's full effect lasts, by the number of people in the call. */
export function callMyceliumFullEffectMs(people: number): number {
  return people > 25 ? 1500 : people > 15 ? 3000 : 5000;
}

export type CallMyceliumEffectCandidate = {
  key: string;
  mood: { kind: CallMood; startedAt: number } | null;
  /** Place in line of an Attention the tile shows, else null. */
  attentionOrder: number | null;
  away: boolean;
};

export type CallMyceliumEffectPick = {
  effects: ReadonlyMap<string, CallTileStateKind>;
  /** When a mood's full effect ends next, or null. */
  nextChangeAt: number | null;
};

/**
 * The slots go to moods inside their full-effect window, oldest first, then to Attention by place
 * in line. Away never competes. The candidates are the tiles that can show an effect.
 */
export function pickCallMyceliumEffects(
  candidates: readonly CallMyceliumEffectCandidate[],
  people: number,
  nowMs: number,
): CallMyceliumEffectPick {
  const windowMs = callMyceliumFullEffectMs(people);
  const present = candidates.filter((c) => !c.away);
  let nextChangeAt: number | null = null;
  const moods = present
    .filter((c) => c.mood && nowMs - c.mood.startedAt < windowMs)
    .sort((a, b) => a.mood!.startedAt - b.mood!.startedAt);
  for (const { mood } of moods) {
    const end = mood!.startedAt + windowMs;
    if (nextChangeAt === null || end < nextChangeAt) nextChangeAt = end;
  }
  /** A mood shows over Attention for as long as it runs, full effect or not. */
  const attention = present
    .filter((c) => !c.mood && c.attentionOrder !== null)
    .sort((a, b) => a.attentionOrder! - b.attentionOrder!);
  const effects = new Map<string, CallTileStateKind>();
  for (const candidate of [...moods, ...attention]) {
    if (effects.size >= CALL_MYCELIUM_EFFECT_SLOTS) break;
    effects.set(candidate.key, candidate.mood?.kind ?? 'attention');
  }
  return { effects, nextChangeAt };
}

/** The energy of the call as of `at`; it fades from there. */
export type CallEnergy = { value: number; at: number };

export const CALM_CALL_ENERGY: CallEnergy = { value: 0, at: 0 };

const ENERGY_STEP_MS = 250;
const ENERGY_KEPT_PER_STEP = 0.93;
const ENERGY_FLOOR = 0.02;
const ENERGY_PER_MOOD: Readonly<Record<CallMood, number>> = {
  energized: 0.5,
  discouraged: -0.5,
  tension: 0,
};

/** In [-1, 1]. */
export function readCallEnergy(energy: CallEnergy, nowMs: number): number {
  if (energy.value === 0) return 0;
  const steps = Math.max(0, Math.floor((nowMs - energy.at) / ENERGY_STEP_MS));
  const value = energy.value * Math.pow(ENERGY_KEPT_PER_STEP, steps);
  return Math.abs(value) < ENERGY_FLOOR ? 0 : value;
}

export function addCallEnergy(
  energy: CallEnergy,
  mood: CallMood,
  nowMs: number,
): CallEnergy {
  const change = ENERGY_PER_MOOD[mood];
  if (change === 0) return energy;
  const value = readCallEnergy(energy, nowMs) + change;
  return { value: Math.min(1, Math.max(-1, value)), at: nowMs };
}

/** How fast a tile's motes and waves live, as a multiple of normal. */
export function callMyceliumTempo(
  state: CallTileEdgeKind | null,
  energy: number,
  /** A Discouraged tile is close by. */
  slowedByNeighbour: boolean,
): number {
  if (state === 'away') return 0.25;
  const tempo = 1 + 0.4 * energy;
  if (state === 'energized') return tempo * 1.35;
  if (state === 'discouraged') return tempo * 0.45;
  return slowedByNeighbour ? tempo * 0.65 : tempo;
}

/** How readily a tile sends its waves: 0 none, 1 as ever. */
export function callMyceliumWaveGate(state: CallTileEdgeKind | null): number {
  if (state === 'tension' || state === 'attention' || state === 'away')
    return 0;
  return state === 'discouraged' ? 0.35 : 1;
}

type Rect = { x: number; y: number; w: number; h: number };

/** Tiles close to a Discouraged one: it slows them a little. */
export function callMyceliumSlowedNeighbours(
  tiles: readonly { key: string; rect: Rect }[],
  states: Readonly<Record<string, CallTileEdgeKind>> | null | undefined,
): ReadonlySet<string> {
  const slowed = new Set<string>();
  for (const source of tiles) {
    if (states?.[source.key] !== 'discouraged') continue;
    const a = source.rect;
    const reach = 0.8 * Math.min(a.w, a.h);
    for (const { key, rect: b } of tiles) {
      if (key === source.key) continue;
      const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
      const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
      if (Math.hypot(dx, dy) < reach) slowed.add(key);
    }
  }
  return slowed;
}
