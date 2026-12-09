import { describe, expect, it } from 'vitest';
import { ConnectionQuality, ConnectionState } from 'livekit-client';
import {
  advanceCallConnectionLevel,
  advanceCallConnectionLevels,
  CALL_CONNECTION_QUALITY_TIMING,
  callConnectionLevelFromQuality,
  callConnectionQualityStateFromTracks,
  type CallConnectionLevel,
  type CallConnectionLevelTrack,
  LOCAL_CONNECTION_KEY,
  localCallConnectionLevel,
  readRawCallConnectionLevels,
  sameCallConnectionQualityState,
} from '../call-connection-quality';

const { showAfterMs, clearAfterMs } = CALL_CONNECTION_QUALITY_TIMING;

type FakeRoom = Parameters<typeof readRawCallConnectionLevels>[0];

function fakeRoom(options: {
  state?: ConnectionState;
  local?: ConnectionQuality;
  remotes?: Array<{ sid: string; quality: ConnectionQuality }>;
}): FakeRoom {
  return {
    state: options.state ?? ConnectionState.Connected,
    localParticipant: {
      connectionQuality: options.local ?? ConnectionQuality.Excellent,
    },
    remoteParticipants: new Map(
      (options.remotes ?? []).map((r) => [
        `identity-${r.sid}`,
        { sid: r.sid, connectionQuality: r.quality },
      ]),
    ),
  } as unknown as FakeRoom;
}

/** Feeds a sequence of [time, raw] samples through one connection's debounce. */
function run(
  samples: Array<[number, CallConnectionLevel]>,
): CallConnectionLevelTrack {
  let track: CallConnectionLevelTrack | undefined;
  for (const [now, raw] of samples) {
    track = advanceCallConnectionLevel(track, raw, now).track;
  }
  return track!;
}

describe('callConnectionLevelFromQuality', () => {
  it('surfaces only poor and lost', () => {
    expect(callConnectionLevelFromQuality(ConnectionQuality.Excellent)).toBe(
      'ok',
    );
    expect(callConnectionLevelFromQuality(ConnectionQuality.Good)).toBe('ok');
    expect(callConnectionLevelFromQuality(ConnectionQuality.Unknown)).toBe(
      'ok',
    );
    expect(callConnectionLevelFromQuality(undefined)).toBe('ok');
    expect(callConnectionLevelFromQuality(ConnectionQuality.Poor)).toBe('poor');
    expect(callConnectionLevelFromQuality(ConnectionQuality.Lost)).toBe('lost');
  });
});

describe('localCallConnectionLevel', () => {
  it('uses the server score while connected', () => {
    expect(
      localCallConnectionLevel(fakeRoom({ local: ConnectionQuality.Poor })),
    ).toBe('poor');
  });

  it('counts our own reconnect as lost (the server cannot score us then)', () => {
    expect(
      localCallConnectionLevel(
        fakeRoom({ state: ConnectionState.SignalReconnecting }),
      ),
    ).toBe('lost');
    expect(
      localCallConnectionLevel(
        fakeRoom({ state: ConnectionState.Reconnecting }),
      ),
    ).toBe('lost');
  });
});

describe('readRawCallConnectionLevels', () => {
  it('keys remote participants by sid, one entry per device', () => {
    const raw = readRawCallConnectionLevels(
      fakeRoom({
        local: ConnectionQuality.Good,
        remotes: [
          { sid: 'PA_laptop', quality: ConnectionQuality.Poor },
          { sid: 'PA_phone', quality: ConnectionQuality.Excellent },
        ],
      }),
    );
    expect([...raw]).toEqual([
      [LOCAL_CONNECTION_KEY, 'ok'],
      ['PA_laptop', 'poor'],
      ['PA_phone', 'ok'],
    ]);
  });

  it('skips participants without a sid yet', () => {
    const raw = readRawCallConnectionLevels(
      fakeRoom({ remotes: [{ sid: '', quality: ConnectionQuality.Lost }] }),
    );
    expect(raw.size).toBe(1);
  });
});

describe('advanceCallConnectionLevel', () => {
  it('starts as ok and stays silent while the connection is good', () => {
    expect(run([[0, 'ok']]).shown).toBe('ok');
  });

  it('shows a bad level only after it lasted showAfterMs', () => {
    const first = advanceCallConnectionLevel(undefined, 'poor', 1_000);
    expect(first.track.shown).toBe('ok');
    expect(first.recheckAt).toBe(1_000 + showAfterMs);
    expect(
      advanceCallConnectionLevel(first.track, 'poor', 1_000 + showAfterMs - 1)
        .track.shown,
    ).toBe('ok');
    expect(
      advanceCallConnectionLevel(first.track, 'poor', 1_000 + showAfterMs).track
        .shown,
    ).toBe('poor');
  });

  it('does not show a dip that recovers before showAfterMs', () => {
    expect(
      run([
        [0, 'poor'],
        [showAfterMs - 1, 'ok'],
        [showAfterMs + 10_000, 'ok'],
      ]).shown,
    ).toBe('ok');
  });

  it('clears a shown level only after clearAfterMs of ok', () => {
    const shown = run([
      [0, 'poor'],
      [showAfterMs, 'poor'],
    ]);
    expect(shown.shown).toBe('poor');
    const good = advanceCallConnectionLevel(shown, 'ok', 10_000);
    expect(good.track.shown).toBe('poor');
    expect(good.recheckAt).toBe(10_000 + clearAfterMs);
    expect(
      advanceCallConnectionLevel(good.track, 'ok', 10_000 + clearAfterMs).track
        .shown,
    ).toBe('ok');
  });

  it('keeps the badge through one short good sample (no flicker)', () => {
    const track = run([
      [0, 'poor'],
      [showAfterMs, 'poor'],
      [10_000, 'ok'],
      [10_000 + clearAfterMs - 1, 'poor'],
      [10_000 + clearAfterMs + 1, 'poor'],
    ]);
    expect(track.shown).toBe('poor');
    expect(track.pending).toBe('poor');
  });

  it('restarts the wait when the pending level changes', () => {
    const track = run([
      [0, 'poor'],
      [2_000, 'ok'],
      [2_500, 'poor'],
      [2_500 + showAfterMs - 1, 'poor'],
    ]);
    expect(track.shown).toBe('ok');
  });

  it('moves between poor and lost at once once a bad level shows', () => {
    const poor = run([
      [0, 'poor'],
      [showAfterMs, 'poor'],
    ]);
    const lost = advanceCallConnectionLevel(poor, 'lost', showAfterMs + 1);
    expect(lost.track.shown).toBe('lost');
    expect(lost.recheckAt).toBeNull();
    expect(
      advanceCallConnectionLevel(lost.track, 'poor', showAfterMs + 2).track
        .shown,
    ).toBe('poor');
  });

  it('honours custom timing', () => {
    const timing = { showAfterMs: 100, clearAfterMs: 200 };
    const first = advanceCallConnectionLevel(undefined, 'lost', 0, timing);
    expect(first.recheckAt).toBe(100);
    expect(
      advanceCallConnectionLevel(first.track, 'lost', 100, timing).track.shown,
    ).toBe('lost');
  });
});

describe('advanceCallConnectionLevels', () => {
  it('drops participants that left and reports the earliest recheck', () => {
    const prev = new Map<string, CallConnectionLevelTrack>([
      ['PA_gone', { shown: 'lost', pending: 'lost', since: 0 }],
    ]);
    const raw = new Map<string, CallConnectionLevel>([
      [LOCAL_CONNECTION_KEY, 'ok'],
      ['PA_a', 'poor'],
      ['PA_b', 'lost'],
    ]);
    const { tracks, recheckAt } = advanceCallConnectionLevels(prev, raw, 500);
    expect([...tracks.keys()]).toEqual([LOCAL_CONNECTION_KEY, 'PA_a', 'PA_b']);
    expect(recheckAt).toBe(500 + showAfterMs);
  });

  it('has nothing to recheck when every connection settled', () => {
    const raw = new Map<string, CallConnectionLevel>([
      [LOCAL_CONNECTION_KEY, 'ok'],
    ]);
    expect(advanceCallConnectionLevels(new Map(), raw, 0).recheckAt).toBeNull();
  });
});

describe('callConnectionQualityStateFromTracks', () => {
  it('splits local from remote and lists only bad remotes', () => {
    const state = callConnectionQualityStateFromTracks(
      new Map<string, CallConnectionLevelTrack>([
        [LOCAL_CONNECTION_KEY, { shown: 'poor', pending: 'poor', since: 0 }],
        ['PA_a', { shown: 'ok', pending: 'poor', since: 0 }],
        ['PA_b', { shown: 'lost', pending: 'lost', since: 0 }],
      ]),
    );
    expect(state.local).toBe('poor');
    expect([...state.remoteBySid]).toEqual([['PA_b', 'lost']]);
  });

  it('compares states by value', () => {
    const a = {
      local: 'ok' as const,
      remoteBySid: new Map([['PA_b', 'poor' as const]]),
      localStatus: null,
    };
    const b = {
      local: 'ok' as const,
      remoteBySid: new Map([['PA_b', 'poor' as const]]),
      localStatus: null,
    };
    expect(sameCallConnectionQualityState(a, b)).toBe(true);
    expect(
      sameCallConnectionQualityState(a, {
        ...b,
        remoteBySid: new Map([['PA_b', 'lost' as const]]),
      }),
    ).toBe(false);
    expect(sameCallConnectionQualityState(a, { ...b, local: 'lost' })).toBe(
      false,
    );
    /** #2863: the own status counts too. */
    expect(
      sameCallConnectionQualityState(a, {
        ...b,
        localStatus: { level: 'weak', reasons: ['scorePoor'] },
      }),
    ).toBe(false);
  });
});
