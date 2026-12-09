import { describe, expect, it } from 'vitest';
import {
  CALL_MYCELIUM_INTRO_MS,
  CALL_MYCELIUM_INTRO_SPARK_MAX,
  CALL_MYCELIUM_INTRO_SUBTLE,
  CALL_MYCELIUM_INTRO_WAVE_MS,
  callMyceliumIntroArrivalMs,
  callMyceliumIntroDone,
  callMyceliumIntroFront,
  callMyceliumIntroGlare,
  callMyceliumIntroLevel,
  callMyceliumIntroReach,
  callMyceliumIntroSessionFor,
  callMyceliumIntroSpark,
  callMyceliumIntroSparkPoints,
  callMyceliumIntroStrength,
  callMyceliumIntroThreads,
  createCallMyceliumIntroGate,
  createCallMyceliumIntroSession,
  takeCallMyceliumIntro,
} from '../call-mycelium-intro';

/** #2597 Step E: the entrance of the mycelium layout, as pure functions of the time. */

const TIMES = Array.from(
  { length: CALL_MYCELIUM_INTRO_MS / 10 + 40 },
  (_, i) => i * 10,
);

describe('mycelium entrance: the envelope', () => {
  it('lasts between 1.5 and 2.5 seconds, then is over for good', () => {
    expect(CALL_MYCELIUM_INTRO_MS).toBeGreaterThanOrEqual(1500);
    expect(CALL_MYCELIUM_INTRO_MS).toBeLessThanOrEqual(2500);
    expect(callMyceliumIntroDone(0)).toBe(false);
    expect(callMyceliumIntroDone(CALL_MYCELIUM_INTRO_MS - 1)).toBe(false);
    expect(callMyceliumIntroDone(CALL_MYCELIUM_INTRO_MS)).toBe(true);
    expect(callMyceliumIntroDone(Number.NaN)).toBe(true);
  });

  it('the wave leaves the centre, never goes back and reaches the far corner', () => {
    expect(callMyceliumIntroFront(0)).toBe(0);
    expect(callMyceliumIntroFront(CALL_MYCELIUM_INTRO_WAVE_MS)).toBe(1);
    expect(callMyceliumIntroFront(99999)).toBe(1);
    let last = -1;
    for (const t of TIMES) {
      const front = callMyceliumIntroFront(t);
      expect(front).toBeGreaterThanOrEqual(last);
      last = front;
    }
    /** The arrival time is the inverse of the front. */
    for (const reach of [0, 0.2, 0.5, 0.8, 1]) {
      expect(
        callMyceliumIntroFront(callMyceliumIntroArrivalMs(reach)),
      ).toBeCloseTo(reach, 6);
    }
    /** The middle of the stage is lit within the split second. */
    expect(callMyceliumIntroArrivalMs(0.5)).toBeLessThan(400);
  });

  it('reach: 0 at the centre, 1 at the corners, nothing odd without a size', () => {
    expect(callMyceliumIntroReach(640, 360, 1280, 720)).toBe(0);
    expect(callMyceliumIntroReach(0, 0, 1280, 720)).toBeCloseTo(1, 6);
    expect(callMyceliumIntroReach(1280, 720, 1280, 720)).toBeCloseTo(1, 6);
    expect(callMyceliumIntroReach(640, 0, 1280, 720)).toBeGreaterThan(0.4);
    expect(callMyceliumIntroReach(5, 5, 0, 0)).toBe(0);
  });

  it('a tile is dark until the wave is there, swells high at once, then only settles', () => {
    for (const reach of [0, 0.35, 0.7, 1]) {
      const arrival = callMyceliumIntroArrivalMs(reach);
      expect(callMyceliumIntroLevel(arrival - 1, reach, 1)).toBe(0);
      const peak = callMyceliumIntroLevel(arrival + 90, reach, 1);
      /** High: the far corner is reached late, when the entrance is already settling. */
      expect(peak).toBeGreaterThan(0.85);
      let last = peak;
      for (const t of TIMES.filter((time) => time >= arrival + 90)) {
        const level = callMyceliumIntroLevel(t, reach, 1);
        expect(level).toBeLessThanOrEqual(last + 1e-9);
        expect(level).toBeGreaterThanOrEqual(0);
        last = level;
      }
    }
  });

  it('settles: little is left after 1.5 s, exactly nothing from the end on', () => {
    for (const reach of [0, 0.5, 0.8]) {
      const arrival = callMyceliumIntroArrivalMs(reach);
      expect(callMyceliumIntroLevel(arrival + 1500, reach, 1)).toBeLessThan(
        0.1,
      );
      expect(callMyceliumIntroLevel(CALL_MYCELIUM_INTRO_MS, reach, 1)).toBe(0);
      expect(
        callMyceliumIntroLevel(CALL_MYCELIUM_INTRO_MS + 5000, reach, 1),
      ).toBe(0);
      /** No jump at the very end. */
      expect(
        callMyceliumIntroLevel(CALL_MYCELIUM_INTRO_MS - 10, reach, 1),
      ).toBeLessThan(0.01);
    }
    expect(callMyceliumIntroLevel(-5, 0, 1)).toBe(0);
    expect(callMyceliumIntroLevel(Number.NaN, 0, 1)).toBe(0);
  });

  it('the people nearer the centre light up first', () => {
    const at = 200;
    expect(callMyceliumIntroLevel(at, 0.1, 1)).toBeGreaterThan(0.5);
    expect(callMyceliumIntroLevel(at, 0.9, 1)).toBe(0);
  });

  it('strength scales everything; none is nothing; the quiet one has no glints and no bloom', () => {
    for (const t of TIMES) {
      const full = callMyceliumIntroLevel(t, 0.3, 1);
      const quiet = callMyceliumIntroLevel(t, 0.3, CALL_MYCELIUM_INTRO_SUBTLE);
      expect(quiet).toBeCloseTo(full * CALL_MYCELIUM_INTRO_SUBTLE, 6);
      expect(quiet).toBeLessThanOrEqual(0.3);
      expect(callMyceliumIntroLevel(t, 0.3, 0)).toBe(0);
      expect(callMyceliumIntroGlare(t, 0).opacity).toBe(0);
      expect(callMyceliumIntroThreads(t, 0)).toBe(0);
      expect(
        callMyceliumIntroSpark(t, 0.3, 0.5, CALL_MYCELIUM_INTRO_SUBTLE).opacity,
      ).toBe(0);
      expect(callMyceliumIntroGlare(t, CALL_MYCELIUM_INTRO_SUBTLE).bloom).toBe(
        0,
      );
      expect(
        callMyceliumIntroGlare(t, CALL_MYCELIUM_INTRO_SUBTLE).opacity,
      ).toBeLessThanOrEqual(callMyceliumIntroGlare(t, 1).opacity * 0.31);
    }
  });

  it('the ring grows with the wave, is seen at once and is gone when the wave has left', () => {
    expect(callMyceliumIntroGlare(0, 1).opacity).toBe(0);
    expect(callMyceliumIntroGlare(120, 1).opacity).toBeGreaterThan(0.5);
    expect(callMyceliumIntroGlare(120, 1).bloom).toBeGreaterThan(0.2);
    let lastScale = 0;
    for (const t of TIMES) {
      const glare = callMyceliumIntroGlare(t, 1);
      expect(glare.opacity).toBeGreaterThanOrEqual(0);
      expect(glare.opacity).toBeLessThanOrEqual(1);
      if (t < CALL_MYCELIUM_INTRO_WAVE_MS) {
        expect(glare.scale).toBeGreaterThanOrEqual(lastScale);
        lastScale = glare.scale;
      } else {
        expect(glare.opacity).toBe(0);
        expect(glare.bloom).toBe(0);
      }
    }
    /** The bloom is the first moment only. */
    expect(callMyceliumIntroGlare(600, 1).bloom).toBe(0);
  });

  it('threads: lit while the wave runs, back to rest by the end', () => {
    expect(callMyceliumIntroThreads(0, 1)).toBe(0);
    expect(callMyceliumIntroThreads(300, 1)).toBeCloseTo(1, 6);
    expect(callMyceliumIntroThreads(900, 1)).toBeCloseTo(1, 6);
    expect(callMyceliumIntroThreads(1800, 1)).toBeLessThan(0.5);
    expect(callMyceliumIntroThreads(CALL_MYCELIUM_INTRO_MS - 250, 1)).toBe(0);
    expect(callMyceliumIntroThreads(CALL_MYCELIUM_INTRO_MS, 1)).toBe(0);
  });

  it('a glint flashes when the wave reaches it and is gone within half a second', () => {
    const reach = 0.5;
    const arrival = callMyceliumIntroArrivalMs(reach);
    expect(callMyceliumIntroSpark(arrival - 1, reach, 0, 1).opacity).toBe(0);
    expect(
      callMyceliumIntroSpark(arrival + 100, reach, 0, 1).opacity,
    ).toBeGreaterThan(0.95);
    expect(callMyceliumIntroSpark(arrival + 500, reach, 0, 1).opacity).toBe(0);
    /** The jitter only delays it. */
    expect(callMyceliumIntroSpark(arrival + 60, reach, 1, 1).opacity).toBe(0);
    expect(
      callMyceliumIntroSpark(arrival + 240, reach, 1, 1).opacity,
    ).toBeGreaterThan(0.9);
  });

  it('glints sit on junctions inside the stage, apart from each other, the same every time', () => {
    const junctions: Array<[number, number]> = [];
    for (let i = 0; i < 60; i += 1) {
      junctions.push([(i * 211) % 1280, (i * 97) % 720]);
    }
    junctions.push([-20, 40], [1400, 300], [640, 360], [642, 361]);
    const points = callMyceliumIntroSparkPoints(junctions, 1280, 720);
    expect(points.length).toBeGreaterThan(4);
    expect(points.length).toBeLessThanOrEqual(CALL_MYCELIUM_INTRO_SPARK_MAX);
    expect(callMyceliumIntroSparkPoints(junctions, 1280, 720)).toEqual(points);
    for (const [i, a] of points.entries()) {
      expect(junctions.some(([x, y]) => x === a.x && y === a.y)).toBe(true);
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x).toBeLessThanOrEqual(1280);
      expect(a.jitter).toBeGreaterThanOrEqual(0);
      expect(a.jitter).toBeLessThan(1);
      for (const b of points.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(48);
      }
    }
    expect(callMyceliumIntroSparkPoints(junctions, 0, 0)).toEqual([]);
    expect(callMyceliumIntroSparkPoints([], 1280, 720)).toEqual([]);
  });
});

describe('mycelium entrance: full once per joined call (memory only)', () => {
  it('first time full, afterwards the quiet one, nothing with reduced motion', () => {
    expect(
      callMyceliumIntroStrength({ seenCount: 0, reducedMotion: false }),
    ).toBe(1);
    expect(
      callMyceliumIntroStrength({ seenCount: 1, reducedMotion: false }),
    ).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(
      callMyceliumIntroStrength({ seenCount: 7, reducedMotion: false }),
    ).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(CALL_MYCELIUM_INTRO_SUBTLE).toBeLessThanOrEqual(0.35);
    for (const seenCount of [0, 3]) {
      for (const replay of [null, 'full', 'subtle'] as const) {
        expect(
          callMyceliumIntroStrength({ seenCount, reducedMotion: true, replay }),
        ).toBe(0);
      }
    }
  });

  it('one call: full, then quiet on every later entry (dock, large, dock, large)', () => {
    const session = createCallMyceliumIntroSession();
    const take = () => takeCallMyceliumIntro({ session, reducedMotion: false });
    expect(take()).toBe(1);
    expect(session.count).toBe(1);
    expect(take()).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(take()).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(session.count).toBe(3);
  });

  it('a new join (a new call object) is armed again; the same call keeps its memory', () => {
    const stage = createCallMyceliumIntroSession();
    const first = {};
    const take = (call: object | null) =>
      takeCallMyceliumIntro({
        session: callMyceliumIntroSessionFor(call, stage),
        reducedMotion: false,
      });
    expect(take(first)).toBe(1);
    expect(take(first)).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(callMyceliumIntroSessionFor(first, stage)).toBe(
      callMyceliumIntroSessionFor(first, stage),
    );
    /** Leave and join again: another room. */
    const second = {};
    expect(take(second)).toBe(1);
    expect(take(second)).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(take(first)).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    /** No call object: the stage's own session, which a new stage starts afresh. */
    expect(stage.count).toBe(0);
    expect(take(null)).toBe(1);
    expect(take(null)).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(stage.count).toBe(2);
    expect(
      takeCallMyceliumIntro({
        session: callMyceliumIntroSessionFor(
          null,
          createCallMyceliumIntroSession(),
        ),
        reducedMotion: false,
      }),
    ).toBe(1);
  });

  it('reduced motion shows nothing and uses nothing up; a dev replay is full and not counted', () => {
    const session = createCallMyceliumIntroSession();
    expect(takeCallMyceliumIntro({ session, reducedMotion: true })).toBe(0);
    expect(session.count).toBe(0);
    expect(
      takeCallMyceliumIntro({ session, reducedMotion: false, replay: 'full' }),
    ).toBe(1);
    expect(
      takeCallMyceliumIntro({ session, reducedMotion: false, replay: 'full' }),
    ).toBe(1);
    expect(
      takeCallMyceliumIntro({
        session,
        reducedMotion: false,
        replay: 'subtle',
      }),
    ).toBe(CALL_MYCELIUM_INTRO_SUBTLE);
    expect(session.count).toBe(0);
    expect(takeCallMyceliumIntro({ session, reducedMotion: false })).toBe(1);
  });

  it('nothing is stored anywhere: the module does not know of browser storage', async () => {
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync(
        new URL('../call-mycelium-intro.ts', import.meta.url),
        'utf8',
      ),
    );
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|cookie/);
  });

  it('the gate: one entrance per entry, none after leaving', () => {
    const gate = createCallMyceliumIntroGate();
    expect(gate.take()).toBe(false);
    gate.enter();
    expect(gate.take()).toBe(true);
    expect(gate.take()).toBe(false);
    gate.enter();
    gate.enter();
    expect(gate.take()).toBe(true);
    expect(gate.take()).toBe(false);
    gate.enter();
    gate.leave();
    expect(gate.take()).toBe(false);
  });
});
