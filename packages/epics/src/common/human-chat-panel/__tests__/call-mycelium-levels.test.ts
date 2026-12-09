import { describe, expect, it } from 'vitest';
import {
  CALL_MYCELIUM_ATTACK_MS,
  CALL_MYCELIUM_RELEASE_MS,
  callMyceliumDemoLevel,
  callMyceliumIdentities,
  createCallMyceliumRoomLevelSource,
  shapeCallMyceliumLevel,
  stepCallMyceliumEnvelope,
} from '../call-mycelium-levels';

/** #2597 Step E: the voice level behind the living edges of the mycelium layout. */

describe('stepCallMyceliumEnvelope', () => {
  it('rises fast and falls slowly', () => {
    const up = stepCallMyceliumEnvelope(0, 1, 16);
    const down = 1 - stepCallMyceliumEnvelope(1, 0, 16);
    expect(up).toBeGreaterThan(0.15);
    expect(down).toBeLessThan(0.04);
    expect(up).toBeGreaterThan(down * 5);
  });

  it('covers 63% of the way in one time constant, attack and release', () => {
    expect(stepCallMyceliumEnvelope(0, 1, CALL_MYCELIUM_ATTACK_MS)).toBeCloseTo(
      1 - Math.exp(-1),
      5,
    );
    expect(
      stepCallMyceliumEnvelope(1, 0, CALL_MYCELIUM_RELEASE_MS),
    ).toBeCloseTo(Math.exp(-1), 5);
  });

  it('gives the same result for one long frame and many short ones', () => {
    let stepped = 0;
    for (let i = 0; i < 10; i += 1) {
      stepped = stepCallMyceliumEnvelope(stepped, 0.8, 5);
    }
    expect(stepped).toBeCloseTo(stepCallMyceliumEnvelope(0, 0.8, 50), 6);
  });

  it('never overshoots, never leaves 0..1, and settles exactly', () => {
    let level = 0;
    for (let i = 0; i < 400; i += 1) {
      const next = stepCallMyceliumEnvelope(level, 0.7, 16);
      expect(next).toBeGreaterThanOrEqual(level);
      expect(next).toBeLessThanOrEqual(0.7);
      level = next;
    }
    expect(level).toBe(0.7);
    for (let i = 0; i < 2000; i += 1) {
      const next = stepCallMyceliumEnvelope(level, 0, 16);
      expect(next).toBeLessThanOrEqual(level);
      expect(next).toBeGreaterThanOrEqual(0);
      level = next;
    }
    expect(level).toBe(0);
    expect(stepCallMyceliumEnvelope(0.5, 9, 1e9)).toBe(1);
    expect(stepCallMyceliumEnvelope(0.5, -9, 1e9)).toBe(0);
  });

  it('does not move without time, and reads bad numbers as silence', () => {
    expect(stepCallMyceliumEnvelope(0.4, 1, 0)).toBe(0.4);
    expect(stepCallMyceliumEnvelope(0.4, 1, -5)).toBe(0.4);
    expect(stepCallMyceliumEnvelope(Number.NaN, Number.NaN, 16)).toBe(0);
  });
});

describe('shapeCallMyceliumLevel', () => {
  it('spreads the small linear levels of speech and stays in 0..1', () => {
    expect(shapeCallMyceliumLevel(0)).toBe(0);
    expect(shapeCallMyceliumLevel(0.04)).toBeCloseTo(0.3, 6);
    expect(shapeCallMyceliumLevel(0.25)).toBeCloseTo(0.75, 6);
    expect(shapeCallMyceliumLevel(1)).toBe(1);
    expect(shapeCallMyceliumLevel(7)).toBe(1);
    expect(shapeCallMyceliumLevel(-1)).toBe(0);
    expect(shapeCallMyceliumLevel(undefined)).toBe(0);
    expect(shapeCallMyceliumLevel(Number.NaN)).toBe(0);
  });

  it('is monotonic, and "speaking" without a level still counts', () => {
    let last = -1;
    for (let raw = 0; raw <= 1.0001; raw += 0.05) {
      const shaped = shapeCallMyceliumLevel(raw);
      expect(shaped).toBeGreaterThanOrEqual(last);
      last = shaped;
    }
    expect(shapeCallMyceliumLevel(0, true)).toBeGreaterThan(0.2);
    expect(shapeCallMyceliumLevel(0.36, true)).toBeCloseTo(0.9, 6);
  });
});

describe('createCallMyceliumRoomLevelSource', () => {
  function roomOf(
    local: { identity: string; audioLevel?: number; isSpeaking?: boolean },
    remotes: Array<{
      identity: string;
      audioLevel?: number;
      isSpeaking?: boolean;
    }>,
  ) {
    /** Keyed by something else than the identity, as a fake room may be. */
    const remoteParticipants = new Map(remotes.map((p, i) => [`sid-${i}`, p]));
    return { localParticipant: local, remoteParticipants };
  }

  it('maps stage tiles to identities through their feeds', () => {
    const identities = callMyceliumIdentities([
      { key: 'slot-a', feed: { identity: '@ana:example.org:tab-1' } },
      { key: 'slot-b', feed: { identity: '' } },
      { key: 'slot-c' },
      { key: 'slot-d', feed: null },
    ]);
    expect([...identities]).toEqual([['slot-a', '@ana:example.org:tab-1']]);
    expect(callMyceliumIdentities(null).size).toBe(0);
  });

  it('reads the level of the local and of remote participants by identity', () => {
    const room = roomOf({ identity: 'me', audioLevel: 0.25 }, [
      { identity: 'ana', audioLevel: 0.04 },
      { identity: 'ben', audioLevel: 0, isSpeaking: true },
    ]);
    const source = createCallMyceliumRoomLevelSource(
      room,
      new Map([
        ['t-me', 'me'],
        ['t-ana', 'ana'],
        ['t-ben', 'ben'],
      ]),
    );
    expect(source('t-me', 0)).toBeCloseTo(0.75, 6);
    expect(source('t-ana', 0)).toBeCloseTo(0.3, 6);
    expect(source('t-ben', 0)).toBeCloseTo(0.35, 6);
  });

  it('answers null (unknown) without a room, an identity, a participant or a level', () => {
    const identities = new Map([
      ['t-ana', 'ana'],
      ['t-gone', 'gone'],
    ]);
    expect(
      createCallMyceliumRoomLevelSource(null, identities)('t-ana', 0),
    ).toBe(null);
    const room = roomOf({ identity: 'me' }, [{ identity: 'ana' }]);
    const source = createCallMyceliumRoomLevelSource(room, identities);
    expect(source('t-none', 0)).toBe(null);
    expect(source('t-gone', 0)).toBe(null);
    /** A participant object without `audioLevel` (the preview's fake room). */
    expect(source('t-ana', 0)).toBe(null);
  });

  it('follows the live value and a participant replaced after a reconnect', () => {
    const ana = { identity: 'ana', audioLevel: 0.04 };
    const room = roomOf({ identity: 'me', audioLevel: 0 }, [ana]);
    const source = createCallMyceliumRoomLevelSource(
      room,
      new Map([['t-ana', 'ana']]),
    );
    expect(source('t-ana', 0)).toBeCloseTo(0.3, 6);
    ana.audioLevel = 0.25;
    expect(source('t-ana', 16)).toBeCloseTo(0.75, 6);

    /**
     * A full reconnect: same identity, new object. The old object keeps its identity (LiveKit does
     * not clear it) but no longer belongs to the room and never updates again.
     */
    room.remoteParticipants.clear();
    room.remoteParticipants.set('sid-new', { identity: 'ana', audioLevel: 1 });
    expect(source('t-ana', 1000)).toBe(1);
  });
});

describe('callMyceliumDemoLevel', () => {
  it('is a pure function of the tile order and the time, in 0..1, with silence and speech', () => {
    let silent = 0;
    let loud = 0;
    for (let i = 0; i < 7; i += 1) {
      for (let ms = 0; ms < 60000; ms += 250) {
        const level = callMyceliumDemoLevel(i, ms);
        expect(level).toBe(callMyceliumDemoLevel(i, ms));
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(1);
        if (level === 0) silent += 1;
        if (level > 0.5) loud += 1;
      }
    }
    expect(silent).toBeGreaterThan(100);
    expect(loud).toBeGreaterThan(20);
  });
});
