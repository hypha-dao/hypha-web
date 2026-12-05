import { describe, expect, it } from 'vitest';
import { ConnectionQuality, ConnectionState } from 'livekit-client';
import {
  advanceCallOwnStatus,
  CALL_OWN_STATUS_TIMING,
  callOwnStatusDelayMs,
  type CallOwnStatus,
  type CallOwnStatusInput,
  type CallOwnStatusTrack,
  readRawCallOwnStatus,
  sameCallOwnStatus,
} from '../call-own-status';

const T = CALL_OWN_STATUS_TIMING;

function input(over: Partial<CallOwnStatusInput> = {}): CallOwnStatusInput {
  return {
    roomState: ConnectionState.Connected,
    quality: ConnectionQuality.Excellent,
    offline: false,
    connectedForMs: 60_000,
    ...over,
  };
}

const GOOD: CallOwnStatus = { level: 'good', reasons: [] };
const UNKNOWN: CallOwnStatus = { level: 'unknown', reasons: [] };
const WEAK: CallOwnStatus = { level: 'weak', reasons: ['scorePoor'] };
const LOST: CallOwnStatus = { level: 'lost', reasons: ['scoreLost'] };
const OFFLINE: CallOwnStatus = { level: 'lost', reasons: ['offline'] };
const RECONNECTING: CallOwnStatus = {
  level: 'reconnecting',
  reasons: ['reconnecting'],
};

/** Feeds [time, raw] samples through the debounce and returns the final track. */
function run(
  samples: Array<[number, CallOwnStatus]>,
): ReturnType<typeof advanceCallOwnStatus> {
  let result: ReturnType<typeof advanceCallOwnStatus> | undefined;
  let track: CallOwnStatusTrack | undefined;
  for (const [now, raw] of samples) {
    result = advanceCallOwnStatus(track, raw, now);
    track = result.track;
  }
  return result!;
}

describe('readRawCallOwnStatus', () => {
  it('reads excellent and good as good', () => {
    expect(readRawCallOwnStatus(input()).level).toBe('good');
    expect(
      readRawCallOwnStatus(input({ quality: ConnectionQuality.Good })).level,
    ).toBe('good');
  });

  it('reads poor as weak and lost as lost, with the score as the reason', () => {
    expect(
      readRawCallOwnStatus(input({ quality: ConnectionQuality.Poor })),
    ).toEqual(WEAK);
    expect(
      readRawCallOwnStatus(input({ quality: ConnectionQuality.Lost })),
    ).toEqual(LOST);
  });

  it('is checking before the first score, then good once the grace has passed', () => {
    const noScore = { quality: ConnectionQuality.Unknown };
    expect(
      readRawCallOwnStatus(input({ ...noScore, connectedForMs: 1_000 })).level,
    ).toBe('unknown');
    expect(
      readRawCallOwnStatus(
        input({ ...noScore, connectedForMs: T.unknownGraceMs }),
      ).level,
    ).toBe('good');
  });

  it('reads a room closed after it was connected as lost', () => {
    expect(
      readRawCallOwnStatus(
        input({
          roomState: ConnectionState.Disconnected,
          connectedForMs: null,
          everConnected: true,
        }),
      ),
    ).toEqual({ level: 'lost', reasons: ['disconnected'] });
  });

  it('reads a closed room as lost even when its retained score is poor or lost', () => {
    for (const quality of [ConnectionQuality.Poor, ConnectionQuality.Lost]) {
      const status = readRawCallOwnStatus(
        input({
          roomState: ConnectionState.Disconnected,
          connectedForMs: null,
          everConnected: true,
          quality,
        }),
      );
      expect(status.level).toBe('lost');
      expect(status.reasons).toContain('disconnected');
    }
    expect(
      readRawCallOwnStatus(input({ quality: ConnectionQuality.Poor })).level,
    ).toBe('weak');
  });

  it('is checking while the room is not connected', () => {
    for (const roomState of [
      ConnectionState.Connecting,
      ConnectionState.Disconnected,
    ]) {
      expect(
        readRawCallOwnStatus(input({ roomState, connectedForMs: null })).level,
      ).toBe('unknown');
    }
  });

  it('reads both reconnecting states as reconnecting', () => {
    for (const roomState of [
      ConnectionState.Reconnecting,
      ConnectionState.SignalReconnecting,
    ]) {
      expect(readRawCallOwnStatus(input({ roomState }))).toEqual(RECONNECTING);
    }
  });

  it('puts offline above reconnecting and the score, and lists every reason', () => {
    const status = readRawCallOwnStatus(
      input({
        offline: true,
        roomState: ConnectionState.Reconnecting,
        quality: ConnectionQuality.Lost,
      }),
    );
    expect(status.level).toBe('lost');
    expect(status.reasons).toEqual(['offline', 'reconnecting', 'scoreLost']);
  });

  it('puts reconnecting above a stale lost score', () => {
    const status = readRawCallOwnStatus(
      input({
        roomState: ConnectionState.Reconnecting,
        quality: ConnectionQuality.Lost,
      }),
    );
    expect(status.level).toBe('reconnecting');
    expect(status.reasons).toEqual(['reconnecting', 'scoreLost']);
  });
});

describe('callOwnStatusDelayMs', () => {
  it('shows a weak or lost score after the show delay', () => {
    expect(callOwnStatusDelayMs(GOOD, WEAK)).toBe(T.badShowAfterMs);
    expect(callOwnStatusDelayMs(UNKNOWN, LOST)).toBe(T.badShowAfterMs);
  });

  it('shows reconnecting after a short delay', () => {
    expect(callOwnStatusDelayMs(GOOD, RECONNECTING)).toBe(
      T.reconnectingShowAfterMs,
    );
  });

  it('shows offline and checking at once', () => {
    expect(callOwnStatusDelayMs(GOOD, OFFLINE)).toBe(0);
    expect(callOwnStatusDelayMs(WEAK, UNKNOWN)).toBe(0);
  });

  it('moves between problems at once', () => {
    expect(callOwnStatusDelayMs(WEAK, LOST)).toBe(0);
    expect(callOwnStatusDelayMs(LOST, RECONNECTING)).toBe(0);
  });

  it('clears a weak score slowly and recovery from offline or reconnecting quickly', () => {
    expect(callOwnStatusDelayMs(WEAK, GOOD)).toBe(T.clearAfterMs);
    expect(callOwnStatusDelayMs(LOST, GOOD)).toBe(T.clearAfterMs);
    expect(callOwnStatusDelayMs(OFFLINE, GOOD)).toBe(T.recoverAfterMs);
    expect(callOwnStatusDelayMs(RECONNECTING, GOOD)).toBe(T.recoverAfterMs);
  });

  it('turns checking into good at once', () => {
    expect(callOwnStatusDelayMs(UNKNOWN, GOOD)).toBe(0);
  });
});

describe('advanceCallOwnStatus', () => {
  it('shows the first sample at once', () => {
    const { track, recheckAt } = run([[0, UNKNOWN]]);
    expect(track.shown).toEqual(UNKNOWN);
    expect(recheckAt).toBeNull();
  });

  it('does not show a weak score before the show delay, and says when to look again', () => {
    const { track, recheckAt } = run([
      [0, GOOD],
      [1_000, WEAK],
    ]);
    expect(track.shown.level).toBe('good');
    expect(recheckAt).toBe(1_000 + T.badShowAfterMs);
  });

  it('shows a weak score once it has lasted the show delay', () => {
    const { track } = run([
      [0, GOOD],
      [1_000, WEAK],
      [1_000 + T.badShowAfterMs, WEAK],
    ]);
    expect(track.shown.level).toBe('weak');
  });

  it('shows a score flipping between poor and lost faster than the show delay', () => {
    const { track } = run([
      [0, GOOD],
      [1_000, WEAK],
      [2_500, LOST],
      [3_500, WEAK],
      [1_000 + T.badShowAfterMs, WEAK],
    ]);
    expect(track.shown.level).toBe('weak');
  });

  it('starts its own wait for reconnecting after a weak score began earlier', () => {
    const { track } = run([
      [0, GOOD],
      [100, WEAK],
      [2_100, RECONNECTING],
    ]);
    expect(track.shown.level).toBe('good');
    const later = run([
      [0, GOOD],
      [100, WEAK],
      [2_100, RECONNECTING],
      [2_100 + T.reconnectingShowAfterMs, RECONNECTING],
    ]);
    expect(later.track.shown.level).toBe('reconnecting');
  });

  it('ignores a dip shorter than the show delay', () => {
    const { track, recheckAt } = run([
      [0, GOOD],
      [1_000, WEAK],
      [2_000, GOOD],
    ]);
    expect(track.shown.level).toBe('good');
    expect(recheckAt).toBeNull();
  });

  it('keeps a shown weak status through one good sample (no flicker)', () => {
    const { track } = run([
      [0, GOOD],
      [100, WEAK],
      [100 + T.badShowAfterMs, WEAK],
      [10_000, GOOD],
      [11_000, WEAK],
    ]);
    expect(track.shown.level).toBe('weak');
  });

  it('clears a weak status after the clear delay', () => {
    const { track } = run([
      [0, GOOD],
      [100, WEAK],
      [100 + T.badShowAfterMs, WEAK],
      [20_000, GOOD],
      [20_000 + T.clearAfterMs, GOOD],
    ]);
    expect(track.shown.level).toBe('good');
  });

  it('shows offline at once and recovers after the short delay', () => {
    const a = run([
      [0, GOOD],
      [500, OFFLINE],
    ]);
    expect(a.track.shown).toEqual(OFFLINE);
    const b = run([
      [0, GOOD],
      [500, OFFLINE],
      [5_000, GOOD],
      [5_000 + T.recoverAfterMs, GOOD],
    ]);
    expect(b.track.shown.level).toBe('good');
  });

  it('does not flash reconnecting for a resume shorter than its delay', () => {
    const { track } = run([
      [0, GOOD],
      [100, RECONNECTING],
      [100 + T.reconnectingShowAfterMs - 1, GOOD],
    ]);
    expect(track.shown.level).toBe('good');
  });

  it('keeps the reasons live while the level holds', () => {
    const both: CallOwnStatus = {
      level: 'lost',
      reasons: ['offline', 'scoreLost'],
    };
    const { track } = run([
      [0, OFFLINE],
      [100, both],
    ]);
    expect(track.shown.reasons).toEqual(['offline', 'scoreLost']);
  });
});

describe('sameCallOwnStatus', () => {
  it('compares level and reasons, and treats two nulls as the same', () => {
    expect(sameCallOwnStatus(null, null)).toBe(true);
    expect(sameCallOwnStatus(GOOD, null)).toBe(false);
    expect(sameCallOwnStatus(WEAK, { ...WEAK })).toBe(true);
    expect(sameCallOwnStatus(LOST, OFFLINE)).toBe(false);
  });
});
