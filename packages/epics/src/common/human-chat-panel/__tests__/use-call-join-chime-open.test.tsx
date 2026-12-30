// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only `signalPath` is read; the client index loads much more.
vi.mock('@hypha-platform/core/client', async () => ({
  signalPath: (await import('../../../../../core/src/coherence/signal-path'))
    .signalPath,
}));
vi.mock('../call-playback-registry', () => ({
  getCallPlaybackAudioOutput: () => null,
}));

import { useCallJoinChime } from '../use-call-join-chime';

/**
 * The browser notification shown for a call in a hidden tab: a click follows
 * the call's join path, with the given `openJoin` or, by default, a page load.
 */

type FakeNotification = { onclick: null | (() => void); close: () => void };
const shown: FakeNotification[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  shown.length = 0;
  // No chime sound: only the notification is under test.
  window.localStorage.setItem('hypha.callJoinAlertSound', '0');
  class StubNotification {
    static permission = 'granted';
    onclick: null | (() => void) = null;
    close = vi.fn();
    constructor() {
      shown.push(this);
    }
  }
  vi.stubGlobal('Notification', StubNotification);
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'hidden',
  });
  vi.spyOn(window, 'focus').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

let room = 0;
function showNotification(openJoin?: (href: string) => void) {
  // A fresh room each time: one notification per room per call episode.
  const roomId = `!room-${++room}:hypha.test`;
  renderHook(() =>
    useCallJoinChime({
      callUiEnabled: true,
      roomId,
      showJoinOpportunity: true,
      roomCallDeviceCount: 2,
      notification: { title: 'title', body: 'body' },
      notificationTarget: {
        lang: 'en',
        spaceSlug: 'alpha',
        roomId,
      },
      openJoin,
    }),
  );
  act(() => {
    vi.advanceTimersByTime(600);
  });
  expect(shown).toHaveLength(1);
  return shown[0]!;
}

describe('call join notification click', () => {
  it('follows the join path with the given openJoin', () => {
    const openJoin = vi.fn();
    showNotification(openJoin).onclick?.();
    expect(openJoin).toHaveBeenCalledWith('/en/dho/alpha?joinCall=1');
  });

  it('loads the join path in the page by default', () => {
    const assign = vi.fn();
    const spy = vi
      .spyOn(window, 'location', 'get')
      .mockReturnValue({ ...window.location, assign } as Location);
    showNotification().onclick?.();
    expect(assign).toHaveBeenCalledWith('/en/dho/alpha?joinCall=1');
    spy.mockRestore();
  });
});

describe('a call that empties and comes back (#3043)', () => {
  function watchRoom(roomId = `!room-${++room}:hypha.test`) {
    const { rerender } = renderHook(
      (props: { roomId: string; showJoinOpportunity: boolean }) =>
        useCallJoinChime({
          ...props,
          callUiEnabled: true,
          roomCallDeviceCount: 1,
          notification: { title: 'title', body: 'body' },
        }),
      { initialProps: { roomId, showJoinOpportunity: true } },
    );
    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    const show = (up: boolean, id = roomId) =>
      rerender({ roomId: id, showJoinOpportunity: up });
    advance(600);
    expect(shown).toHaveLength(1);
    return { advance, show };
  }

  it('is not announced again within 30 s', () => {
    const { advance, show } = watchRoom();
    show(false);
    advance(20_000);
    show(true);
    advance(600);
    expect(shown).toHaveLength(1);
  });

  it('is not announced again when back just before 30 s', () => {
    const { advance, show } = watchRoom();
    show(false);
    advance(29_800);
    show(true);
    advance(600);
    expect(shown).toHaveLength(1);
  });

  it('counts its grace from the last end when it was back only for a moment', () => {
    const { advance, show } = watchRoom();
    show(false);
    advance(10_000);
    show(true);
    advance(200);
    show(false);
    advance(25_000);
    show(true);
    advance(600);
    expect(shown).toHaveLength(1);
  });

  it('announces a first call that flickered before it', () => {
    const { rerender } = renderHook(
      (props: { roomId: string; showJoinOpportunity: boolean }) =>
        useCallJoinChime({
          ...props,
          callUiEnabled: true,
          roomCallDeviceCount: 1,
          notification: { title: 'title', body: 'body' },
        }),
      {
        initialProps: {
          roomId: `!room-${++room}:hypha.test`,
          showJoinOpportunity: true,
        },
      },
    );
    const roomId = `!room-${room}:hypha.test`;
    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender({ roomId, showJoinOpportunity: false });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    rerender({ roomId, showJoinOpportunity: true });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(shown).toHaveLength(1);
  });

  it('is announced again after 30 s', () => {
    const { advance, show } = watchRoom();
    show(false);
    advance(30_000);
    show(true);
    advance(600);
    expect(shown).toHaveLength(2);
  });

  it('is announced later even if another room was opened right after it ended', () => {
    const { advance, show } = watchRoom();
    show(false);
    advance(1_000);
    show(false, '!elsewhere:hypha.test');
    advance(60_000);
    show(false);
    show(true);
    advance(600);
    expect(shown).toHaveLength(2);
  });
});
