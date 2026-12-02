// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { CallFeedEvent } from 'matrix-js-sdk/lib/webrtc/callFeed';
import { Track, type Room } from 'livekit-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CALL_FEED_AUDIO_MUTE_EVENT,
  CALL_FEED_VIDEO_MUTE_EVENT,
  CallFeedRegistry,
  type LiveKitAdaptedCallFeed,
} from '../call-livekit-feed-adapter';
import { useCallFeeds } from '../use-call-feeds';
import {
  FakeRoom,
  installFakeMediaEnvironment,
  type SrcObjectLog,
} from './fake-livekit-room';

const ME = '@me:hypha.test:tab-me';
const ANA = '@ana:hypha.test:tab-a';

let media: SrcObjectLog;
beforeEach(() => {
  media = installFakeMediaEnvironment();
});
afterEach(() => media.restore());

function asRoom(room: FakeRoom): Room {
  return room as unknown as Room;
}

function asAdapted(feed: unknown): LiveKitAdaptedCallFeed {
  return feed as LiveKitAdaptedCallFeed;
}

/** Counts notifications of one feed. */
function watch(feed: unknown) {
  const adapted = asAdapted(feed);
  const counts = { video: 0, audio: 0, stream: 0, speaking: 0, legacyMute: 0 };
  adapted.on(CALL_FEED_VIDEO_MUTE_EVENT, () => (counts.video += 1));
  adapted.on(CALL_FEED_AUDIO_MUTE_EVENT, () => (counts.audio += 1));
  adapted.on(CallFeedEvent.NewStream, () => (counts.stream += 1));
  adapted.on(CallFeedEvent.Speaking, () => (counts.speaking += 1));
  adapted.on(CallFeedEvent.MuteStateChanged, () => (counts.legacyMute += 1));
  return counts;
}

function roomWithAna() {
  const room = new FakeRoom(ME);
  const ana = room.addRemote(ANA, 'PA_ana');
  ana.publish(Track.Source.Camera, 'ana-cam');
  ana.publish(Track.Source.Microphone, 'ana-mic');
  room.localParticipant.publish(Track.Source.Camera, 'me-cam');
  room.localParticipant.publish(Track.Source.Microphone, 'me-mic');
  return { room, ana };
}

describe('CallFeedRegistry', () => {
  it('returns the same feed objects, streams and arrays on every reconcile', () => {
    const { room } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const first = registry.reconcile();
    const anaFeed = asAdapted(first.userMediaFeeds[1]);
    const streamBefore = anaFeed.stream;
    expect(streamBefore).toBeTruthy();
    const second = registry.reconcile();
    expect(second).toBe(first);
    expect(first.userMediaFeeds).toHaveLength(2);
    expect(first.userMediaFeeds.map((f) => asAdapted(f).identity)).toEqual([
      ME,
      ANA,
    ]);
    expect(asAdapted(second.userMediaFeeds[1])).toBe(anaFeed);
    /** Saved before the second reconcile: a stream replaced in place would fail here. */
    expect(anaFeed.stream).toBe(streamBefore);
  });

  it('does not add listeners when reconciled again and again', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    registry.reconcile();
    const before = ana.listenerTotal();
    for (let i = 0; i < 50; i += 1) registry.reconcile();
    expect(ana.listenerTotal()).toBe(before);
  });

  it('a mic mute notifies audio only: no video notification, no new stream', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const [, anaFeed] = registry.reconcile().userMediaFeeds;
    const streamBefore = asAdapted(anaFeed).stream;
    const counts = watch(anaFeed);
    ana.setMuted(Track.Source.Microphone, true);
    ana.setMuted(Track.Source.Microphone, false);
    expect(counts).toMatchObject({
      audio: 2,
      video: 0,
      stream: 0,
      legacyMute: 0,
    });
    expect(asAdapted(anaFeed).stream).toBe(streamBefore);
  });

  it('a camera mute notifies video only', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const [, anaFeed] = registry.reconcile().userMediaFeeds;
    const counts = watch(anaFeed);
    ana.setMuted(Track.Source.Camera, true);
    expect(counts).toMatchObject({ video: 1, audio: 0, stream: 0 });
    expect(asAdapted(anaFeed).isVideoMuted()).toBe(true);
  });

  it('a share start does not touch the sharer camera feed', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const [, anaFeed] = registry.reconcile().userMediaFeeds;
    const streamBefore = asAdapted(anaFeed).stream;
    const counts = watch(anaFeed);
    ana.publish(Track.Source.ScreenShare, 'ana-share');
    ana.publish(Track.Source.ScreenShareAudio, 'ana-share-audio');
    expect(counts).toEqual({
      video: 0,
      audio: 0,
      stream: 0,
      speaking: 0,
      legacyMute: 0,
    });
    expect(asAdapted(anaFeed).stream).toBe(streamBefore);
    const { screenshareFeeds, userMediaFeeds } = registry.reconcile();
    expect(screenshareFeeds).toHaveLength(1);
    expect(userMediaFeeds[1]).toBe(anaFeed);
    expect(
      asAdapted(screenshareFeeds[0])
        .stream?.getTracks()
        .map((t) => (t as unknown as { id: string }).id),
    ).toEqual(['ana-share', 'ana-share-audio']);
  });

  it('speaking changes reach the camera feed, not the share feed', () => {
    const { room, ana } = roomWithAna();
    ana.publish(Track.Source.ScreenShare, 'ana-share');
    const registry = new CallFeedRegistry(asRoom(room));
    const { userMediaFeeds, screenshareFeeds } = registry.reconcile();
    const cam = watch(userMediaFeeds[1]);
    const share = watch(screenshareFeeds[0]);
    ana.setSpeaking(true);
    expect(cam.speaking).toBe(1);
    expect(share.speaking).toBe(0);
  });

  it('builds a new stream only when a track id changes, and says so once', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const [, anaFeed] = registry.reconcile().userMediaFeeds;
    const first = asAdapted(anaFeed).stream;
    const counts = watch(anaFeed);
    ana.publish(Track.Source.Camera, 'ana-cam-2');
    expect(counts.stream).toBe(1);
    expect(asAdapted(anaFeed).stream).not.toBe(first);
    expect(
      asAdapted(anaFeed)
        .stream?.getVideoTracks()
        .map((t) => t.id),
    ).toEqual(['ana-cam-2']);
  });

  it('a restarted local track (voice preset) gives a new stream without a reconcile', () => {
    const { room } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const [mine] = registry.reconcile().userMediaFeeds;
    const counts = watch(mine);
    const mic = room.localParticipant.getTrackPublication(
      Track.Source.Microphone,
    )!.track!;
    mic.restart('me-mic-2');
    expect(counts.stream).toBe(1);
    expect(
      asAdapted(mine)
        .stream!.getAudioTracks()
        .map((t) => t.id),
    ).toEqual(['me-mic-2']);
    registry.reconcile();
    expect(mic.listenerCount('restarted')).toBe(1);
    registry.dispose();
    expect(mic.listenerCount('restarted')).toBe(0);
  });

  it('disposes the feeds of a participant that left, once a snapshot without them is committed', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    registry.reconcile();
    expect(ana.listenerTotal()).toBeGreaterThan(0);
    room.remoteParticipants.delete('PA_ana');
    const next = registry.reconcile();
    expect(next.userMediaFeeds).toHaveLength(1);
    /** Reconcile runs during render: it never disposes by itself. */
    expect(ana.listenerTotal()).toBeGreaterThan(0);
    registry.flushRemoved(next);
    expect(ana.listenerTotal()).toBe(0);
    expect(registry.size).toBe(1);
  });

  it('a discarded render does not dispose a feed the committed snapshot still shows', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const committed = registry.reconcile();
    const [, anaFeed] = committed.userMediaFeeds;
    /** A render where Ana is gone, thrown away by React before commit. */
    const anaPublication = room.remoteParticipants.get('PA_ana')!;
    room.remoteParticipants.delete('PA_ana');
    registry.reconcile();
    /** Ana is back before the next committed render. */
    room.remoteParticipants.set('PA_ana', anaPublication);
    const again = registry.reconcile();
    registry.flushRemoved(again);
    expect(again.userMediaFeeds[1]).toBe(anaFeed);
    expect(ana.listenerTotal()).toBeGreaterThan(0);
    /** Flushing with the older committed snapshot keeps her as well. */
    registry.flushRemoved(committed);
    expect(ana.listenerTotal()).toBeGreaterThan(0);
  });

  it('keeps the feed object across a full reconnect (same identity, new sid)', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    const [, anaFeed] = registry.reconcile().userMediaFeeds;
    expect(asAdapted(anaFeed).deviceId).toBe('PA_ana');
    const again = room.recreateRemote('PA_ana', 'PA_ana_2');
    again.publish(Track.Source.Camera, 'ana-cam-r');
    again.publish(Track.Source.Microphone, 'ana-mic-r');
    const next = registry.reconcile();
    expect(next.userMediaFeeds[1]).toBe(anaFeed);
    expect(asAdapted(anaFeed).deviceId).toBe('PA_ana_2');
    expect(asAdapted(anaFeed).identity).toBe(ANA);
    expect(ana.listenerTotal()).toBe(0);
    const counts = watch(anaFeed);
    again.setMuted(Track.Source.Microphone, true);
    expect(counts.audio).toBe(1);
  });

  it('dispose removes every listener', () => {
    const { room, ana } = roomWithAna();
    const registry = new CallFeedRegistry(asRoom(room));
    registry.reconcile();
    registry.dispose();
    expect(ana.listenerTotal()).toBe(0);
    expect(room.localParticipant.listenerTotal()).toBe(0);
  });
});

describe('useCallFeeds', () => {
  const strict = ({ children }: { children: ReactNode }) => (
    <StrictMode>{children}</StrictMode>
  );

  it('reconciles on feedVersion, keeps feed identity, and does not leak under StrictMode', () => {
    const { room, ana } = roomWithAna();
    const { result, rerender, unmount } = renderHook(
      ({ version }) => useCallFeeds(asRoom(room), version),
      { initialProps: { version: 0 }, wrapper: strict },
    );
    const initial = result.current;
    expect(initial.userMediaFeeds).toHaveLength(2);
    const listeners = ana.listenerTotal();
    // a late join shows up only after the version moves; existing feeds are the same objects
    const ben = room.addRemote('@ben:hypha.test:tab-b', 'PA_ben');
    ben.publish(Track.Source.Camera, 'ben-cam');
    rerender({ version: 0 });
    expect(result.current.userMediaFeeds).toHaveLength(2);
    act(() => rerender({ version: 1 }));
    expect(result.current.userMediaFeeds).toHaveLength(3);
    expect(result.current.userMediaFeeds[1]).toBe(initial.userMediaFeeds[1]);
    expect(ana.listenerTotal()).toBe(listeners);
    unmount();
    expect(ana.listenerTotal()).toBe(0);
    expect(ben.listenerTotal()).toBe(0);
  });

  it('returns no feeds without a room', () => {
    const { result } = renderHook(() => useCallFeeds(null, 0));
    expect(result.current.userMediaFeeds).toEqual([]);
    expect(result.current.screenshareFeeds).toEqual([]);
  });
});
