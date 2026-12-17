'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { EventType, RelationType, RoomEvent } from 'matrix-js-sdk';
import type {
  IRoomTimelineData,
  MatrixClient,
  MatrixEvent,
  Room,
} from 'matrix-js-sdk';
import {
  CALL_EMOJI_REACTION_MAX,
  CALL_EMOJI_REACTION_MS,
  CALL_MOOD_MS,
  lowerCallHand,
  orderCallRaisedHands,
  parseCallRaisedHand,
  parseCallReaction,
  raiseCallHand,
  sendCallReaction,
  type CallHandReaction,
  type CallMembershipRef,
  type CallMood,
  type SpaceGroupCallState,
} from '@hypha-platform/core/client';
import { CALL_BE_RIGHT_BACK_EMOJI } from './call-zoom-reaction-catalog';

export type CallMoodReaction = {
  id: number;
  kind: CallMood;
  /** This client's clock when the mood started here: at the click, or on arrival. */
  startedAt: number;
};

export type CallEmojiReaction = { id: number; emoji: string; at: number };

/** What one person's tile shows of their reactions right now. */
export type CallTileReactions = {
  mood: CallMoodReaction | null;
  /** Oldest first, the newest five. */
  emoji: readonly CallEmojiReaction[];
  /** Set for a moment after an emoji: the id of that emoji. */
  flashId: number | null;
};

export const NO_CALL_TILE_REACTIONS: CallTileReactions = {
  mood: null,
  emoji: [],
  flashId: null,
};

/**
 * One more than a tile shows: an own send that fails (Be right back on top of five emoji) gives the
 * emoji it pushed out its place back.
 */
const KEPT_EMOJI = CALL_EMOJI_REACTION_MAX + 1;

/** How long a tile's ring flashes after an emoji. */
export const CALL_EMOJI_FLASH_MS = 900;

export type UseCallReactionsOptions = {
  client: MatrixClient | null;
  /** The call's room, whatever page is being browsed. */
  roomId: string | null;
  /** Current memberships of the joined call; empty outside one. */
  memberships: readonly CallMembershipRef[];
  callState: SpaceGroupCallState;
  currentUserId: string | null;
};

/** Own hand between the click and the server's answer. */
const PENDING_HAND_ID = 'pending';
/** Older than this on arrival (a catch-up after a sync gap), a reaction is past. */
const REACTION_STALE_MS = 10_000;
/** Waits before reading hands again after a failed read. */
const READ_RETRY_MS = [2_000, 10_000, 30_000];

export function useCallReactions({
  client,
  roomId,
  memberships,
  callState,
  currentUserId,
}: UseCallReactionsOptions) {
  const callRoomId = roomId?.trim() || null;
  /** By reaction event id. */
  const [hands, setHands] = useState<ReadonlyMap<string, CallHandReaction>>(
    () => new Map(),
  );
  const membershipsRef = useRef(memberships);
  membershipsRef.current = memberships;
  /** Lowered hands: a relations read may still return one. */
  const loweredRef = useRef(new Set<string>());
  /** Membership ids whose hands were already read from the server. */
  const readRef = useRef(new Set<string>());
  /** The latest read of each membership: an older answer is out of date. */
  const latestReadRef = useRef(new Map<string, number>());
  const readCountRef = useRef(0);
  /** Removals the server has told us about, as opposed to ones we asked for. */
  const removedRef = useRef(new Set<string>());
  /** Failed reads per membership id, and their pending retries. */
  const readFailuresRef = useRef(new Map<string, number>());
  const retryTimersRef = useRef(new Set<number>());
  /** Bumped to read hands again. */
  const [readRound, readAgain] = useReducer((value: number) => value + 1, 0);
  const handsRef = useRef(hands);
  handsRef.current = hands;
  const roomKeyRef = useRef(callRoomId);
  roomKeyRef.current = callRoomId;
  const togglingRef = useRef(false);
  const tileReactionsRef = useRef(new Map<string, CallTileReactions>());
  const reactionTimersRef = useRef(new Set<number>());
  const reactionIdRef = useRef(0);
  /** When we sent each of our recent emoji. */
  const emojiSendsRef = useRef<number[]>([]);
  const [reactionsVersion, bumpReactions] = useReducer(
    (value: number) => value + 1,
    0,
  );

  const ownMembershipEventId =
    memberships.find(
      (m) =>
        m.userId === currentUserId && m.deviceId === client?.getDeviceId?.(),
    )?.eventId ?? null;
  const canSendCallReactions =
    callState === 'connected' &&
    Boolean(client && callRoomId && ownMembershipEventId);

  const addHand = useCallback((hand: CallHandReaction) => {
    if (loweredRef.current.has(hand.eventId)) return;
    setHands((prev) => new Map(prev).set(hand.eventId, hand));
  }, []);

  const removeHands = useCallback((eventIds: readonly string[]) => {
    setHands((prev) => {
      if (!eventIds.some((id) => prev.has(id))) return prev;
      const next = new Map(prev);
      for (const id of eventIds) next.delete(id);
      return next;
    });
  }, []);

  const patchTileReactions = useCallback(
    (
      userId: string,
      patch: (current: CallTileReactions) => CallTileReactions,
    ) => {
      const current =
        tileReactionsRef.current.get(userId) ?? NO_CALL_TILE_REACTIONS;
      const next = patch(current);
      if (next === current) return;
      if (!next.mood && next.emoji.length === 0 && next.flashId === null) {
        tileReactionsRef.current.delete(userId);
      } else {
        tileReactionsRef.current.set(userId, next);
      }
      bumpReactions();
    },
    [],
  );

  const afterDelay = useCallback((ms: number, run: () => void) => {
    const timer = window.setTimeout(() => {
      reactionTimersRef.current.delete(timer);
      run();
    }, ms);
    reactionTimersRef.current.add(timer);
  }, []);

  /** Takes one mood or emoji off a tile; anything newer stays. */
  const dropReaction = useCallback(
    (userId: string, id: number) => {
      patchTileReactions(userId, (current) => {
        const emoji = current.emoji.filter((entry) => entry.id !== id);
        const mood = current.mood?.id === id ? null : current.mood;
        const flashId = current.flashId === id ? null : current.flashId;
        return emoji.length === current.emoji.length &&
          mood === current.mood &&
          flashId === current.flashId
          ? current
          : { mood, emoji, flashId };
      });
    },
    [patchTileReactions],
  );

  /** Replaces a running mood: a sender waits out its own before the next. */
  const showMood = useCallback(
    (userId: string, kind: CallMood) => {
      const id = ++reactionIdRef.current;
      patchTileReactions(userId, (current) => ({
        ...current,
        mood: { id, kind, startedAt: Date.now() },
      }));
      afterDelay(CALL_MOOD_MS, () => dropReaction(userId, id));
      return id;
    },
    [afterDelay, dropReaction, patchTileReactions],
  );

  const showEmoji = useCallback(
    (userId: string, emoji: string) => {
      const id = ++reactionIdRef.current;
      patchTileReactions(userId, (current) => ({
        ...current,
        emoji: [...current.emoji, { id, emoji, at: Date.now() }].slice(
          -KEPT_EMOJI,
        ),
        flashId: id,
      }));
      afterDelay(CALL_EMOJI_FLASH_MS, () =>
        patchTileReactions(userId, (current) =>
          current.flashId === id ? { ...current, flashId: null } : current,
        ),
      );
      afterDelay(CALL_EMOJI_REACTION_MS, () => dropReaction(userId, id));
      return id;
    },
    [afterDelay, dropReaction, patchTileReactions],
  );

  useEffect(() => {
    if (!client || !callRoomId) return;
    const onRemoved = (event: MatrixEvent) => {
      const target = event.getAssociatedId() ?? event.event.redacts;
      if (!target) return;
      removedRef.current.add(target);
      loweredRef.current.add(target);
      removeHands([target]);
    };
    const onTimeline = (
      event: MatrixEvent,
      room: Room | undefined,
      toStartOfTimeline?: boolean,
      _removed?: boolean,
      data?: IRoomTimelineData,
    ) => {
      if (room?.roomId !== callRoomId) return;
      /** Our own events still sending: the send call itself updates the state. */
      if (event.status) return;
      if (event.getType() === EventType.RoomRedaction) {
        onRemoved(event);
        return;
      }
      const hand = parseCallRaisedHand(event, membershipsRef.current);
      if (hand) {
        addHand(hand);
        return;
      }
      /** Reactions are momentary: history and late arrivals are never shown. */
      if (toStartOfTimeline || data?.liveEvent === false) return;
      /** The server's own measure; without it, never guess from our clock. */
      if ((event.getAge() ?? 0) > REACTION_STALE_MS) return;
      const reaction = parseCallReaction(event, membershipsRef.current);
      if (reaction && reaction.userId !== currentUserId) {
        if (reaction.mood) showMood(reaction.userId, reaction.mood);
        else showEmoji(reaction.userId, reaction.emoji);
      }
    };
    /** Our own events back from the server: a hand with its time, or a removal. */
    const onEcho = (event: MatrixEvent, room: Room) => {
      if (room.roomId !== callRoomId || event.status) return;
      if (event.getType() === EventType.RoomRedaction) {
        onRemoved(event);
        return;
      }
      const hand = parseCallRaisedHand(event, membershipsRef.current);
      if (hand) addHand(hand);
    };
    /** A sync gap: raises and lowers in it never arrive, so read again. */
    const onTimelineReset = (room: Room | undefined) => {
      if (room?.roomId !== callRoomId) return;
      readRef.current.clear();
      readAgain();
    };
    client.on(RoomEvent.Timeline, onTimeline);
    client.on(RoomEvent.LocalEchoUpdated, onEcho);
    client.on(RoomEvent.TimelineReset, onTimelineReset);
    return () => {
      client.removeListener(RoomEvent.Timeline, onTimeline);
      client.removeListener(RoomEvent.LocalEchoUpdated, onEcho);
      client.removeListener(RoomEvent.TimelineReset, onTimelineReset);
    };
  }, [
    addHand,
    callRoomId,
    client,
    currentUserId,
    removeHands,
    showEmoji,
    showMood,
  ]);

  /** Nothing carries over to another room or client. */
  useEffect(() => {
    const timers = reactionTimersRef.current;
    const tileReactions = tileReactionsRef.current;
    const read = readRef.current;
    const lowered = loweredRef.current;
    const failures = readFailuresRef.current;
    const latestRead = latestReadRef.current;
    const removed = removedRef.current;
    const retries = retryTimersRef.current;
    return () => {
      for (const timer of retries) window.clearTimeout(timer);
      retries.clear();
      failures.clear();
      latestRead.clear();
      removed.clear();
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      tileReactions.clear();
      emojiSendsRef.current = [];
      read.clear();
      lowered.clear();
      setHands(new Map());
      bumpReactions();
    };
  }, [callRoomId, client]);

  /**
   * Hands raised before we knew a membership (joining late, or a long chat
   * since) come from the server, not from the loaded timeline.
   */
  useEffect(() => {
    if (!client || !callRoomId) return;
    const current = new Set(memberships.map((m) => m.eventId));
    for (const eventId of readRef.current) {
      /** Seen again later, it is read again: live events were not matched meanwhile. */
      if (!current.has(eventId)) readRef.current.delete(eventId);
    }
    for (const { eventId } of memberships) {
      if (readRef.current.has(eventId)) continue;
      readRef.current.add(eventId);
      /** Only hands known before the read can be found lowered by it. */
      const known = [...handsRef.current.values()]
        .filter((hand) => hand.membershipEventId === eventId)
        .map((hand) => hand.eventId)
        .filter((id) => id !== PENDING_HAND_ID);
      const read = ++readCountRef.current;
      latestReadRef.current.set(eventId, read);
      const superseded = () =>
        roomKeyRef.current !== callRoomId ||
        latestReadRef.current.get(eventId) !== read;
      void client
        .relations(
          callRoomId,
          eventId,
          RelationType.Annotation,
          EventType.Reaction,
        )
        .then(({ events }) => {
          if (superseded()) return;
          readFailuresRef.current.delete(eventId);
          const found = events.flatMap(
            (event) => parseCallRaisedHand(event, membershipsRef.current) ?? [],
          );
          removeHands(
            known.filter((id) => !found.some((hand) => hand.eventId === id)),
          );
          found.forEach(addHand);
        })
        .catch((error: unknown) => {
          console.warn('[call-reactions] could not read raised hands', error);
          if (superseded()) return;
          readRef.current.delete(eventId);
          const failures = readFailuresRef.current.get(eventId) ?? 0;
          const wait = READ_RETRY_MS[failures];
          if (wait === undefined) return;
          readFailuresRef.current.set(eventId, failures + 1);
          const timer = window.setTimeout(() => {
            retryTimersRef.current.delete(timer);
            readAgain();
          }, wait);
          retryTimersRef.current.add(timer);
        });
    }
  }, [addHand, callRoomId, client, memberships, readRound, removeHands]);

  const raisedHands = orderCallRaisedHands(hands.values(), memberships);
  const localHandRaised = raisedHands.some(
    (entry) => entry.userId === currentUserId,
  );

  const sendReaction = useCallback(
    async (emoji: string) => {
      if (
        !canSendCallReactions ||
        !client ||
        !callRoomId ||
        !currentUserId ||
        !ownMembershipEventId
      ) {
        return;
      }
      /**
       * A click storm must not run into the homeserver's message rate limit. Be right back is not
       * held back by the emoji before it, only by one of itself that still shows.
       */
      const now = Date.now();
      const counted = emoji !== CALL_BE_RIGHT_BACK_EMOJI;
      if (counted) {
        const recent = emojiSendsRef.current.filter(
          (at) => now - at < CALL_EMOJI_REACTION_MS,
        );
        if (recent.length >= CALL_EMOJI_REACTION_MAX) return;
        emojiSendsRef.current = [...recent, now];
        /** The menu's emoji come back when this send leaves the window. */
        afterDelay(CALL_EMOJI_REACTION_MS, bumpReactions);
      } else if (
        tileReactionsRef.current
          .get(currentUserId)
          ?.emoji.some((entry) => entry.emoji === emoji)
      ) {
        return;
      }
      const id = showEmoji(currentUserId, emoji);
      try {
        await sendCallReaction({
          client,
          roomId: callRoomId,
          membershipEventId: ownMembershipEventId,
          emoji,
        });
      } catch (error) {
        dropReaction(currentUserId, id);
        const index = counted ? emojiSendsRef.current.indexOf(now) : -1;
        if (index >= 0) {
          emojiSendsRef.current = emojiSendsRef.current.filter(
            (_, i) => i !== index,
          );
          bumpReactions();
        }
        console.warn('[call-reactions] reaction failed', error);
      }
    },
    [
      afterDelay,
      callRoomId,
      canSendCallReactions,
      client,
      currentUserId,
      dropReaction,
      ownMembershipEventId,
      showEmoji,
    ],
  );

  const sendMood = useCallback(
    async (mood: CallMood) => {
      if (
        !canSendCallReactions ||
        !client ||
        !callRoomId ||
        !currentUserId ||
        !ownMembershipEventId ||
        tileReactionsRef.current.get(currentUserId)?.mood
      ) {
        return;
      }
      const id = showMood(currentUserId, mood);
      try {
        await sendCallReaction({
          client,
          roomId: callRoomId,
          membershipEventId: ownMembershipEventId,
          mood,
        });
      } catch (error) {
        dropReaction(currentUserId, id);
        console.warn('[call-reactions] mood failed', error);
      }
    },
    [
      callRoomId,
      canSendCallReactions,
      client,
      currentUserId,
      dropReaction,
      ownMembershipEventId,
      showMood,
    ],
  );

  const toggleRaiseHand = useCallback(async () => {
    if (
      !canSendCallReactions ||
      !client ||
      !callRoomId ||
      !currentUserId ||
      !ownMembershipEventId ||
      togglingRef.current
    ) {
      return;
    }
    togglingRef.current = true;
    const mine = [...hands.values()].filter(
      (hand) =>
        hand.userId === currentUserId &&
        memberships.some((m) => m.eventId === hand.membershipEventId),
    );
    try {
      if (mine.length === 0) {
        const pending = {
          eventId: PENDING_HAND_ID,
          membershipEventId: ownMembershipEventId,
          userId: currentUserId,
          raisedAt: Date.now(),
        };
        addHand(pending);
        try {
          const eventId = await raiseCallHand({
            client,
            roomId: callRoomId,
            membershipEventId: ownMembershipEventId,
          });
          if (roomKeyRef.current === callRoomId) {
            /** The echo may be here first, with the server's time. */
            setHands((prev) =>
              prev.has(eventId) || loweredRef.current.has(eventId)
                ? prev
                : new Map(prev).set(eventId, { ...pending, eventId }),
            );
          }
        } finally {
          removeHands([PENDING_HAND_ID]);
        }
        return;
      }
      for (const hand of mine) loweredRef.current.add(hand.eventId);
      removeHands(mine.map((hand) => hand.eventId));
      await Promise.all(
        mine.map((hand) =>
          lowerCallHand({
            client,
            roomId: callRoomId,
            eventId: hand.eventId,
          }).catch((error: unknown) => {
            /** A request can fail after the server has removed the hand. */
            if (!removedRef.current.has(hand.eventId)) {
              loweredRef.current.delete(hand.eventId);
              addHand(hand);
            }
            throw error;
          }),
        ),
      );
    } catch (error) {
      console.warn('[call-reactions] raise hand failed', error);
    } finally {
      togglingRef.current = false;
    }
  }, [
    addHand,
    callRoomId,
    canSendCallReactions,
    client,
    currentUserId,
    hands,
    memberships,
    ownMembershipEventId,
    removeHands,
  ]);

  const getTileReactions = useCallback(
    (userId: string | null | undefined): CallTileReactions => {
      const kept =
        (userId ? tileReactionsRef.current.get(userId) : undefined) ??
        NO_CALL_TILE_REACTIONS;
      return kept.emoji.length > CALL_EMOJI_REACTION_MAX
        ? { ...kept, emoji: kept.emoji.slice(-CALL_EMOJI_REACTION_MAX) }
        : kept;
    },
    [reactionsVersion],
  );
  const localMood = getTileReactions(currentUserId).mood?.kind ?? null;
  const localEmojiCapped =
    emojiSendsRef.current.filter(
      (at) => Date.now() - at < CALL_EMOJI_REACTION_MS,
    ).length >= CALL_EMOJI_REACTION_MAX;

  const isHandRaised = (userId: string | null | undefined) =>
    Boolean(userId) && raisedHands.some((entry) => entry.userId === userId);

  const getRaiseHandOrder = (userId: string | null | undefined) => {
    const index = raisedHands.findIndex((entry) => entry.userId === userId);
    return index >= 0 ? index + 1 : null;
  };

  return {
    canSendCallReactions,
    raisedHands,
    localHandRaised,
    localMood,
    localEmojiCapped,
    sendReaction,
    sendMood,
    toggleRaiseHand,
    getTileReactions,
    isHandRaised,
    getRaiseHandOrder,
    reactionsVersion,
  };
}
