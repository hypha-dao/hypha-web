import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { HYPHA_ROOM_TYPES } from '../../../../../core/src/matrix/room-types';
import {
  assertEnsuredSignalCallRoom,
  assertSignalCallRoom,
  planSignalThreadCall as planSignalThreadCallWithType,
  runSignalThreadCallPlan,
  showSignalCallToolbar,
  signalCallChromeAllowed,
  SignalThreadCallAborted,
  shareSignalRoomRequest,
  type SignalThreadCallPlan,
} from '../signal-thread-call';

function planSignalThreadCall(
  input: Omit<
    Parameters<typeof planSignalThreadCallWithType>[0],
    'ownedRoomType'
  >,
): SignalThreadCallPlan {
  return planSignalThreadCallWithType({
    ownedRoomType: HYPHA_ROOM_TYPES.signal,
    ...input,
  });
}

const panelSource = readFileSync(
  resolve(__dirname, '../../human-right-panel.tsx'),
  'utf8',
);

describe('planSignalThreadCall', () => {
  it('refuses anything that is not this signal thread', () => {
    expect(
      planSignalThreadCall({
        isSignalThread: false,
        signalSlug: 'need-water',
        coherenceRoomId: '!signal:hs',
      }),
    ).toEqual({ action: 'refuse', reason: 'not-signal' });
    expect(
      planSignalThreadCall({
        isSignalThread: true,
        signalSlug: '   ',
        coherenceRoomId: '!signal:hs',
      }),
    ).toEqual({ action: 'refuse', reason: 'not-signal' });
  });

  it('asks the server for the room when the signal has none', () => {
    for (const coherenceRoomId of [null, '', '   ']) {
      expect(
        planSignalThreadCall({
          isSignalThread: true,
          signalSlug: 'need-water',
          coherenceRoomId,
        }),
      ).toEqual({ action: 'ensure-then-start' });
    }
  });

  it('starts in the stored signal room even when another room is live', () => {
    expect(
      planSignalThreadCall({
        isSignalThread: true,
        signalSlug: 'need-water',
        coherenceRoomId: '!signal:hs',
        coherenceRoomType: HYPHA_ROOM_TYPES.signal,
        spaceRoomId: '!space:hs',
      }),
    ).toEqual({ action: 'start', roomId: '!signal:hs' });
  });

  it('starts in a stored room from before rooms had a type', () => {
    expect(
      planSignalThreadCall({
        isSignalThread: true,
        signalSlug: 'need-water',
        coherenceRoomId: '!legacy:hs',
        coherenceRoomType: null,
        spaceRoomId: '!space:hs',
      }),
    ).toEqual({ action: 'start', roomId: '!legacy:hs' });
  });

  it('never replaces a stored room that is another chat: it refuses', () => {
    expect(
      planSignalThreadCall({
        isSignalThread: true,
        signalSlug: 'need-water',
        coherenceRoomId: '!space:hs',
        spaceRoomId: '!space:hs',
      }),
    ).toEqual({ action: 'refuse', reason: 'other-room' });
    for (const type of [
      HYPHA_ROOM_TYPES.dm,
      HYPHA_ROOM_TYPES.proposal,
      HYPHA_ROOM_TYPES.quest,
      HYPHA_ROOM_TYPES.space,
    ]) {
      expect(
        planSignalThreadCall({
          isSignalThread: true,
          signalSlug: 'need-water',
          coherenceRoomId: '!other:hs',
          coherenceRoomType: type,
        }),
      ).toEqual({ action: 'refuse', reason: 'other-room' });
    }
  });
});

describe('assertSignalCallRoom', () => {
  it('rejects the space room and an empty id', () => {
    expect(() =>
      assertSignalCallRoom({
        roomId: '!space:hs',
        spaceRoomId: '!space:hs',
      }),
    ).toThrow(/space room/);
    expect(() => assertSignalCallRoom({ roomId: '  ' })).toThrow(/requires/);
  });

  it('returns the trimmed signal room', () => {
    expect(
      assertSignalCallRoom({
        roomId: ' !signal:hs ',
        spaceRoomId: '!space:hs',
      }),
    ).toBe('!signal:hs');
  });
});

describe('assertEnsuredSignalCallRoom', () => {
  const ensured = (room: { type: string | null } | null, roomId = '!r:hs') =>
    assertEnsuredSignalCallRoom({
      roomId,
      spaceRoomId: '!space:hs',
      ownedRoomType: HYPHA_ROOM_TYPES.signal,
      readRoom: () => room,
    });

  it('accepts a signal room, or one from before rooms had a type', () => {
    expect(ensured({ type: HYPHA_ROOM_TYPES.signal })).toBe('!r:hs');
    expect(ensured({ type: null })).toBe('!r:hs');
  });

  it('refuses another chat, the space room, and a room this client does not have yet', () => {
    expect(() => ensured({ type: HYPHA_ROOM_TYPES.proposal })).toThrow(
      /another chat/,
    );
    expect(() => ensured({ type: null }, '!space:hs')).toThrow(/space room/);
    expect(() => ensured(null)).toThrow(/not available yet/);
  });
});

describe('shareSignalRoomRequest', () => {
  it('sends one request for simultaneous callers of the same signal', async () => {
    const inFlight = new Map<string, Promise<string>>();
    let requests = 0;
    const request = () => {
      requests += 1;
      return Promise.resolve('!signal:hs');
    };
    const [first, second] = await Promise.all([
      shareSignalRoomRequest(inFlight, 'need-water', request, 1_000),
      shareSignalRoomRequest(inFlight, 'need-water', request, 1_000),
    ]);
    expect(requests).toBe(1);
    expect(first).toBe('!signal:hs');
    expect(second).toBe('!signal:hs');
    expect(inFlight.size).toBe(0);
  });

  it('keeps nothing after a request settles, so a later call asks the server again', async () => {
    const inFlight = new Map<string, Promise<string>>();
    const answers = ['!first:hs', '!stored:hs'];
    const request = vi.fn(() => Promise.resolve(answers.shift()!));
    expect(
      await shareSignalRoomRequest(inFlight, 'need-water', request, 1_000),
    ).toBe('!first:hs');
    expect(
      await shareSignalRoomRequest(inFlight, 'need-water', request, 1_000),
    ).toBe('!stored:hs');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('clears a failed request, so a later attempt can retry', async () => {
    const inFlight = new Map<string, Promise<string>>();
    await expect(
      shareSignalRoomRequest(
        inFlight,
        'need-water',
        () => Promise.reject(new Error('matrix down')),
        1_000,
      ),
    ).rejects.toThrow(/matrix down/);
    expect(inFlight.size).toBe(0);
    expect(
      await shareSignalRoomRequest(
        inFlight,
        'need-water',
        () => Promise.resolve('!signal:hs'),
        1_000,
      ),
    ).toBe('!signal:hs');
  });

  it('keeps two signals on two requests', async () => {
    const inFlight = new Map<string, Promise<string>>();
    const rooms = await Promise.all([
      shareSignalRoomRequest(
        inFlight,
        'need-water',
        () => Promise.resolve('!water:hs'),
        1_000,
      ),
      shareSignalRoomRequest(
        inFlight,
        'need-soil',
        () => Promise.resolve('!soil:hs'),
        1_000,
      ),
    ]);
    expect(rooms).toEqual(['!water:hs', '!soil:hs']);
  });

  it('frees the slot when a request hangs, so the next attempt is a new request', async () => {
    vi.useFakeTimers();
    try {
      const inFlight = new Map<string, Promise<string>>();
      const hung = shareSignalRoomRequest(
        inFlight,
        'need-water',
        () => new Promise<string>(() => undefined),
        1_000,
      );
      const failed = expect(hung).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(1_000);
      await failed;
      expect(inFlight.size).toBe(0);
      expect(
        await shareSignalRoomRequest(
          inFlight,
          'need-water',
          () => Promise.resolve('!signal:hs'),
          1_000,
        ),
      ).toBe('!signal:hs');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('runSignalThreadCallPlan', () => {
  it('does not ensure or start when the thread is not a signal', async () => {
    const ensureRoom = vi.fn();
    const onStart = vi.fn();
    await runSignalThreadCallPlan({
      plan: { action: 'refuse', reason: 'not-signal' },
      ensureRoom,
      onStart,
    });
    expect(ensureRoom).not.toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('joins the signal room, not the leftover room, then starts audio or video there', async () => {
    const joined: string[] = [];
    const ensureRoom = vi.fn();
    const onStart = vi.fn();
    await runSignalThreadCallPlan({
      plan: { action: 'start', roomId: '!signal:hs' },
      ensureRoom,
      currentRoomId: '!leftover:hs',
      joinRoom: async (roomId) => {
        joined.push(roomId);
      },
      onStart,
    });
    expect(ensureRoom).not.toHaveBeenCalled();
    expect(joined).toEqual(['!signal:hs']);
    expect(onStart).toHaveBeenCalledWith('!signal:hs');
  });

  it('skips join when this client is already in the signal room', async () => {
    const joinRoom = vi.fn();
    const onStart = vi.fn();
    await runSignalThreadCallPlan({
      plan: { action: 'start', roomId: '!signal:hs' },
      ensureRoom: vi.fn(),
      currentRoomId: '!signal:hs',
      joinRoom,
      onStart,
    });
    expect(joinRoom).not.toHaveBeenCalled();
    expect(onStart).toHaveBeenCalledWith('!signal:hs');
  });

  it('persists before start, and a failed ensure never starts the call', async () => {
    const events: string[] = [];
    await runSignalThreadCallPlan({
      plan: { action: 'ensure-then-start' },
      currentRoomId: null,
      ensureRoom: async () => {
        events.push('persist');
        return '!signal:hs';
      },
      joinRoom: async (roomId) => {
        events.push(`join:${roomId}`);
      },
      onStart: (roomId) => {
        events.push(`start:${roomId}`);
      },
    });
    expect(events).toEqual(['persist', 'join:!signal:hs', 'start:!signal:hs']);

    const onStart = vi.fn();
    await expect(
      runSignalThreadCallPlan({
        plan: { action: 'ensure-then-start' },
        ensureRoom: async () => {
          throw new Error('persist failed');
        },
        onStart,
      }),
    ).rejects.toThrow(/persist failed/);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('drops the call when the open signal changes before start', async () => {
    const joinRoom = vi.fn();
    const onStart = vi.fn();
    let current = true;
    await runSignalThreadCallPlan({
      plan: { action: 'ensure-then-start' },
      ensureRoom: async () => {
        current = false;
        return '!signal:hs';
      },
      joinRoom,
      onStart,
      isCurrent: () => current,
    });
    expect(joinRoom).not.toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();

    current = true;
    await expect(
      runSignalThreadCallPlan({
        plan: { action: 'start', roomId: '!signal:hs' },
        ensureRoom: vi.fn(),
        joinRoom: async () => {
          current = false;
          throw new SignalThreadCallAborted();
        },
        onStart,
        isCurrent: () => current,
      }),
    ).rejects.toBeInstanceOf(SignalThreadCallAborted);
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe('signal call chrome', () => {
  const ready = {
    isMatrixAvailable: true,
    isMatrixAuthenticated: true,
    isSpaceMember: true,
    isDirectConversation: false,
    roomId: null,
    isStartConversation: false,
    isSignalCallThread: true,
    blockSpaceChatForMembership: false,
  };

  it('shows call controls for a member before the signal room exists', () => {
    expect(signalCallChromeAllowed(ready)).toBe(true);
  });

  it('hides them while membership is unresolved, for non-members, and when signed out', () => {
    expect(
      signalCallChromeAllowed({ ...ready, blockSpaceChatForMembership: true }),
    ).toBe(false);
    expect(signalCallChromeAllowed({ ...ready, isSpaceMember: false })).toBe(
      false,
    );
    expect(
      signalCallChromeAllowed({ ...ready, isMatrixAuthenticated: false }),
    ).toBe(false);
    expect(
      signalCallChromeAllowed({
        ...ready,
        isSignalCallThread: false,
        roomId: null,
      }),
    ).toBe(false);
  });

  it('keeps an ordinary room and a direct chat callable', () => {
    expect(
      signalCallChromeAllowed({
        ...ready,
        isSignalCallThread: false,
        roomId: '!space:hs',
      }),
    ).toBe(true);
    expect(
      signalCallChromeAllowed({
        ...ready,
        isSpaceMember: false,
        isDirectConversation: true,
        isSignalCallThread: false,
        isStartConversation: true,
      }),
    ).toBe(true);
  });

  it('shows the toolbar on a real signal thread and not on other coherence slugs', () => {
    expect(
      showSignalCallToolbar({
        showSidebarCallChrome: true,
        isSignalThread: true,
        isSignalCallThread: true,
      }),
    ).toBe(true);
    expect(
      showSignalCallToolbar({
        showSidebarCallChrome: true,
        isSignalThread: true,
        isSignalCallThread: false,
      }),
    ).toBe(false);
    expect(
      showSignalCallToolbar({
        showSidebarCallChrome: true,
        isSignalThread: false,
        isSignalCallThread: false,
      }),
    ).toBe(true);
  });
});

describe('signal call wiring', () => {
  it('routes signal audio and video through the per-signal plan, not the person-panel path', () => {
    expect(panelSource).toContain('startSignalThreadCall');
    expect(panelSource).toContain('planSignalThreadCall');
    expect(panelSource).toContain('runSignalThreadCallPlan');
    expect(panelSource).toContain("startSignalThreadCall('audio')");
    expect(panelSource).toContain("startSignalThreadCall('video')");
    expect(panelSource).toContain('launchPersonPanelCall(kind, target)');
    expect(panelSource).not.toContain(
      'showSidebarCallChrome && !isSignalThread',
    );
  });
});
