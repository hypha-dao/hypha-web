// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { EventType, RoomEvent } from 'matrix-js-sdk';
import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CallMood } from '@hypha-platform/core/client';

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
      eventId: `$member-${userId}`,
      userId,
      deviceId: `${userId}-device`,
    };
    act(() => {
      memberships.push(own);
      syncViews();
    });
    const hook = renderHook(
      (props: { memberships: Membership[] }) =>
        useCallReactions({
          client: client as unknown as MatrixClient,
          roomId: ROOM_ID,
          memberships: props.memberships,
          callState: 'connected',
          currentUserId: userId,
        }),
      { initialProps: { memberships: [...memberships] } },
    );
    views.add(() => hook.rerender({ memberships: [...memberships] }));
    await settle();
    return { client, hook, own };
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
      expect(viewer.hook.result.current.getRaiseHandOrder(BOB)).toBe(2);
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

  it('sends Be right back past the emoji cap, once while it shows', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);

    for (let i = 0; i < 5; i += 1) await react(alice, '👍');
    await react(alice, '⏳');
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(6);
    expect(emojiOn(bob, ALICE).at(-1)).toBe('⏳');
    await react(alice, '⏳');
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(6);
    await advance(4_500);
    await react(alice, '⏳');
    expect(alice.client.sendEvent).toHaveBeenCalledTimes(7);
  });

  it('gives the emoji a failed Be right back pushed out its place back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createServer();
    const alice = await server.join(ALICE);
    const five = ['👍', '👏', '🎉', '😂', '🚀'];

    for (const emoji of five) await react(alice, emoji);
    let fail = (_: Error) => {};
    alice.client.sendEvent.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    act(() => {
      void alice.hook.result.current.sendReaction('⏳');
    });
    expect(emojiOn(alice, ALICE)).toEqual([...five.slice(1), '⏳']);
    await act(async () => fail(new Error('offline')));
    await settle();
    expect(emojiOn(alice, ALICE)).toEqual(five);
    await advance(4_500);
    expect(emojiOn(alice, ALICE)).toEqual([]);
    warn.mockRestore();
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
    );
  });

  it('drops a hand when its membership is replaced or gone', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const bob = await server.join(BOB);
    await toggleHand(alice);
    await toggleHand(bob);

    await server.setMemberships((memberships) => {
      const index = memberships.findIndex((m) => m.userId === ALICE);
      memberships[index] = { ...alice.own, eventId: '$member-alice-renewed' };
    });
    expect(hands(bob)).toEqual([BOB]);
    expect(alice.hook.result.current.localHandRaised).toBe(false);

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

  it('takes one click at a time while a hand is being sent', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);

    await act(async () => {
      const first = alice.hook.result.current.toggleRaiseHand();
      const second = alice.hook.result.current.toggleRaiseHand();
      await Promise.all([first, second]);
    });

    expect(alice.client.sendEvent).toHaveBeenCalledTimes(1);
    expect(alice.client.redactEvent).not.toHaveBeenCalled();
    expect(hands(alice)).toEqual([ALICE]);
  });

  it('puts the hand back as it was when the send fails', async () => {
    const server = createServer();
    const alice = await server.join(ALICE);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    alice.client.sendEvent.mockRejectedValueOnce(new Error('offline'));
    await toggleHand(alice);
    expect(hands(alice)).toEqual([]);

    await toggleHand(alice);
    alice.client.redactEvent.mockRejectedValueOnce(new Error('offline'));
    await toggleHand(alice);
    expect(hands(alice)).toEqual([ALICE]);
    expect(warn).toHaveBeenCalledTimes(2);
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
