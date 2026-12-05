// @vitest-environment jsdom
import { EventEmitter } from 'node:events';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectionQuality,
  ConnectionState,
  type Room as LiveKitRoom,
  RoomEvent,
} from 'livekit-client';
import { useCallConnectionQuality } from '../use-call-connection-quality';

/** A LiveKit room reduced to what the hook reads, with real event emission. */
class FakeRoom extends EventEmitter {
  state: ConnectionState = ConnectionState.Connected;
  localParticipant = { connectionQuality: ConnectionQuality.Unknown };
  remoteParticipants = new Map();

  setState(state: ConnectionState) {
    this.state = state;
    this.emit(RoomEvent.ConnectionStateChanged, state);
  }

  setLocalQuality(quality: ConnectionQuality) {
    this.localParticipant.connectionQuality = quality;
    this.emit(
      RoomEvent.ConnectionQualityChanged,
      quality,
      this.localParticipant,
    );
  }

  /** A remote participant's score changes: the room re-emits it with that participant. */
  emitRemoteQuality(quality: ConnectionQuality) {
    this.emit(RoomEvent.ConnectionQualityChanged, quality, { sid: 'PA_other' });
  }
}

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => online,
  });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe('useCallConnectionQuality: own status (#2863)', () => {
  let room: FakeRoom;
  const asRoom = () => room as unknown as LiveKitRoom;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    room = new FakeRoom();
    setOnline(true);
  });

  afterEach(() => {
    /** Unmount while the timers are still fake: the hooks drop their window listeners. */
    cleanup();
    vi.useRealTimers();
  });

  it('has no own status without a room', () => {
    const { result } = renderHook(() => useCallConnectionQuality(null));
    expect(result.current.localStatus).toBeNull();
  });

  it('is checking before the first score, then good when it arrives', () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    expect(result.current.localStatus?.level).toBe('unknown');
    act(() => room.setLocalQuality(ConnectionQuality.Excellent));
    expect(result.current.localStatus?.level).toBe('good');
  });

  it('turns good after the grace when the server never sends a score', async () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    await advance(9_000);
    expect(result.current.localStatus?.level).toBe('unknown');
    await advance(1_500);
    expect(result.current.localStatus?.level).toBe('good');
  });

  it('shows weak after the show delay and clears after the clear delay', async () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    act(() => room.setLocalQuality(ConnectionQuality.Good));
    act(() => room.setLocalQuality(ConnectionQuality.Poor));
    expect(result.current.localStatus?.level).toBe('good');
    await advance(3_100);
    expect(result.current.localStatus).toEqual({
      level: 'weak',
      reasons: ['scorePoor'],
    });
    act(() => room.setLocalQuality(ConnectionQuality.Good));
    expect(result.current.localStatus?.level).toBe('weak');
    await advance(5_100);
    expect(result.current.localStatus?.level).toBe('good');
  });

  it('goes lost at once when the browser goes offline, then checking when it is back', async () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    act(() => room.setLocalQuality(ConnectionQuality.Excellent));
    act(() => setOnline(false));
    expect(result.current.localStatus).toEqual({
      level: 'lost',
      reasons: ['offline'],
    });
    /** Back online: the old score is stale, so it reads checking until a new one. */
    act(() => setOnline(true));
    expect(result.current.localStatus?.level).toBe('unknown');
    act(() => room.setLocalQuality(ConnectionQuality.Excellent));
    expect(result.current.localStatus?.level).toBe('good');
  });

  it("a remote participant's new score does not end the wait for our own after coming back online", () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    act(() => room.setLocalQuality(ConnectionQuality.Excellent));
    act(() => setOnline(false));
    act(() => setOnline(true));
    act(() => room.emitRemoteQuality(ConnectionQuality.Poor));
    expect(result.current.localStatus?.level).toBe('unknown');
  });

  it('a poor score that never changes reads weak again after the grace, not good', async () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    act(() => room.setLocalQuality(ConnectionQuality.Poor));
    await advance(3_100);
    expect(result.current.localStatus?.level).toBe('weak');
    act(() => setOnline(false));
    act(() => setOnline(true));
    expect(result.current.localStatus?.level).toBe('unknown');
    /** The server sends changes only: the unchanged poor score never arrives again. */
    await advance(10_100);
    await advance(3_100);
    expect(result.current.localStatus?.level).toBe('weak');
  });

  it('reads a room closed after it was connected as lost, not checking', async () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    act(() => room.setLocalQuality(ConnectionQuality.Excellent));
    act(() => room.setState(ConnectionState.Disconnected));
    expect(result.current.localStatus).toEqual({
      level: 'lost',
      reasons: ['disconnected'],
    });
  });

  it('shows reconnecting after its delay and recovers after the short delay', async () => {
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    act(() => room.setLocalQuality(ConnectionQuality.Excellent));
    act(() => room.setState(ConnectionState.Reconnecting));
    expect(result.current.localStatus?.level).toBe('good');
    await advance(1_100);
    expect(result.current.localStatus?.level).toBe('reconnecting');
    act(() => {
      room.setState(ConnectionState.Connected);
      room.setLocalQuality(ConnectionQuality.Excellent);
    });
    await advance(1_100);
    expect(result.current.localStatus?.level).toBe('good');
  });

  it('keeps the remote levels of #2799 unchanged', async () => {
    room.remoteParticipants.set('b', {
      sid: 'PA_b',
      connectionQuality: ConnectionQuality.Poor,
    });
    const { result } = renderHook(() => useCallConnectionQuality(asRoom()));
    await advance(3_100);
    expect(result.current.remoteBySid.get('PA_b')).toBe('poor');
  });

  it('stops listening when it unmounts', () => {
    const { unmount } = renderHook(() => useCallConnectionQuality(asRoom()));
    unmount();
    expect(room.listenerCount(RoomEvent.ConnectionQualityChanged)).toBe(0);
    expect(room.listenerCount(RoomEvent.ConnectionStateChanged)).toBe(0);
  });
});
