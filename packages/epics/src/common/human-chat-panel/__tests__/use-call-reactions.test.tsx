// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { EventType, RoomEvent } from 'matrix-js-sdk';
import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CallMood,
  SpaceGroupCallState,
} from '@hypha-platform/core/client';

import { useCallReactions } from '../use-call-reactions';

const ROOM_ID = '!call:example.org';
const ALICE = '@alice:example.org';
const BOB = '@bob:example.org';
const CAROL = '@carol:example.org';

type Content = Record<string, unknown>;
type StoredEvent = {
  id: string;
  type: string;
  sender: string;
  ts: number;
  content: Content;
  redacts?: string;
  redacted?: boolean;
};
type Membership = { eventId: string; userId: string; deviceId: string };
type Listener = (...args: unknown[]) => void;
type ViewProps = {
  memberships: Membership[];
  callState: SpaceGroupCallState;
  activeSpeakerKey: string | null;
};

function asMatrixEvent(
  stored: StoredEvent,
  { sending = false, age = 0 } = {},
): MatrixEvent {
  return {
    getId: () => (sending ? `~${stored.id}` : stored.id),
    getAge: () => age,
    getType: () => stored.type,
    getSender: () => stored.sender,
    getTs: () => stored.ts,
    getContent: () => (stored.redacted ? {} : stored.content),
    getWireContent: () => (stored.redacted ? {} : stored.content),
    getAssociatedId: () => stored.redacts,
    isRedacted: () => stored.redacted === true,
    status: sending ? 'sending' : null,
    event: { redacts: stored.redacts },
  } as unknown as MatrixEvent;
}

/**
 * One homeserver room shared by every client: events, relations, memberships.
 * As in matrix-js-sdk, a sender sees its own event on the timeline only while
 * it is still sending; the server's copy comes back as a local echo update.
 */
function createServer() {
  const events: StoredEvent[] = [];
  const listeners: { name: string; userId: string; listener: Listener }[] = [];
  const memberships: Membership[] = [];
  const views = new Set<() => void>();
  const joined = new Set<string>();
  let counter = 0;
  const room = { roomId: ROOM_ID } as Room;

  const emit = (
    name: string,
    to: (userId: string) => boolean,
    ...args: unknown[]
  ) => {
    for (const entry of [...listeners]) {
      if (entry.name === name && to(entry.userId)) entry.listener(...args);
    }
  };

  const publish = (
    input: Omit<StoredEvent, 'id' | 'ts'>,
    { age = 0, history = false, ownClock = 0 } = {},
  ) => {
    counter += 1;
    const stored = {
      ...input,
      id: `$event${counter}`,
      ts: Date.now() - ownClock,
    };
    const own = (userId: string) => userId === stored.sender;
    const others = (userId: string) => userId !== stored.sender;
    const live = { liveEvent: !history };
    emit(
      RoomEvent.Timeline,
      own,
      asMatrixEvent(stored, { sending: true }),
      room,
      false,
      false,
      live,
    );
    events.push(stored);
    emit(
      RoomEvent.Timeline,
      others,
      asMatrixEvent(stored, { age }),
      room,
      history,
      false,
      live,
    );
    emit(RoomEvent.LocalEchoUpdated, own, asMatrixEvent(stored), room);
    return stored;
  };

  /** A change that reaches nobody's timeline, as in a sync gap. */
  const resetTimeline = () => emit(RoomEvent.TimelineReset, () => true, room);

  const createClient = (userId: string) => {
    const sendEvent = vi.fn(
      async (_roomId: string, type: string, content: Content) => ({
        event_id: publish({ type, content, sender: userId }).id,
      }),
    );
    const redactEvent = vi.fn(async (_roomId: string, eventId: string) => {
      const target = events.find((event) => event.id === eventId);
      if (target) target.redacted = true;
      publish({
        type: EventType.RoomRedaction,
        content: {},
        sender: userId,
        redacts: eventId,
      });
      return { event_id: `$redaction-of-${eventId}` };
    });
    return {
      sendEvent,
      redactEvent,
      getUserId: () => userId,
      getDeviceId: () => `${userId}-device`,
      relations: vi.fn(async (_roomId: string, eventId: string) => ({
        events: events
          .filter(
            (event) =>
              (event.content['m.relates_to'] as Content | undefined)
                ?.event_id === eventId,
          )
          .map((event) => asMatrixEvent(event)),
      })),
      /** As a homeserver serves it: a redacted event keeps its id, not its content. */
      fetchRoomEvent: vi.fn(async (_roomId: string, eventId: string) => {
        const event = events.find((entry) => entry.id === eventId);
        if (!event)
          throw Object.assign(new Error('M_NOT_FOUND'), { httpStatus: 404 });
        return event.redacted
          ? {
              event_id: eventId,
              content: {},
              unsigned: { redacted_because: {} },
            }
          : { event_id: eventId, content: event.content, unsigned: {} };
      }),
      on: (name: string, listener: Listener) => {
        listeners.push({ name, userId, listener });
      },
      removeListener: (name: string, listener: Listener) => {
        const index = listeners.findIndex(
          (entry) => entry.name === name && entry.listener === listener,
        );
        if (index >= 0) listeners.splice(index, 1);
      },
    };
  };

  const syncViews = () => {
    for (const view of views) view();
  };

  /** A person joins the call on their own: a membership, a client, a hook. */
  const join = async (userId: string, client = createClient(userId)) => {
    const own = {
      /** A second join (a reload) is a new membership event. */
      eventId: joined.has(userId)
        ? `$member-${userId}-again`
        : `$member-${userId}`,
      userId,
      deviceId: `${userId}-device`,
    };
    joined.add(userId);
    act(() => {
      memberships.push(own);
      syncViews();
    });
    const props: ViewProps = {
      memberships: [...memberships],
      callState: 'connected',
      activeSpeakerKey: null,
    };
    const hook = renderHook(
      (current: ViewProps) =>
        useCallReactions({
          client: client as unknown as MatrixClient,
          roomId: ROOM_ID,
          memberships: current.memberships,
          callState: current.callState,
          currentUserId: userId,
          activeSpeakerKey: current.activeSpeakerKey,
        }),
      { initialProps: props },
    );
    const update = (patch: Partial<ViewProps> = {}) => {
      Object.assign(props, patch, { memberships: [...memberships] });
      hook.rerender({ ...props });
    };
    const view = () => update();
    views.add(view);
    /** The tab goes away without leaving the call. */
    const closeTab = () => {
      views.delete(view);
      hook.unmount();
    };
    await settle();
    return { client, hook, own, update, closeTab };
  };

  const setMemberships = async (next: (current: Membership[]) => void) => {
    act(() => {
      next(memberships);
      syncViews();
    });
    await settle();
  };

  return {
    events,
    publish,
    createClient,
    resetTimeline,
    join,
    setMemberships,
  };
}

/** Let relation reads and sends resolve. */
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

type Member = Awaited<ReturnType<ReturnType<typeof createServer>['join']>>;

async function toggleHand(member: Member) {
  await act(async () => {
    await member.hook.result.current.toggleRaiseHand();
  });
}

async function react(member: Member, emoji: string) {
  await act(async () => {
    await member.hook.result.current.sendReaction(emoji);
  });
}

async function mood(member: Member, kind: CallMood) {
  await act(async () => {
    await member.hook.result.current.sendMood(kind);
  });
}

const emojiOn = (viewer: Member, userId: string) =>
  viewer.hook.result.current
    .getTileReactions(userId)
    .emoji.map((reaction) => reaction.emoji);

const moodOn = (viewer: Member, userId: string) =>
  viewer.hook.result.current.getTileReactions(userId).mood?.kind ?? null;

const hands = (viewer: Member) =>
  viewer.hook.result.current.raisedHands.map((entry) => entry.userId);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useCallReactions between two people who each joined on their own', () => {
  it('shows a raised hand and its order to the other, and lowers it for both', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    await toggleHand(alice);
    await advance(1_000);
    await toggleHand(bob);

    for (const viewer of [alice, bob]) {
      expect(hands(viewer)).toEqual([ALICE, BOB]);
      expect(viewer.hook.result.current.getAttentionOrder(BOB)).toBe(2);
      expect(viewer.hook.result.current.localHandRaised).toBe(true);
    }
    expect(alice.client.sendEvent).toHaveBeenCalledWith(ROOM_ID, 'm.reaction', {
      'm.relates_to': {
        rel_type: 'm.annotation',
        event_id: alice.own.eventId,
        key: '\u{1F590}\u{FE0F}',
      },
    });

    await toggleHand(alice);

    /** One redaction, of the event the server has: never of a local echo. */
    expect(alice.client.redactEvent).toHaveBeenCalledTimes(1);
    expect(alice.client.redactEvent.mock.calls[0]?.[1]).toMatch(/^\$event/);
    expect(hands(alice)).toEqual([BOB]);
    expect(hands(bob)).toEqual([BOB]);
    expect(alice.hook.result.current.localHandRaised).toBe(false);
  });

  /** A reaction as another client would put it on the wire, without that client's own limits. */
  const publishReaction = (
    server: ReturnType<typeof createServer>,
    from: Member,
    content: Content,
  ) =>
    act(() => {
      server.publish({
        type: 'io.element.call.reaction',
        sender: from.own.userId,
        content: {
          'm.relates_to': {
            rel_type: 'm.reference',
            event_id: from.own.eventId,
          },
          name: 'generic',
          ...content,
        },
      });
    });

  it.each([
    ['energized', '⚡'],
    ['discouraged', '😔'],
    ['tension', '😤'],
  ] as const)(
    'shows the %s mood on both screens for 5 s',
    async (kind, emoji) => {
      const server = createServer();
      const alice = await server.join(ALICE);
      const bob = await server.join(BOB);

      await mood(alice, kind);

      expect(alice.client.sendEvent).toHaveBeenCalledWith(
        ROOM_ID,
        'io.element.call.reaction',
        {
          'm.relates_to': {
            rel_type: 'm.reference',
            event_id: alice.own.eventId,
          },
          emoji,
          name: 'generic',
          'io.hypha.call.mood': kind,
        },
      );
      for (const viewer of [alice, bob]) {
        expect(moodOn(viewer, ALICE)).toBe(kind);
        expect(emojiOn(viewer, ALICE)).toEqual([]);
      }
      expect(alice.hook.result.current.localMood).toBe(kind);
      expect(bob.hook.result.current.localMood).toBeNull();

      await advance(4_999);
      expect(moodOn(bob, ALICE)).toBe(kind);
      await advance(1);
      for (const viewer of [alice, bob])
        expect(moodOn(viewer, ALICE)).toBeNull();
      expect(alice.hook.result.current.localMood).toBeNull();
    },
  );

  it('makes the sender wait out its own mood', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    await mood(alice, 'energized');
    await advance(4_999);
    await mood(alice, 'tension');

    expect(alice.client.sendEvent).toHaveBeenCalledTimes(1);
    expect(moodOn(alice, ALICE)).toBe('energized');

    await advance(1);
    await mood(alice, 'tension');
    expect(moodOn(bob, ALICE)).toBe('tension');
  });

  it('takes one mood from two clicks in the same moment', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);

    await act(async () => {
      await Promise.all([
        alice.hook.result.current.sendMood('energized'),
        alice.hook.result.current.sendMood('tension'),
      ]);
    });

    expect(alice.client.sendEvent).toHaveBeenCalledTimes(1);
    expect(moodOn(alice, ALICE)).toBe('energized');
  });

  it('replaces a running mood on the receiver, for a full 5 s of its own', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    await mood(alice, 'energized');
    await advance(4_900);
    publishReaction(server, alice, {
      emoji: '😤',
      'io.hypha.call.mood': 'tension',
    });
    expect(moodOn(bob, ALICE)).toBe('tension');

    /** The first mood's timer is due now and must not end the second. */
    await advance(4_999);
    expect(moodOn(bob, ALICE)).toBe('tension');
    await advance(1);
    expect(moodOn(bob, ALICE)).toBeNull();
  });

  it('stamps a mood with the receiver’s own clock', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    act(() => {
      server.publish(
        {
          type: 'io.element.call.reaction',
          sender: ALICE,
          content: {
            'm.relates_to': {
              rel_type: 'm.reference',
              event_id: alice.own.eventId,
            },
            emoji: '⚡',
            name: 'generic',
            'io.hypha.call.mood': 'energized',
          },
        },
        { ownClock: 3_000 },
      );
    });

    expect(
      bob.hook.result.current.getTileReactions(ALICE).mood?.startedAt,
    ).toBe(Date.parse('2026-01-15T12:00:00Z'));
  });

  it('stacks emoji on both screens, each for 4.5 s', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    await react(alice, '👍');
    expect(alice.client.sendEvent).toHaveBeenCalledWith(
      ROOM_ID,
      'io.element.call.reaction',
      {
        'm.relates_to': {
          rel_type: 'm.reference',
          event_id: alice.own.eventId,
        },
        emoji: '👍',
        name: 'thumbsup',
      },
    );
    await advance(1_000);
    await react(alice, '🎉');

    for (const viewer of [alice, bob]) {
      expect(emojiOn(viewer, ALICE)).toEqual(['👍', '🎉']);
      expect(moodOn(viewer, ALICE)).toBeNull();
    }
    await advance(3_500);
    expect(emojiOn(bob, ALICE)).toEqual(['🎉']);
    await advance(1_000);
    expect(emojiOn(bob, ALICE)).toEqual([]);
  });

  it('pushes the oldest emoji out after five, even from a sender with no cap', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    for (const emoji of ['👍', '👏', '❤️', '😂', '😮', '🎉']) {
      publishReaction(server, alice, { emoji });
    }

    expect(emojiOn(bob, ALICE)).toEqual(['👏', '❤️', '😂', '😮', '🎉']);
    const ids = bob.hook.result.current
      .getTileReactions(ALICE)
      .emoji.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(5);
  });

  it('caps its own sends at five emoji per 4.5 s', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);

    for (let i = 0; i < 12; i += 1) await react(alice, '👍');
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(5);

    await advance(4_499);
    await react(alice, '🎉');
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(5);
    await advance(1);
    await react(alice, '🎉');
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(6);
    expect(emojiOn(alice, ALICE)).toEqual(['🎉']);
  });

  it('says when the cap is reached, and when it is over', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const capped = () => alice.hook.result.current.localEmojiCapped;

    for (let i = 0; i < 4; i += 1) await react(alice, '👍');
    expect(capped()).toBe(false);
    await react(alice, '👍');
    expect(capped()).toBe(true);
    await advance(4_500);
    expect(capped()).toBe(false);
  });

  it('does not count a failed send against the cap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);

    for (let i = 0; i < 5; i += 1) {
      alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));
      await react(alice, '👍');
    }
    expect(alice.hook.result.current.localEmojiCapped).toBe(false);
    await react(alice, '🎉');
    expect(emojiOn(alice, ALICE)).toEqual(['🎉']);
    warn.mockRestore();
  });

  it('flashes for 900 ms after the newest emoji, and not for a mood', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    const flash = () => bob.hook.result.current.getTileReactions(ALICE).flashId;

    await mood(alice, 'energized');
    expect(flash()).toBeNull();

    await react(alice, '👍');
    const first = flash();
    expect(first).not.toBeNull();
    await advance(600);
    await react(alice, '🎉');
    const second = flash();
    expect(second).not.toBe(first);
    await advance(600);
    expect(flash()).toBe(second);
    await advance(300);
    expect(flash()).toBeNull();
  });

  it('keeps a mood and emoji independent of each other', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    await mood(alice, 'discouraged');
    await react(alice, '👍');
    expect(moodOn(bob, ALICE)).toBe('discouraged');
    expect(emojiOn(bob, ALICE)).toEqual(['👍']);

    await advance(4_500);
    expect(moodOn(bob, ALICE)).toBe('discouraged');
    expect(emojiOn(bob, ALICE)).toEqual([]);

    await react(alice, '🎉');
    await advance(500);
    expect(moodOn(bob, ALICE)).toBeNull();
    expect(emojiOn(bob, ALICE)).toEqual(['🎉']);
  });

  it('shows an unknown mood as the emoji it was sent with', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    publishReaction(server, alice, {
      emoji: '🤠',
      'io.hypha.call.mood': 'jubilant',
    });

    expect(moodOn(bob, ALICE)).toBeNull();
    expect(emojiOn(bob, ALICE)).toEqual(['🤠']);
  });

  it('takes a mood or an emoji back off the tile when the send fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);

    alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));
    await mood(alice, 'tension');
    expect(moodOn(alice, ALICE)).toBeNull();
    alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));
    await react(alice, '👍');
    expect(emojiOn(alice, ALICE)).toEqual([]);

    /** And the failed mood does not make them wait. */
    await mood(alice, 'tension');
    expect(moodOn(alice, ALICE)).toBe('tension');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('a mood that fails to send does not move the energy of the call', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);
    alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));
    await mood(alice, 'energized');
    expect(alice.hook.result.current.getCallEnergy()).toBe(0);
    warn.mockRestore();
  });

  it('keeps the energy of the call from the moods each one sees', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await mood(alice, 'energized');
    await settle();
    const energy = (who: Member) => who.hook.result.current.getCallEnergy();
    expect(energy(alice)).toBeCloseTo(0.5);
    expect(energy(bob)).toBeCloseTo(0.5);
    await advance(12_000);
    expect(energy(bob)).toBe(0);
  });

  it('clears moods, emoji and the send cap on a room change', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const hookClient = alice.client as unknown as MatrixClient;
    const view = renderHook(
      (props: { roomId: string }) =>
        useCallReactions({
          client: hookClient,
          roomId: props.roomId,
          memberships: [alice.own],
          callState: 'connected',
          currentUserId: ALICE,
        }),
      { initialProps: { roomId: ROOM_ID } },
    );
    await settle();
    await act(async () => {
      await view.result.current.sendMood('energized');
      for (let i = 0; i < 5; i += 1)
        await view.result.current.sendReaction('👍');
    });
    expect(view.result.current.localMood).toBe('energized');

    view.rerender({ roomId: '!other:example.org' });
    await settle();

    expect(view.result.current.getTileReactions(ALICE)).toEqual({
      mood: null,
      emoji: [],
      flashId: null,
    });
    alice.client.sendEvent.mockClear();
    await act(async () => {
      await view.result.current.sendReaction('🎉');
    });
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(1);
  });

  it('shows a late joiner the hands already raised, read from the server', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    await toggleHand(bob);
    await toggleHand(bob);
    await react(alice, '👍');

    const carol = await server.join(CAROL);

    expect(hands(carol)).toEqual([ALICE]);
    expect(emojiOn(carol, ALICE)).toEqual([]);
    expect(carol.client.relations).toHaveBeenCalledWith(
      ROOM_ID,
      alice.own.eventId,
      'm.annotation',
      'm.reaction',
      expect.objectContaining({ limit: 50 }),
    );
  });

  it('drops a hand when its membership is gone', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(bob);

    await server.setMemberships((memberships) => {
      memberships.splice(
        memberships.findIndex((m) => m.userId === BOB),
        1,
      );
    });
    expect(hands(alice)).toEqual([]);
  });

  it('ignores events that do not point at the sender’s own membership', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    act(() => {
      server.publish({
        type: 'm.reaction',
        sender: CAROL,
        content: {
          'm.relates_to': {
            rel_type: 'm.annotation',
            event_id: alice.own.eventId,
            key: '\u{1F590}\u{FE0F}',
          },
        },
      });
      server.publish({
        type: 'io.element.call.reaction',
        sender: CAROL,
        content: {
          'm.relates_to': {
            rel_type: 'm.reference',
            event_id: alice.own.eventId,
          },
          emoji: '👍',
          name: 'thumbsup',
        },
      });
    });

    expect(hands(bob)).toEqual([]);
    expect(emojiOn(bob, CAROL)).toEqual([]);
    expect(emojiOn(bob, ALICE)).toEqual([]);
  });

  it('lets a withdraw win over a send still under way', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    await act(async () => {
      alice.hook.result.current.toggleRaiseHand();
    });
    /** Both clicks before the server has answered the first. */
    let land = () => {};
    const send = alice.client.sendEvent.getMockImplementation()!;
    await toggleHand(alice);
    alice.client.sendEvent.mockImplementationOnce(
      (...args) =>
        new Promise((resolve) => {
          land = () => resolve(send(...args));
        }),
    );
    await toggleHand(alice);
    await toggleHand(alice);
    expect(hands(alice)).toEqual([]);
    await act(async () => land());
    await settle();

    expect(hands(alice)).toEqual([]);
    expect(hands(bob)).toEqual([]);
    expect(alice.client.redactEvent).toHaveBeenCalledTimes(2);
  });

  it('keeps the hand up and tries again when a send or a lower fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));
    await toggleHand(alice);
    expect(hands(alice)).toEqual([ALICE]);
    expect(hands(bob)).toEqual([]);
    await advance(1_000);
    expect(hands(bob)).toEqual([ALICE]);

    alice.client.redactEvent.mockRejectedValueOnce(new Error('offline'));
    await toggleHand(alice);
    expect(hands(alice)).toEqual([]);
    expect(hands(bob)).toEqual([ALICE]);
    await advance(1_000);
    expect(hands(bob)).toEqual([]);
    warn.mockRestore();
  });

  it('never floats history or a reaction that arrives late', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    const reaction = {
      type: 'io.element.call.reaction',
      sender: ALICE,
      content: {
        'm.relates_to': {
          rel_type: 'm.reference',
          event_id: alice.own.eventId,
        },
        emoji: '👍',
        name: 'thumbsup',
      },
    };

    act(() => {
      server.publish(reaction, { history: true });
      server.publish(reaction, { age: 60_000 });
    });
    expect(emojiOn(bob, ALICE)).toEqual([]);

    act(() => {
      server.publish(reaction, { age: 1_000 });
    });
    expect(emojiOn(bob, ALICE)).toEqual(['👍']);
  });

  it('orders hands by the server’s time, not the clicker’s clock', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    await advance(1_000);

    /** Bob's clock runs a minute behind: his own click time would sort first. */
    bob.client.sendEvent.mockImplementationOnce(
      async (_room, type, content) => {
        vi.setSystemTime(new Date('2026-01-15T12:00:02Z'));
        const sent = server.publish({ type, content, sender: BOB });
        return { event_id: sent.id };
      },
    );
    vi.setSystemTime(new Date('2026-01-15T11:59:00Z'));
    await toggleHand(bob);

    expect(hands(bob)).toEqual([ALICE, BOB]);
    expect(hands(alice)).toEqual([ALICE, BOB]);
  });

  it('keeps a hand lowered when an older read answers after the redaction', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    const raised = server.events.at(-1)!;
    const stale = asMatrixEvent({ ...raised });

    const client = server.createClient(BOB);
    let answer: (value: { events: MatrixEvent[] }) => void = () => {};
    client.relations.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const bob = await server.join(BOB, client);
    await toggleHand(alice);
    await act(async () => {
      answer({ events: [stale] });
    });

    expect(hands(bob)).toEqual([]);
  });

  it('reads the hands again after a sync gap', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    const carol = await server.join(CAROL);
    await toggleHand(alice);

    // Carol misses Alice lowering and Bob raising.
    server.events.at(-1)!.redacted = true;
    server.events.push({
      id: '$missed',
      type: 'm.reaction',
      sender: BOB,
      ts: Date.now(),
      content: {
        'm.relates_to': {
          rel_type: 'm.annotation',
          event_id: bob.own.eventId,
          key: '\u{1F590}\u{FE0F}',
        },
      },
    });
    expect(hands(carol)).toEqual([ALICE]);

    act(() => server.resetTimeline());
    await settle();

    expect(hands(carol)).toEqual([BOB]);
  });

  it('tries again when reading the raised hands fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    const client = server.createClient(BOB);
    client.relations.mockRejectedValueOnce(new Error('timeout'));

    const bob = await server.join(BOB, client);
    expect(hands(bob)).toEqual([]);
    await advance(2_000);

    expect(hands(bob)).toEqual([ALICE]);
    warn.mockRestore();
  });

  it('ignores an older read that answers after a newer one', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    const stale = asMatrixEvent({ ...server.events.at(-1)! });

    const client = server.createClient(BOB);
    let answer: (value: { events: MatrixEvent[] }) => void = () => {};
    client.relations.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const bob = await server.join(BOB, client);

    // Alice lowers in a sync gap; the read after it finds no hand.
    server.events.at(-1)!.redacted = true;
    act(() => server.resetTimeline());
    await settle();
    await act(async () => {
      answer({ events: [stale] });
    });

    expect(hands(bob)).toEqual([]);
  });

  it.each([
    ['on the timeline', ALICE, '@other-device:example.org'],
    ['as our own echo', ALICE, ALICE],
  ])(
    'keeps a hand down when lowering fails after the removal arrived %s',
    async (_how, userId, redactor) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const server = createServer();
      const alice = await server.join(userId);
      await toggleHand(alice);
      alice.client.redactEvent.mockImplementationOnce(
        async (_room, eventId) => {
          server.publish({
            type: EventType.RoomRedaction,
            content: {},
            sender: redactor,
            redacts: eventId,
          });
          throw new Error('timeout');
        },
      );

      await toggleHand(alice);

      expect(hands(alice)).toEqual([]);
      warn.mockRestore();
    },
  );
});

/** matrix-js-sdk sends a membership again: same device, new event id. */
const renew = (
  server: ReturnType<typeof createServer>,
  member: Member,
  eventId: string,
) =>
  server.setMemberships((memberships) => {
    const index = memberships.findIndex((m) => m.userId === member.own.userId);
    memberships[index] = { ...member.own, eventId };
  });

async function away(member: Member, value: boolean) {
  await act(async () => {
    member.hook.result.current.setAway(value);
  });
  await settle();
}

const sentKeys = (member: Member) =>
  member.client.sendEvent.mock.calls.map(
    (call) => (call[2]['m.relates_to'] as Content).key,
  );

const HAND = '\u{1F590}\u{FE0F}';
const AWAY = 'io.hypha.call.away';

describe('useCallReactions: Attention keeps its place, and Away', () => {
  it('sends a hand again on a new membership, with the time of the first raise', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    const raisedAt = Date.now();
    await advance(1_000);
    await toggleHand(bob);
    await advance(60_000);

    await renew(server, alice, '$renewed');

    expect(alice.client.sendEvent).toHaveBeenLastCalledWith(
      ROOM_ID,
      'm.reaction',
      {
        'm.relates_to': {
          rel_type: 'm.annotation',
          event_id: '$renewed',
          key: HAND,
        },
        'io.hypha.call.raised_at': raisedAt,
      },
    );
    for (const viewer of [alice, bob]) {
      expect(hands(viewer)).toEqual([ALICE, BOB]);
    }
    await advance(20_000);
    expect(hands(bob)).toEqual([ALICE, BOB]);
  });

  it('holds a hand over a new membership, then drops it if nothing is sent', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    /** As Element: it never sends the hand again. */
    alice.client.sendEvent.mockImplementation(() => new Promise(() => {}));

    await renew(server, alice, '$renewed');
    expect(hands(bob)).toEqual([ALICE]);
    await advance(14_000);
    expect(hands(bob)).toEqual([ALICE]);
    await advance(1_500);
    expect(hands(bob)).toEqual([]);
  });

  it('drops a held hand when it is taken back during the hold', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    const send = alice.client.sendEvent.getMockImplementation()!;
    alice.client.sendEvent.mockImplementation(() => new Promise(() => {}));
    await renew(server, alice, '$renewed');
    alice.client.sendEvent.mockImplementation(send);

    await act(async () => {
      await alice.client.redactEvent(
        ROOM_ID,
        server.events.find((event) => event.type === 'm.reaction')!.id,
      );
    });

    expect(hands(bob)).toEqual([]);
  });

  it('keeps the place while Away, and shows no Attention', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    await advance(1_000);
    await toggleHand(bob);

    await away(alice, true);

    for (const viewer of [alice, bob]) {
      const value = viewer.hook.result.current;
      expect(value.isAway(ALICE)).toBe(true);
      expect(value.isAttentionShown(ALICE)).toBe(false);
      expect(value.getAttentionOrder(ALICE)).toBe(1);
      expect(value.raisedHands.map((entry) => entry.away)).toEqual([
        true,
        false,
      ]);
    }

    await away(alice, false);
    for (const viewer of [alice, bob]) {
      expect(viewer.hook.result.current.isAway(ALICE)).toBe(false);
      expect(viewer.hook.result.current.isAttentionShown(ALICE)).toBe(true);
      expect(viewer.hook.result.current.getAttentionOrder(ALICE)).toBe(1);
    }
  });

  it('puts Away on a new membership before the hand, and no hand without it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    const raisedAt = alice.hook.result.current.raisedHands[0]!.raisedAt;
    await away(alice, true);
    await advance(5_000);
    alice.client.sendEvent.mockClear();
    alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));

    await renew(server, alice, '$renewed');
    expect(sentKeys(alice)).toEqual([AWAY]);
    await advance(1_000);
    expect(sentKeys(alice)).toEqual([AWAY, AWAY, HAND]);
    expect(raisedAt).toBeLessThan(Date.now() - 5_000);
    expect(alice.client.sendEvent.mock.lastCall![2]).toMatchObject({
      'io.hypha.call.raised_at': raisedAt,
    });
    warn.mockRestore();
  });

  it('sends the hand again before taking Away down', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    await away(alice, true);
    const send = alice.client.sendEvent.getMockImplementation()!;
    let land = () => {};
    alice.client.sendEvent.mockImplementation(send);
    await renew(server, alice, '$renewed');
    await server.setMemberships((memberships) => {
      memberships[0] = { ...alice.own, eventId: '$renewed-again' };
    });
    alice.client.redactEvent.mockClear();
    alice.client.sendEvent.mockImplementationOnce(
      (...args) =>
        new Promise((resolve) => {
          land = () => resolve(send(...args));
        }),
    );
    await server.setMemberships((memberships) => {
      memberships[0] = { ...alice.own, eventId: '$renewed-third' };
    });

    await away(alice, false);
    /** The send under way is Away's: it lands, is not wanted, and the hand goes first. */
    await act(async () => land());
    await settle();

    const redacted = alice.client.redactEvent.mock.calls.map((call) => call[1]);
    const handAt = server.events.findIndex(
      (event) =>
        (event.content['m.relates_to'] as Content | undefined)?.event_id ===
          '$renewed-third' &&
        (event.content['m.relates_to'] as Content).key === HAND,
    );
    const firstAwayDown = server.events.findIndex(
      (event) => event.redacts && redacted.includes(event.redacts),
    );
    expect(handAt).toBeGreaterThan(-1);
    expect(firstAwayDown).toBeGreaterThan(handAt);
    expect(alice.hook.result.current.localAway).toBe(false);
  });

  /** Alice's second device, with a hand and an Away of its own. */
  const addTablet = async (server: ReturnType<typeof createServer>) => {
    const tablet = {
      userId: ALICE,
      deviceId: 'alice-tablet',
      eventId: '$member-alice-tablet',
    };
    await server.setMemberships((memberships) => memberships.push(tablet));
    act(() => {
      for (const key of [HAND, AWAY]) {
        server.publish({
          type: 'm.reaction',
          sender: ALICE,
          content: {
            'm.relates_to': {
              rel_type: 'm.annotation',
              event_id: tablet.eventId,
              key,
            },
          },
        });
      }
    });
    return tablet;
  };

  it('takes back hands and Aways of the person’s other device', async () => {
    const server = createServer();
    const phone = await server.join(ALICE);
    const bob = await server.join(BOB);
    await addTablet(server);
    expect(phone.hook.result.current.isAway(ALICE)).toBe(true);
    expect(hands(bob)).toEqual([ALICE]);

    await away(phone, false);
    await toggleHand(phone);
    await settle();

    expect(bob.hook.result.current.isAway(ALICE)).toBe(false);
    expect(hands(bob)).toEqual([]);
  });

  it('shows the other device’s Away without being Away on this one', async () => {
    const server = createServer();
    const phone = await server.join(ALICE);
    await addTablet(server);
    expect(phone.hook.result.current.localAway).toBe(true);
    expect(phone.hook.result.current.deviceAway).toBe(false);
    await away(phone, false);
    await away(phone, true);
    expect(phone.hook.result.current.deviceAway).toBe(true);
  });

  it('finds a hand behind many newer emoji', async () => {
    const server = createServer();
    const bob = await server.join(BOB);
    await toggleHand(bob);
    const client = server.createClient(ALICE);
    const read = client.relations.getMockImplementation()!;
    client.relations.mockImplementation((async (
      roomId: string,
      eventId: string,
      _rel: string,
      _type: string,
      opts: { from?: string },
    ) =>
      opts.from === 'older'
        ? read(roomId, eventId)
        : { events: [], nextBatch: 'older' }) as never);
    const alice = await server.join(ALICE, client);
    expect(hands(alice)).toEqual([BOB]);
  });

  it('does not lower the hand when others’ hands could not all be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    await server.join(BOB);
    const client = server.createClient(ALICE);
    let page = 0;
    client.relations.mockImplementation((async () => ({
      events: [],
      nextBatch: `page${(page += 1)}`,
    })) as never);
    const alice = await server.join(ALICE, client);
    await toggleHand(alice);
    act(() => alice.update({ activeSpeakerKey: ALICE }));
    await advance(5_000);
    expect(alice.hook.result.current.localHandRaised).toBe(true);
    warn.mockRestore();
  });

  it('keeps a hand down that was taken back right after a renewal', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    // The old copy stays: only the new one is taken back, by another device.
    alice.client.redactEvent.mockImplementation(
      () => new Promise<never>(() => {}),
    );
    await renew(server, alice, '$renewed');
    const copy = server.events.filter(
      (event) =>
        (event.content['m.relates_to'] as Content | undefined)?.event_id ===
        '$renewed',
    );
    expect(copy).toHaveLength(1);
    expect(hands(bob)).toEqual([ALICE]);
    act(() => {
      copy[0]!.redacted = true;
      server.publish({
        type: EventType.RoomRedaction,
        content: {},
        sender: ALICE,
        redacts: copy[0]!.id,
      });
    });
    expect(hands(bob)).toEqual([]);
  });

  it('drops a held hand when its new copy turns out to be taken back already', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const bob = await server.join(BOB);
    const alice = await server.join(ALICE);
    await toggleHand(bob);
    bob.closeTab();
    // The read of the renewed membership sees the copy before its removal, and is cut short.
    let land = () => {};
    const landed = new Promise<void>((resolve) => (land = resolve));
    alice.client.relations.mockImplementation((async () => {
      await landed;
      return {
        events: [
          asMatrixEvent({
            id: '$copy',
            type: EventType.Reaction,
            sender: BOB,
            ts: Date.now(),
            content: {
              'm.relates_to': {
                rel_type: 'm.annotation',
                event_id: '$renewed',
                key: HAND,
              },
            },
          }),
        ],
        nextBatch: 'more',
      };
    }) as never);
    await server.setMemberships((memberships) => {
      const own = memberships.find((m) => m.userId === BOB)!;
      memberships.splice(memberships.indexOf(own), 1, {
        ...own,
        eventId: '$renewed',
      });
    });
    expect(hands(alice)).toEqual([BOB]);
    act(() => {
      server.publish({
        type: EventType.RoomRedaction,
        content: {},
        sender: BOB,
        redacts: '$copy',
      });
    });
    expect(hands(alice)).toEqual([BOB]);
    await act(async () => land());
    await settle();
    expect(hands(alice)).toEqual([]);
    warn.mockRestore();
  });

  it('does not lower the hand for someone whose Away could not be checked yet', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const bob = await server.join(BOB);
    const alice = await server.join(ALICE);
    await toggleHand(bob);
    await away(bob, true);
    await toggleHand(alice);
    // In the gap Bob comes back, and the first check of the missing Away fails.
    server.events.find(
      (event) =>
        (event.content['m.relates_to'] as Content | undefined)?.key === AWAY,
    )!.redacted = true;
    const read = alice.client.relations.getMockImplementation()!;
    alice.client.relations.mockImplementation(async (...args) => ({
      events: (await read(...args)).events.filter(
        (event) => !event.isRedacted(),
      ),
    }));
    alice.client.fetchRoomEvent.mockRejectedValueOnce(new Error('offline'));
    act(() => alice.update({ activeSpeakerKey: ALICE }));
    act(() => server.resetTimeline());
    await advance(1_900);
    expect(alice.hook.result.current.localHandRaised).toBe(true);
    await advance(10_000);
    expect(alice.client.fetchRoomEvent.mock.calls.length).toBeGreaterThan(1);
    expect(alice.hook.result.current.raisedHands).toMatchObject([
      { userId: BOB, away: false },
      { userId: ALICE },
    ]);
    warn.mockRestore();
  });

  it('raises on the first click after the other device left with a hand up', async () => {
    const server = createServer();
    const phone = await server.join(ALICE);
    const tablet = await addTablet(server);
    await server.setMemberships((memberships) =>
      memberships.splice(
        memberships.findIndex((m) => m.eventId === tablet.eventId),
        1,
      ),
    );
    expect(phone.hook.result.current.localHandRaised).toBe(false);

    await toggleHand(phone);
    expect(phone.hook.result.current.localHandRaised).toBe(true);
    expect(sentKeys(phone)).toEqual([HAND]);
  });

  it('does not lower the hand while another’s hand is still being read', async () => {
    const server = createServer();
    const bob = await server.join(BOB);
    await toggleHand(bob);
    const client = server.createClient(ALICE);
    const read = client.relations.getMockImplementation()!;
    let land = () => {};
    const landed = new Promise<void>((resolve) => (land = resolve));
    client.relations.mockImplementation(async (...args) => {
      await landed;
      return read(...args);
    });
    const alice = await server.join(ALICE, client);
    await toggleHand(alice);

    act(() => alice.update({ activeSpeakerKey: ALICE }));
    await advance(2_000);
    expect(alice.hook.result.current.localHandRaised).toBe(true);

    await act(async () => land());
    await advance(2_000);
    expect(hands(alice)).toEqual([BOB, ALICE]);
  });

  it('reads again someone who dropped out while being read, before lowering for them', async () => {
    const server = createServer();
    const bob = await server.join(BOB);
    await toggleHand(bob);
    await advance(1_000);
    const client = server.createClient(ALICE);
    const read = client.relations.getMockImplementation()!;
    const reads: (() => void)[] = [];
    client.relations.mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => reads.push(resolve));
      return read(...args);
    });
    const alice = await server.join(ALICE, client);
    await toggleHand(alice);

    // The first read of Bob answers while Bob is out of the call: the hand matches nobody.
    const gone: Membership[] = [];
    await server.setMemberships((memberships) => {
      gone.push(
        ...memberships.splice(
          memberships.findIndex((m) => m.userId === BOB),
          1,
        ),
      );
    });
    await act(async () => reads.splice(0).forEach((go) => go()));
    await server.setMemberships((memberships) => memberships.push(...gone));
    expect(hands(alice)).toEqual([ALICE]);

    act(() => alice.update({ activeSpeakerKey: ALICE }));
    await advance(3_000);
    expect(alice.hook.result.current.localHandRaised).toBe(true);
    await act(async () => reads.splice(0).forEach((go) => go()));
    await settle();
    expect(hands(alice)).toEqual([BOB, ALICE]);
  });

  it('keeps a new call’s hand when the one of the call before is taken back late', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    const earlier = server.events.find(
      (event) => event.type === EventType.Reaction,
    )!;
    await server.setMemberships((memberships) => memberships.splice(0));
    act(() => alice.update({ callState: 'idle' }));
    await server.setMemberships((memberships) =>
      memberships.push({ ...alice.own, eventId: '$next-call' }),
    );
    act(() => alice.update({ callState: 'connected' }));
    await settle();
    await toggleHand(alice);
    expect(alice.hook.result.current.localHandRaised).toBe(true);

    act(() => {
      earlier.redacted = true;
      server.publish({
        type: EventType.RoomRedaction,
        content: {},
        sender: ALICE,
        redacts: earlier.id,
      });
    });
    await settle();
    expect(alice.hook.result.current.localHandRaised).toBe(true);
  });

  it('does not send again what was taken back from another device', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    const hand = server.events.at(-1)!;

    await act(async () => {
      hand.redacted = true;
      server.publish({
        type: 'm.room.redaction',
        sender: ALICE,
        content: {},
        redacts: hand.id,
      });
    });
    alice.client.sendEvent.mockClear();
    await renew(server, alice, '$renewed');

    expect(alice.client.sendEvent).not.toHaveBeenCalled();
    expect(alice.hook.result.current.localHandRaised).toBe(false);
  });

  it.each([
    ['fresh', 60_000, true],
    ['stale', 3 * 60_000, false],
  ])('after a reload, a %s saved status', async (_, gap, restored) => {
    const server = createServer();
    const first = await server.join(ALICE);
    await toggleHand(first);
    await away(first, true);
    first.closeTab();
    await advance(gap);
    await server.setMemberships((memberships) => memberships.splice(0));

    const again = await server.join(ALICE);
    await settle();

    expect(again.hook.result.current.localAway).toBe(restored);
    expect(again.hook.result.current.localHandRaised).toBe(restored);
  });

  it('forgets the status when the call ends', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    await away(alice, true);

    await act(async () => alice.update({ callState: 'idle' }));
    await server.setMemberships((memberships) => memberships.splice(0));

    expect(alice.hook.result.current.localAway).toBe(false);
    expect(sessionStorage.length).toBe(0);
  });

  it.each([
    ['nobody else', false, false, true],
    ['another present hand', true, false, false],
    ['another hand that is Away', true, true, true],
  ])(
    'lowers the new main speaker’s hand with %s',
    async (_, bobRaises, bobAway, lowers) => {
      const server = createServer();
      const alice = await server.join(ALICE);
      const bob = await server.join(BOB);
      await act(async () => alice.update({ activeSpeakerKey: BOB }));
      await toggleHand(alice);
      if (bobRaises) await toggleHand(bob);
      if (bobAway) await away(bob, true);

      await act(async () => alice.update({ activeSpeakerKey: ALICE }));
      await settle();

      expect(alice.hook.result.current.localHandRaised).toBe(!lowers);
    },
  );

  describe('when another drops out of the call (#3043)', () => {
    /** Bob is first in line, Alice second; Bob's tab goes away and he leaves the call. */
    async function bobDropsOut({ raises = true, isAway = false } = {}) {
      const server = createServer();
      const alice = await server.join(ALICE);
      const bob = await server.join(BOB);
      if (raises) await toggleHand(bob);
      if (isAway) await away(bob, true);
      await advance(1_000);
      await toggleHand(alice);
      await act(async () => alice.update({ activeSpeakerKey: BOB }));
      bob.closeTab();
      await server.setMemberships((memberships) => {
        memberships.splice(
          memberships.findIndex((m) => m.userId === BOB),
          1,
        );
      });
      return { server, alice };
    }
    const speaks = async (member: Member) => {
      await act(async () => member.update({ activeSpeakerKey: ALICE }));
      await settle();
    };

    it('keeps the hand of the next in line, and the order once they are back', async () => {
      const { server, alice } = await bobDropsOut();
      await advance(10_000);
      expect(hands(alice)).toEqual([ALICE]);
      await speaks(alice);
      expect(alice.hook.result.current.localHandRaised).toBe(true);

      await server.join(BOB);
      await settle();
      expect(hands(alice)).toEqual([BOB, ALICE]);
    });

    it.each([
      ['they are gone for longer', {}, 31_000],
      ['they had no hand up', { raises: false }, 1_000],
      ['they were Away', { isAway: true }, 1_000],
    ])('lowers it when %s', async (_, how, after) => {
      const { alice } = await bobDropsOut(how);
      await advance(after);
      await speaks(alice);
      expect(alice.hook.result.current.localHandRaised).toBe(false);
    });

    it('lowers it after all when they do not come back', async () => {
      const { alice } = await bobDropsOut();
      await speaks(alice);
      await advance(28_000);
      expect(alice.hook.result.current.localHandRaised).toBe(true);
      await advance(3_000);
      expect(alice.hook.result.current.localHandRaised).toBe(false);
    });

    it('does not take our own refresh of the call for others dropping out', async () => {
      const server = createServer();
      const alice = await server.join(ALICE);
      const bob = await server.join(BOB);
      await toggleHand(bob);
      const all: Membership[] = [];
      await server.setMemberships((memberships) => {
        all.push(...memberships.splice(0));
      });
      await server.setMemberships((memberships) => memberships.push(...all));
      await toggleHand(bob);
      await toggleHand(alice);
      expect(hands(alice)).toEqual([ALICE]);
      await act(async () => alice.update({ activeSpeakerKey: BOB }));
      await speaks(alice);
      expect(alice.hook.result.current.localHandRaised).toBe(false);
    });

    it('lowers it once they are back and lowered theirs', async () => {
      const { server, alice } = await bobDropsOut();
      await advance(5_000);
      const bob = await server.join(BOB);
      await settle();
      await toggleHand(bob);
      await settle();
      expect(hands(alice)).toEqual([ALICE]);
      await speaks(alice);
      expect(alice.hook.result.current.localHandRaised).toBe(false);
    });
  });

  it('keeps its own hand when a read after a sync gap misses it', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    await toggleHand(alice);
    // The server has not indexed it yet.
    alice.client.relations.mockImplementationOnce(async () => ({ events: [] }));

    act(() => server.resetTimeline());
    await settle();

    expect(hands(alice)).toEqual([ALICE]);
    const bob = await server.join(BOB);
    expect(hands(bob)).toEqual([ALICE]);
  });

  it('goes Away while reconnecting, and sends it once connected', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    act(() => alice.update({ callState: 'connecting' }));
    await away(alice, true);
    expect(alice.hook.result.current.localAway).toBe(true);
    expect(sentKeys(alice)).toEqual([]);

    act(() => alice.update({ callState: 'connected' }));
    await settle();
    expect(sentKeys(alice)).toEqual([AWAY]);
  });
});
