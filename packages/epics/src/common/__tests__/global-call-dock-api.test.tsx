// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  publishCallDock,
  resetCallDockForTests,
  useGlobalCallDock,
} from '../global-call-dock-api';

afterEach(() => {
  cleanup();
  resetCallDockForTests();
});

function Probe({
  onReady,
}: {
  onReady: (dock: ReturnType<typeof useGlobalCallDock>) => void;
}) {
  const dock = useGlobalCallDock();
  onReady(dock);
  return null;
}

describe('global-call-dock-api idle stub', () => {
  it('lets bindRoomContext run before the dock engine publishes', () => {
    let dock: ReturnType<typeof useGlobalCallDock> | null = null;
    render(
      <Probe
        onReady={(value) => {
          dock = value;
        }}
      />,
    );

    expect(dock).not.toBeNull();
    expect(typeof dock!.bindRoomContext).toBe('function');
    expect(() =>
      dock!.bindRoomContext('!room:server', 'space-slug', null),
    ).not.toThrow();
    expect(dock!.callState).toBe('idle');
    expect(dock!.showRoomCallInProgress).toBe(false);
    // #2857: read while rendering the dock; a forwarder function here crashes the page.
    expect(dock!.raisedHands).toEqual([]);
    expect(dock!.savedCapture).toBeNull();
  });

  it('hands the last room bound before the engine to its first publish, once', () => {
    let dock: ReturnType<typeof useGlobalCallDock> | null = null;
    render(
      <Probe
        onReady={(value) => {
          dock = value;
        }}
      />,
    );
    dock!.bindRoomContext('!first:server', 'first-space', null);
    dock!.bindRoomContext('!room:server', 'space-slug', 'token');

    const bound: unknown[][] = [];
    const engine = {
      bindRoomContext: (...args: unknown[]) => {
        bound.push(args);
      },
    };
    act(() => publishCallDock(engine));
    act(() => publishCallDock(engine));

    expect(bound).toEqual([['!room:server', 'space-slug', 'token']]);
  });

  it('forwards to the published implementation after publish', () => {
    let calls = 0;
    publishCallDock({
      ...{
        activeRoomId: null,
        showFloatingDock: false,
        boundRoomId: null,
        boundSpaceSlug: null,
        activeSpaceSlug: null,
        pinnedCallSpaceSlug: null,
        dockMode: 'hidden',
        isRoomSwitchPending: false,
        callSpaceLogoUrl: null,
        callState: 'idle',
        showRoomCallInProgress: false,
        roomGroupCallDeviceCount: 0,
        selfStaleCallPresence: false,
        captureConsent: null,
        pendingRoomSwitchConfirm: null,
        pendingRefreshDeviceConfirm: null,
        backgroundUploads: [],
      },
      bindRoomContext: () => {
        calls += 1;
      },
      leave: async () => undefined,
    });

    let dock: ReturnType<typeof useGlobalCallDock> | null = null;
    render(
      <Probe
        onReady={(value) => {
          dock = value;
        }}
      />,
    );

    dock!.bindRoomContext('!room:server', 'space-slug', null);
    expect(calls).toBe(1);
  });
});
