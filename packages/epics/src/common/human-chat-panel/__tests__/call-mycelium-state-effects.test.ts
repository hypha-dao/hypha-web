import { describe, expect, it } from 'vitest';
import {
  addCallEnergy,
  callMyceliumFullEffectMs,
  callMyceliumSlowedNeighbours,
  callMyceliumTempo,
  callMyceliumWaveGate,
  CALM_CALL_ENERGY,
  pickCallMyceliumEffects,
  readCallEnergy,
  type CallMyceliumEffectCandidate,
} from '../call-mycelium-state-effects';

const tile = (
  key: string,
  over: Partial<CallMyceliumEffectCandidate> = {},
): CallMyceliumEffectCandidate => ({
  key,
  mood: null,
  attentionOrder: null,
  away: false,
  ...over,
});
const mood = (startedAt: number) => ({ kind: 'energized' as const, startedAt });

describe('who gets a full effect (#2857)', () => {
  it('moods first, oldest first, then Attention by place; six at most', () => {
    const tiles = [
      tile('hand-2', { attentionOrder: 2 }),
      tile('hand-1', { attentionOrder: 1 }),
      ...[5, 4, 3, 2, 1].map((n) => tile(`mood-${n}`, { mood: mood(n * 100) })),
      tile('none'),
    ];
    expect([...pickCallMyceliumEffects(tiles, 8, 1000).effects.keys()]).toEqual(
      ['mood-1', 'mood-2', 'mood-3', 'mood-4', 'mood-5', 'hand-1'],
    );
  });

  it('eight people reacting: six full effects', () => {
    const tiles = Array.from({ length: 8 }, (_, i) =>
      tile(`t${i}`, { mood: mood(i) }),
    );
    expect(pickCallMyceliumEffects(tiles, 8, 100).effects.size).toBe(6);
  });

  it.each([
    [15, 5000],
    [16, 3000],
    [25, 3000],
    [26, 1500],
  ])('with %i people a mood lasts %i ms', (people, ms) => {
    expect(callMyceliumFullEffectMs(people)).toBe(ms);
    const tiles = [tile('a', { mood: mood(0) })];
    const during = pickCallMyceliumEffects(tiles, people, ms - 1);
    expect(during.effects.size).toBe(1);
    expect(during.nextChangeAt).toBe(ms);
    expect(pickCallMyceliumEffects(tiles, people, ms).effects.size).toBe(0);
  });

  it('a mood past its window does not give way to Attention', () => {
    const tiles = [tile('a', { mood: mood(0), attentionOrder: 1 })];
    expect(pickCallMyceliumEffects(tiles, 30, 2000).effects.size).toBe(0);
  });

  it('Away never competes', () => {
    const tiles = [
      tile('a', { away: true, mood: mood(0), attentionOrder: 1 }),
      tile('b', { attentionOrder: 2 }),
    ];
    expect([...pickCallMyceliumEffects(tiles, 2, 1).effects]).toEqual([
      ['b', 'attention'],
    ]);
  });
});

describe('the energy of the call (#2857)', () => {
  it('rises and falls by half per mood, within -1..1', () => {
    let e = addCallEnergy(CALM_CALL_ENERGY, 'energized', 0);
    expect(readCallEnergy(e, 0)).toBe(0.5);
    e = addCallEnergy(addCallEnergy(e, 'energized', 0), 'energized', 0);
    expect(readCallEnergy(e, 0)).toBe(1);
    e = CALM_CALL_ENERGY;
    for (let i = 0; i < 3; i += 1) e = addCallEnergy(e, 'discouraged', 0);
    expect(readCallEnergy(e, 0)).toBe(-1);
    expect(addCallEnergy(e, 'tension', 9)).toBe(e);
  });

  it('fades in steps of 250 ms and is gone after about 11 s', () => {
    const e = addCallEnergy(CALM_CALL_ENERGY, 'energized', 0);
    expect(readCallEnergy(e, 249)).toBe(0.5);
    expect(readCallEnergy(e, 250)).toBeCloseTo(0.465);
    expect(readCallEnergy(e, 11_200)).toBeGreaterThan(0);
    expect(readCallEnergy(e, 11_250)).toBe(0);
  });
});

describe('pace and waves (#2857)', () => {
  it('follows the appendix table', () => {
    expect(callMyceliumTempo(null, 0, false)).toBe(1);
    expect(callMyceliumTempo(null, 0.5, false)).toBeCloseTo(1.2);
    expect(callMyceliumTempo(null, 0, true)).toBeCloseTo(0.65);
    expect(callMyceliumTempo('energized', 0.5, true)).toBeCloseTo(1.62);
    expect(callMyceliumTempo('discouraged', 0, true)).toBeCloseTo(0.45);
    expect(callMyceliumTempo('tension', 0, false)).toBe(1);
    expect(callMyceliumTempo('away', 1, false)).toBe(0.25);
    expect(
      ['tension', 'attention', 'away'].map((s) =>
        callMyceliumWaveGate(s as 'tension'),
      ),
    ).toEqual([0, 0, 0]);
    expect(callMyceliumWaveGate('discouraged')).toBe(0.35);
    expect(callMyceliumWaveGate('energized')).toBe(1);
    expect(callMyceliumWaveGate(null)).toBe(1);
  });

  it('a Discouraged tile slows those closer than 0.8 of its short side', () => {
    const at = (key: string, x: number) => ({
      key,
      rect: { x, y: 0, w: 200, h: 100 },
    });
    const tiles = [at('sad', 0), at('near', 270), at('far', 290)];
    expect([
      ...callMyceliumSlowedNeighbours(tiles, { sad: 'discouraged' }),
    ]).toEqual(['near']);
  });
});
