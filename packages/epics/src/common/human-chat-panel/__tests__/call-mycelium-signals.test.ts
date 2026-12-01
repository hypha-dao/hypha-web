import { describe, expect, it } from 'vitest';
import {
  CALL_MYCELIUM_EXCITE_FROM,
  CALL_MYCELIUM_EXCITE_FULL,
  CALL_MYCELIUM_RIPPLE_MIN_GAP_S,
  CALL_MYCELIUM_SIGNAL_POOL,
  CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
  CALL_MYCELIUM_SIGNALS_PER_THREAD,
  callMyceliumSignalAlpha,
  callMyceliumSignalBudget,
  callMyceliumSignalDashPx,
  callMyceliumSignalRate,
  callMyceliumSignalSpeed,
  callMyceliumSignalTravelS,
  callMyceliumSignalsPerThread,
  callMyceliumSpanLength,
  callMyceliumThreadExcitation,
  callMyceliumThreadRoute,
  createCallMyceliumSignalField,
  type CallMyceliumSignalField,
  type CallMyceliumSignalThread,
} from '../call-mycelium-signals';

/**
 * #2597 Step E: the threads of whoever is talking. Excitation, how many signals leave and how
 * fast, and the caps, as pure functions of the voice level and the time.
 */

const QUIET = 0.2;
const LOUD = 0.9;

/** A hub `a` joined to `b`, `c`, `d`, with two roots; `b` has a root of its own. */
const THREADS: CallMyceliumSignalThread[] = [
  { key: 'a|b', from: 'a', to: 'b', length: 120 },
  { key: 'a|c', from: 'a', to: 'c', length: 80 },
  { key: 'a|d', from: 'a', to: 'd', length: 200 },
  { key: 'a>0', from: 'a', to: null, length: 150 },
  { key: 'a>1', from: 'a', to: null, length: 90 },
  { key: 'b>0', from: 'b', to: null, length: 100 },
  { key: 'c|d', from: 'c', to: 'd', length: 110 },
];

function fieldWith(threads = THREADS, pool?: number): CallMyceliumSignalField {
  const field = createCallMyceliumSignalField(pool);
  field.setThreads(threads);
  return field;
}

/** Steps of 16 ms for `seconds`; calls `each` after every step. */
function run(
  field: CallMyceliumSignalField,
  seconds: number,
  levels: Record<string, number>,
  each?: () => void,
  moving = true,
): void {
  const levelOf = (key: string) => levels[key] ?? 0;
  for (let t = 0; t < seconds; t += 0.016) {
    field.step(0.016, levelOf, moving);
    each?.();
  }
}

function alive(field: CallMyceliumSignalField, kind?: 'signal' | 'ripple') {
  return field.signals.filter(
    (signal) => signal.alive && (!kind || signal.kind === kind),
  );
}

/** Signals born while running: counted by a slot going from dead or older to `at` near 0. */
function countSpawns(
  field: CallMyceliumSignalField,
  seconds: number,
  levels: Record<string, number>,
  kind: 'signal' | 'ripple' = 'signal',
): number {
  let spawns = 0;
  const before = field.signals.map((signal) => ({
    alive: signal.alive,
    at: signal.at,
  }));
  run(field, seconds, levels, () => {
    field.signals.forEach((signal, slot) => {
      const was = before[slot]!;
      if (signal.alive && (!was.alive || signal.at < was.at)) {
        if (signal.kind === kind) spawns += 1;
      }
      was.alive = signal.alive;
      was.at = signal.at;
    });
  });
  return spawns;
}

describe('callMyceliumThreadExcitation', () => {
  it('a silent tile leaves its threads at rest; a loud one excites them fully', () => {
    expect(callMyceliumThreadExcitation(0)).toBe(0);
    expect(callMyceliumThreadExcitation(CALL_MYCELIUM_EXCITE_FROM)).toBe(0);
    expect(callMyceliumThreadExcitation(CALL_MYCELIUM_EXCITE_FULL)).toBe(1);
    expect(callMyceliumThreadExcitation(1)).toBe(1);
    expect(callMyceliumThreadExcitation(Number.NaN)).toBe(0);
    expect(callMyceliumThreadExcitation(-3)).toBe(0);
    expect(callMyceliumThreadExcitation(7)).toBe(1);
  });

  it('grows with the voice, and a quiet speaker is clearly less than a loud one', () => {
    let last = 0;
    for (let level = 0; level <= 1.0001; level += 0.02) {
      const value = callMyceliumThreadExcitation(level);
      expect(value).toBeGreaterThanOrEqual(last);
      expect(value).toBeLessThanOrEqual(1);
      last = value;
    }
    const quiet = callMyceliumThreadExcitation(QUIET);
    expect(quiet).toBeGreaterThan(0.1);
    expect(quiet).toBeLessThan(0.3);
    expect(callMyceliumThreadExcitation(0.45)).toBeGreaterThan(quiet * 2);
    expect(callMyceliumThreadExcitation(LOUD)).toBe(1);
  });
});

describe('signals: rate, speed and caps', () => {
  it('nothing leaves a silent tile; more signals, faster, the louder the voice', () => {
    expect(callMyceliumSignalRate(0)).toBe(0);
    expect(callMyceliumSignalRate(CALL_MYCELIUM_EXCITE_FROM)).toBe(0);
    expect(callMyceliumSignalRate(QUIET)).toBeGreaterThan(0.4);
    expect(callMyceliumSignalRate(QUIET)).toBeLessThan(1);
    expect(callMyceliumSignalRate(LOUD)).toBeGreaterThan(
      callMyceliumSignalRate(QUIET) * 2.5,
    );
    expect(callMyceliumSignalSpeed(LOUD)).toBeGreaterThan(
      callMyceliumSignalSpeed(QUIET) * 2,
    );
    /** Sober: a signal is never a blink, and a few a second per thread at most. */
    expect(callMyceliumSignalRate(1)).toBeLessThan(3);
    expect(callMyceliumSignalSpeed(1)).toBeLessThan(400);
  });

  it('a signal takes a readable time whatever the length of its thread', () => {
    expect(callMyceliumSignalTravelS(10, LOUD)).toBe(0.45);
    expect(callMyceliumSignalTravelS(5000, QUIET)).toBe(1.8);
    const quiet = callMyceliumSignalTravelS(200, QUIET);
    const loud = callMyceliumSignalTravelS(200, LOUD);
    expect(loud).toBeLessThan(quiet * 0.6);
    expect(callMyceliumSignalTravelS(Number.NaN, LOUD)).toBe(0.45);
  });

  it('the budget of a speaker follows their threads and their voice, within the limit', () => {
    expect(callMyceliumSignalBudget(0, 6)).toBe(0);
    expect(callMyceliumSignalBudget(LOUD, 0)).toBe(0);
    /** A quiet speaker: about one signal for every two threads. */
    expect(callMyceliumSignalBudget(QUIET, 4)).toBe(3);
    expect(callMyceliumSignalBudget(QUIET, 1)).toBe(1);
    /** A loud one: up to two a thread. */
    expect(callMyceliumSignalBudget(LOUD, 3)).toBe(6);
    expect(callMyceliumSignalBudget(LOUD, 2)).toBe(4);
    /** Never more than the limit for one speaker, however connected they are. */
    expect(callMyceliumSignalBudget(1, 40)).toBe(
      CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
    );
    for (const threads of [1, 2, 5, 9]) {
      expect(callMyceliumSignalBudget(LOUD, threads)).toBeGreaterThanOrEqual(
        callMyceliumSignalBudget(QUIET, threads),
      );
    }
  });

  it('one thread carries one signal each way, two when the voice is strong', () => {
    expect(callMyceliumSignalsPerThread(0)).toBe(0);
    expect(callMyceliumSignalsPerThread(QUIET)).toBe(1);
    expect(callMyceliumSignalsPerThread(LOUD)).toBe(
      CALL_MYCELIUM_SIGNALS_PER_THREAD,
    );
  });

  it('a signal appears as it leaves and dissolves as it arrives; a ripple thins out on its way', () => {
    expect(callMyceliumSignalAlpha(0, 'signal')).toBe(0);
    expect(callMyceliumSignalAlpha(1, 'signal')).toBe(0);
    expect(callMyceliumSignalAlpha(0.4, 'signal')).toBe(1);
    expect(callMyceliumSignalAlpha(0.9, 'signal')).toBeLessThan(0.3);
    expect(callMyceliumSignalAlpha(0, 'ripple')).toBe(0);
    expect(callMyceliumSignalAlpha(1, 'ripple')).toBe(0);
    const near = callMyceliumSignalAlpha(0.12, 'ripple');
    const far = callMyceliumSignalAlpha(0.7, 'ripple');
    expect(near).toBeGreaterThan(0.7);
    expect(far).toBeLessThan(near * 0.3);
  });

  it('a signal is a short dash, a ripple a band of the thread, and neither is longer than it', () => {
    expect(callMyceliumSignalDashPx(200, 0.4, 'signal')).toBeCloseTo(13.4, 5);
    expect(callMyceliumSignalDashPx(200, 1, 'signal')).toBe(20);
    expect(callMyceliumSignalDashPx(12, 1, 'signal')).toBe(6);
    expect(callMyceliumSignalDashPx(200, 1, 'ripple')).toBe(90);
    expect(callMyceliumSignalDashPx(1000, 1, 'ripple')).toBe(110);
    expect(callMyceliumSignalDashPx(20, 1, 'ripple')).toBe(20);
  });

  it('measures a thread along its kink', () => {
    expect(
      callMyceliumSpanLength([
        [0, 0],
        [30, 40],
        [30, 100],
      ]),
    ).toBe(110);
    expect(callMyceliumSpanLength([[5, 5]])).toBe(0);
    expect(callMyceliumSpanLength([])).toBe(0);
  });
});

describe('callMyceliumThreadRoute', () => {
  const from = { x: 100, y: 100, w: 200, h: 100 };
  const to = { x: 500, y: 300, w: 200, h: 100 };

  it('runs from where the thread leaves its tile, over the junction, to where it enters the other', () => {
    /** Centres (200,150) and (600,350); the junction is off the straight line. */
    const route = callMyceliumThreadRoute(
      [
        [200, 150],
        [400, 230],
        [600, 350],
      ],
      from,
      to,
    );
    /** Out through the right side of `from`, on the line centre -> junction. */
    expect(route[0]).toEqual([300, 190]);
    expect(route[1]).toEqual([400, 230]);
    /** In through the top of `to`, on the line junction -> centre. */
    expect(route[2]).toEqual([516.7, 300]);
  });

  it('a root keeps its far end; a junction inside the tile is where the route starts', () => {
    const root = callMyceliumThreadRoute(
      [
        [200, 150],
        [200, 60],
        [180, -4],
      ],
      from,
      null,
    );
    expect(root).toEqual([
      [200, 100],
      [200, 60],
      [180, -4],
    ]);
    const inside = callMyceliumThreadRoute(
      [
        [200, 150],
        [210, 160],
        [600, 350],
      ],
      from,
      null,
    );
    expect(inside[0]).toEqual([210, 160]);
  });
});

describe('createCallMyceliumSignalField', () => {
  it('nobody talks: no thread is excited and nothing travels, however long', () => {
    const field = fieldWith();
    run(field, 6, {});
    expect(field.aliveCount()).toBe(0);
    for (const thread of THREADS) expect(field.excitation(thread.key)).toBe(0);
    /** A murmur below the gate counts as silence. */
    run(field, 3, { a: CALL_MYCELIUM_EXCITE_FROM - 0.01 });
    expect(field.aliveCount()).toBe(0);
  });

  it('only the threads of the speaker are excited, by the level of their voice', () => {
    const field = fieldWith();
    run(field, 0.1, { a: QUIET });
    const quiet = field.excitation('a|b');
    expect(quiet).toBe(callMyceliumThreadExcitation(QUIET));
    for (const key of ['a|b', 'a|c', 'a|d', 'a>0', 'a>1']) {
      expect(field.excitation(key)).toBe(quiet);
    }
    expect(field.excitation('b>0')).toBe(0);
    expect(field.excitation('c|d')).toBe(0);

    run(field, 0.1, { a: LOUD });
    expect(field.excitation('a|b')).toBe(1);
    expect(field.excitation('c|d')).toBe(0);
    /** Back to rest when the voice is gone. */
    run(field, 0.1, {});
    expect(field.excitation('a|b')).toBe(0);
    expect(field.excitation('nobody')).toBe(0);
  });

  it('a thread is excited from either end, by the louder of the two', () => {
    const field = fieldWith();
    run(field, 0.1, { b: QUIET });
    expect(field.excitation('a|b')).toBe(callMyceliumThreadExcitation(QUIET));
    run(field, 0.1, { a: 0.5, b: QUIET });
    expect(field.excitation('a|b')).toBe(callMyceliumThreadExcitation(0.5));
  });

  it('every signal leaves the tile of the speaker, on one of their threads, outwards', () => {
    const field = fieldWith();
    const seen = new Set<string>();
    run(field, 5, { a: LOUD }, () => {
      for (const signal of alive(field)) {
        expect(signal.source).toBe('a');
        expect(signal.thread.startsWith('a')).toBe(true);
        /** `a` is the `from` of all its threads here. */
        expect(signal.forward).toBe(true);
        expect(signal.at).toBeGreaterThanOrEqual(0);
        expect(signal.at).toBeLessThan(1);
        seen.add(signal.thread);
      }
    });
    /** All five threads of the speaker carried something. */
    expect([...seen].sort()).toEqual(['a>0', 'a>1', 'a|b', 'a|c', 'a|d']);
  });

  it('a speaker at the far end of a thread sends their signals back along it', () => {
    const field = fieldWith();
    const directions = new Set<string>();
    run(field, 4, { d: LOUD }, () => {
      for (const signal of alive(field)) {
        expect(signal.source).toBe('d');
        expect(['a|d', 'c|d']).toContain(signal.thread);
        directions.add(`${signal.thread}:${signal.forward}`);
      }
    });
    expect([...directions].sort()).toEqual(['a|d:false', 'c|d:false']);
  });

  it('louder: more signals leave, and they travel faster', () => {
    const spawned = (level: number) => {
      const field = fieldWith();
      return countSpawns(field, 8, { a: level });
    };
    const quiet = spawned(QUIET);
    const loud = spawned(LOUD);
    expect(quiet).toBeGreaterThan(4);
    expect(loud).toBeGreaterThan(quiet * 1.8);

    const pace = (level: number) => {
      const field = fieldWith([THREADS[2]!]);
      run(field, 2, { a: level });
      const signal = alive(field, 'signal')[0];
      expect(signal).toBeDefined();
      return signal!.pace;
    };
    expect(pace(LOUD)).toBeGreaterThan(pace(QUIET) * 1.6);
  });

  it('caps: per thread, per speaker and for the whole stage', () => {
    const field = fieldWith();
    let most = 0;
    run(field, 10, { a: 1 }, () => {
      const signals = alive(field, 'signal');
      most = Math.max(most, signals.length);
      expect(signals.length).toBeLessThanOrEqual(
        CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
      );
      const perThread = new Map<string, number>();
      for (const signal of signals) {
        perThread.set(signal.thread, (perThread.get(signal.thread) ?? 0) + 1);
      }
      for (const count of perThread.values()) {
        expect(count).toBeLessThanOrEqual(CALL_MYCELIUM_SIGNALS_PER_THREAD);
      }
    });
    /** The cap is really reached by a loud, well connected speaker: it is what limits. */
    expect(most).toBeGreaterThanOrEqual(5);

    /** A quiet speaker with five threads never has more than their small budget on the way. */
    const calm = fieldWith();
    const budget = callMyceliumSignalBudget(QUIET, 5);
    expect(budget).toBe(3);
    let calmMost = 0;
    run(calm, 10, { a: QUIET }, () => {
      const count = alive(calm, 'signal').length;
      calmMost = Math.max(calmMost, count);
      expect(count).toBeLessThanOrEqual(budget);
    });
    expect(calmMost).toBe(budget);

    /** Everybody shouting on a big stage: never more than the pool. */
    const many: CallMyceliumSignalThread[] = [];
    const levels: Record<string, number> = {};
    for (let i = 0; i < 19; i += 1) {
      levels[`t${i}`] = 1;
      for (let k = 0; k < 4; k += 1) {
        many.push({
          key: `t${i}>${k}`,
          from: `t${i}`,
          to: null,
          length: 160,
        });
      }
    }
    const crowd = fieldWith(many);
    expect(crowd.signals).toHaveLength(CALL_MYCELIUM_SIGNAL_POOL);
    let crowdMost = 0;
    const sources = new Set<string>();
    run(crowd, 6, levels, () => {
      crowdMost = Math.max(crowdMost, crowd.aliveCount());
      for (const signal of alive(crowd)) sources.add(signal.source);
    });
    expect(crowdMost).toBe(CALL_MYCELIUM_SIGNAL_POOL);
    /** The pool is shared round: it is not always the same few who get a slot. */
    expect(sources.size).toBeGreaterThan(12);
  });

  it('several people talking each excite their own threads, with their own signals', () => {
    const field = fieldWith();
    const bySource = new Map<string, Set<string>>();
    run(field, 5, { a: LOUD, b: QUIET }, () => {
      for (const signal of alive(field)) {
        if (!bySource.has(signal.source))
          bySource.set(signal.source, new Set());
        bySource.get(signal.source)!.add(`${signal.thread}:${signal.forward}`);
      }
    });
    expect(field.excitation('a>0')).toBe(1);
    expect(field.excitation('b>0')).toBe(callMyceliumThreadExcitation(QUIET));
    expect(field.excitation('c|d')).toBe(0);
    expect([...bySource.keys()].sort()).toEqual(['a', 'b']);
    /** The thread between them carries signals both ways. */
    expect(bySource.get('a')!.has('a|b:true')).toBe(true);
    expect(bySource.get('b')!.has('a|b:false')).toBe(true);
    expect(bySource.get('b')!.has('b>0:true')).toBe(true);
    for (const route of bySource.get('b')!) {
      expect(['a|b:false', 'b>0:true']).toContain(route);
    }
  });

  it('a ripple runs down every thread once when a voice starts, and again only after a silence', () => {
    const field = fieldWith();
    const first = countSpawns(field, 0.1, { a: LOUD }, 'ripple');
    expect(first).toBe(5);
    /** Still talking: no more ripples, however long. */
    expect(countSpawns(field, 6, { a: LOUD }, 'ripple')).toBe(0);
    /** A dip that is not a silence does not send one either. */
    expect(countSpawns(field, 1, { a: 0.2 }, 'ripple')).toBe(0);
    expect(countSpawns(field, 1, { a: LOUD }, 'ripple')).toBe(0);
    /** Silence, then the voice again. */
    run(field, 0.5, {});
    expect(countSpawns(field, 0.1, { a: LOUD }, 'ripple')).toBe(5);

    /** Stuttering on and off: not more often than the minimum gap. */
    const stutter = fieldWith();
    let ripples = 0;
    const seconds = 6;
    for (let i = 0; i < seconds / 0.2; i += 1) {
      ripples += countSpawns(
        stutter,
        0.1,
        { a: i % 2 === 0 ? LOUD : 0 },
        'ripple',
      );
      run(stutter, 0.1, { a: i % 2 === 0 ? LOUD : 0 });
    }
    expect(ripples).toBeGreaterThan(0);
    expect(ripples / 5).toBeLessThanOrEqual(
      Math.ceil(seconds / CALL_MYCELIUM_RIPPLE_MIN_GAP_S),
    );
  });

  it('a ripple does not take the place of the signals', () => {
    const field = fieldWith();
    /** Within the life of the ripples (they run for 0.3 s at least), signals already leave. */
    run(field, 0.25, { a: LOUD });
    expect(alive(field, 'ripple').length).toBeGreaterThan(0);
    expect(alive(field, 'signal').length).toBeGreaterThan(0);
  });

  it('when the voice stops, nothing new leaves and what is on its way arrives', () => {
    const field = fieldWith();
    run(field, 3, { a: LOUD });
    const onTheWay = field.aliveCount();
    expect(onTheWay).toBeGreaterThan(0);
    const positions = field.signals.map((signal) => signal.at);
    field.step(0.016, () => 0);
    expect(field.excitation('a|b')).toBe(0);
    /** No new one, and the ones on their way moved on. */
    expect(field.aliveCount()).toBeLessThanOrEqual(onTheWay);
    field.signals.forEach((signal, slot) => {
      if (signal.alive) expect(signal.at).toBeGreaterThan(positions[slot]!);
    });
    run(field, 2, {});
    expect(field.aliveCount()).toBe(0);
  });

  it('reduced motion: the threads are still excited, nothing travels', () => {
    const field = fieldWith();
    run(field, 4, { a: LOUD }, undefined, false);
    expect(field.excitation('a|b')).toBe(1);
    expect(field.aliveCount()).toBe(0);
    /** Signals on their way are dropped when motion is turned off. */
    run(field, 2, { a: LOUD });
    expect(field.aliveCount()).toBeGreaterThan(0);
    field.step(0.016, () => LOUD, false);
    expect(field.aliveCount()).toBe(0);
  });

  it('is deterministic: the same voices give the same signals', () => {
    const snapshot = () => {
      const field = fieldWith();
      run(field, 3.3, { a: 0.7, d: 0.4 });
      return JSON.stringify(field.signals);
    };
    const first = snapshot();
    expect(first).toBe(snapshot());
    expect(first).toContain('"alive":true');
  });

  it('a thread that goes takes its signals with it; the others keep theirs', () => {
    const field = fieldWith();
    run(field, 3, { a: LOUD });
    const kept = alive(field).filter((signal) => signal.thread !== 'a|d');
    const dropped = alive(field).filter((signal) => signal.thread === 'a|d');
    expect(kept.length).toBeGreaterThan(0);
    expect(dropped.length).toBeGreaterThan(0);
    const places = kept.map((signal) => signal.at);
    field.setThreads(
      THREADS.filter((thread) => thread.key !== 'a|d').map((thread) => ({
        ...thread,
      })),
    );
    expect(alive(field).some((signal) => signal.thread === 'a|d')).toBe(false);
    expect(kept.every((signal) => signal.alive)).toBe(true);
    expect(kept.map((signal) => signal.at)).toEqual(places);
    expect(field.excitation('a|d')).toBe(0);
    /** The caps still hold with what was on its way. */
    run(field, 6, { a: 1 }, () => {
      expect(alive(field, 'signal').length).toBeLessThanOrEqual(
        CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
      );
    });
    field.setThreads([]);
    expect(field.aliveCount()).toBe(0);
  });

  it('a long pause (one big step) does not flood the threads', () => {
    const field = fieldWith();
    run(field, 1, { a: LOUD });
    field.step(30, (key) => (key === 'a' ? LOUD : 0));
    /** One at most left each thread in that step, not thirty seconds' worth. */
    expect(alive(field, 'signal').length).toBeLessThanOrEqual(5);
    run(field, 0.2, { a: LOUD });
    expect(alive(field, 'signal').length).toBeLessThanOrEqual(
      CALL_MYCELIUM_SIGNALS_PER_SPEAKER,
    );
    expect(alive(field, 'ripple')).toHaveLength(0);
  });
});
