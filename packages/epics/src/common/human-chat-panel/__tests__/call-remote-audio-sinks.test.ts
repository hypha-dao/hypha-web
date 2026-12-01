import { describe, expect, it } from 'vitest';
import type { CallFeed } from 'matrix-js-sdk/lib/webrtc/callFeed';
import {
  buildRemoteCallAudioSinkEntries,
  callAudioStreamSignature,
  remoteCallAudioSinkKey,
} from '../call-feed-tile-audio';
import { feedKey } from '../call-feed-key';

type TestFeed = {
  userId: string;
  /** LiveKit identity: `matrixUserId:tabId`. */
  identity: string;
  purpose: 'user-media' | 'screenshare';
  isLocal: () => boolean;
  stream: MediaStream | undefined;
};

function stream(audioIds: string[]): MediaStream {
  return {
    getAudioTracks: () => audioIds.map((id) => ({ id })),
  } as unknown as MediaStream;
}

function feed(
  userId: string,
  opts: Partial<TestFeed> & { audio?: string[] } = {},
): CallFeed {
  return {
    userId,
    identity: opts.identity ?? `${userId}:t1`,
    purpose: opts.purpose ?? 'user-media',
    isLocal: opts.isLocal ?? (() => false),
    stream: opts.stream ?? stream(opts.audio ?? ['a-' + userId]),
  } as unknown as CallFeed;
}

describe('buildRemoteCallAudioSinkEntries', () => {
  it('returns one sink per remote participant keyed by identity:purpose', () => {
    const entries = buildRemoteCallAudioSinkEntries(
      [feed('@a:x'), feed('@b:x')],
      [],
      '@me:x',
    );
    expect(entries.map((e) => e.key)).toEqual([
      '@a:x:t1:user-media',
      '@b:x:t1:user-media',
    ]);
  });

  it('has no sink for local feeds, including a userId match', () => {
    const entries = buildRemoteCallAudioSinkEntries(
      [feed('@me:x', { isLocal: () => true }), feed('@me:x'), feed('@a:x')],
      [],
      '@me:x',
    );
    expect(entries.map((e) => e.key)).toEqual(['@a:x:t1:user-media']);
  });

  it('mounts screenshare audio only when the share has an audio track', () => {
    const share = (audio: string[]) =>
      feed('@a:x', { purpose: 'screenshare', audio });
    expect(
      buildRemoteCallAudioSinkEntries([], [share([])], '@me:x'),
    ).toHaveLength(0);
    const entries = buildRemoteCallAudioSinkEntries(
      [],
      [share(['s'])],
      '@me:x',
    );
    expect(entries.map((e) => e.key)).toEqual(['@a:x:t1:screenshare']);
  });

  it('keeps camera and share audio of one user as separate stable sinks', () => {
    const entries = buildRemoteCallAudioSinkEntries(
      [feed('@a:x')],
      [feed('@a:x', { purpose: 'screenshare', audio: ['s'] })],
      '@me:x',
    );
    expect(entries.map((e) => e.key)).toEqual([
      '@a:x:t1:user-media',
      '@a:x:t1:screenshare',
    ]);
  });

  it('keeps a separate sink per session of one user', () => {
    const entries = buildRemoteCallAudioSinkEntries(
      [
        feed('@a:x', { identity: '@a:x:old' }),
        feed('@a:x', { identity: '@a:x:new' }),
      ],
      [],
      '@me:x',
    );
    expect(entries.map((e) => e.key)).toEqual([
      '@a:x:old:user-media',
      '@a:x:new:user-media',
    ]);
  });

  it('keys do not depend on feed order, so speaker/layout reordering keeps them', () => {
    const a = feed('@a:x');
    const b = feed('@b:x');
    const keys = (feeds: CallFeed[]) =>
      buildRemoteCallAudioSinkEntries(feeds, [], '@me:x')
        .map((e) => e.key)
        .sort();
    expect(keys([a, b])).toEqual(keys([b, a]));
    expect(remoteCallAudioSinkKey(a)).toBe(
      remoteCallAudioSinkKey(feed('@a:x')),
    );
  });
});

describe('callAudioStreamSignature', () => {
  it('is stable across rebuilt streams with the same audio tracks', () => {
    expect(callAudioStreamSignature(stream(['t1']))).toBe(
      callAudioStreamSignature(stream(['t1'])),
    );
  });
  it('changes when the audio track changes and is empty without audio', () => {
    expect(callAudioStreamSignature(stream(['t1']))).not.toBe(
      callAudioStreamSignature(stream(['t2'])),
    );
    expect(callAudioStreamSignature(stream([]))).toBe('');
    expect(callAudioStreamSignature(null)).toBe('');
  });
});

describe('call stage tile keys (#2708)', () => {
  it('feedKey is identity + purpose: no index, and it survives a new sid', () => {
    const f = {
      userId: '@a:x',
      identity: '@a:x:t1',
      purpose: 'user-media',
    } as never;
    expect(feedKey(f)).toBe('@a:x:t1:user-media');
    // a full reconnect changes the LiveKit sid (`deviceId`) but not the identity: same key
    const afterReconnect = {
      userId: '@a:x',
      identity: '@a:x:t1',
      deviceId: 'PA_new_sid',
      purpose: 'user-media',
    } as never;
    expect(feedKey(afterReconnect)).toBe(feedKey(f));
  });

  it('keeps sink keys of one identity equal across a sid change', () => {
    const before = feed('@a:x');
    const after = { ...(before as object), deviceId: 'PA_new_sid' } as CallFeed;
    expect(remoteCallAudioSinkKey(after)).toBe(remoteCallAudioSinkKey(before));
  });
});
