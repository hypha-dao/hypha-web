'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Direction, EventType, RelationType, RoomEvent } from 'matrix-js-sdk';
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
  parseCallAway,
  parseCallRaisedHand,
  parseCallReaction,
  raiseCallHand,
  redactCallStatus,
  sendCallAway,
  sendCallReaction,
  type CallMembershipRef,
  type CallStatusAnnotation,
  type CallMood,
  type SpaceGroupCallState,
} from '@hypha-platform/core/client';
import { useCallAutoLower } from './call-auto-lower';
import {
  hasDepartedHands,
  NO_DEPARTED_HANDS,
  nextDepartedHands,
  type CallDepartedHands,
} from './call-departed-hands';
import {
  addCallEnergy,
  CALM_CALL_ENERGY,
  readCallEnergy,
} from './call-mycelium-state-effects';
import {
  countedCallStatus,
  deviceKey,
  nextCallStatusHolds,
  type CallStatusHolds,
} from './call-status-hold';
import {
  createCallStatusReconciler,
  readCallStatus,
  saveCallStatus,
  type CallStatusKind,
  type CallStatusReconciler,
  type CallStatusReconcilerDeps,
} from './call-status-reconciler';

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

/** Someone who holds a place in line. */
export type CallLineEntry = {
  userId: string;
  raisedAt: number;
  away: boolean;
  /** Our own hand, before the server has said when it was raised. */
  pending: boolean;
};

/** A hand or Away, as this client knows it. `raisedAt` is 0 for Away. */
type StatusEntry = CallStatusAnnotation & {
  kind: CallStatusKind;
  raisedAt: number;
};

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
  /** The call's main speaker, for a hand that lowers itself. */
  activeSpeakerKey?: string | null;
  /** Whether a person is heard right now. */
  isSpeakingNow?: (userId: string) => boolean;
};

const ALWAYS_SPEAKING = () => true;

/** How often the saved status says it is still in the call. */
const STATUS_HEARTBEAT_MS = 20_000;
/** Older than this on arrival (a catch-up after a sync gap), a reaction is past. */
const REACTION_STALE_MS = 10_000;
/** Waits before reading hands again after a failed read. */
const READ_RETRY_MS = [2_000, 10_000, 30_000];
/** Emoji annotate the membership too, so a hand can be pages back. */
const READ_PAGE_SIZE = 50;
const READ_MAX_PAGES = 20;

export function useCallReactions({
  client,
  roomId,
  memberships,
  callState,
  currentUserId,
  activeSpeakerKey = null,
  isSpeakingNow = ALWAYS_SPEAKING,
}: UseCallReactionsOptions) {
  const callRoomId = roomId?.trim() || null;
  /** Hands and Aways, by annotation event id. */
  const [statuses, setStatuses] = useState<ReadonlyMap<string, StatusEntry>>(
    () => new Map(),
  );
  const membershipsRef = useRef(memberships);
  membershipsRef.current = memberships;
  /** Redacted annotations: a relations read may still return one. */
  const loweredRef = useRef(new Set<string>());
  /** `kind|membership id` that ever had an annotation, taken back or not. */
  const arrivedRef = useRef(new Set<string>());
  /** Membership ids whose hands were already read from the server. */
  const readRef = useRef(new Set<string>());
  /** Membership ids whose read came back: what hands are on them is known. */
  const [settledReads, setSettledReads] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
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
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;
  const roomKeyRef = useRef(callRoomId);
  roomKeyRef.current = callRoomId;
  const tileReactionsRef = useRef(new Map<string, CallTileReactions>());
  const reactionTimersRef = useRef(new Set<number>());
  const reactionIdRef = useRef(0);
  /** How lively the call has been here: fed by the moods shown, fading on its own. */
  const energyRef = useRef(CALM_CALL_ENERGY);
  /** When we sent each of our recent emoji. */
  const emojiSendsRef = useRef<number[]>([]);
  const [reactionsVersion, bumpReactions] = useReducer(
    (value: number) => value + 1,
    0,
  );

  const ownDeviceId = client?.getDeviceId?.() ?? null;
  const ownMembershipEventId =
    memberships.find(
      (m) => m.userId === currentUserId && m.deviceId === ownDeviceId,
    )?.eventId ?? null;
  const inCall =
    callState !== 'idle' &&
    callState !== 'error' &&
    callState !== 'disconnecting';
  const canSendCallReactions =
    callState === 'connected' &&
    Boolean(client && callRoomId && ownMembershipEventId);

  /** Bumped when what this device wants, or takes back, changes. */
  const [statusVersion, bumpStatus] = useReducer(
    (value: number) => value + 1,
    0,
  );

  const addStatus = useCallback((entry: StatusEntry) => {
    const arrival = `${entry.kind}|${entry.membershipEventId}`;
    const first = !arrivedRef.current.has(arrival);
    arrivedRef.current.add(arrival);
    if (loweredRef.current.has(entry.eventId)) {
      /** Not shown, but it ends the hold of an older copy, which may be on screen. */
      if (first) bumpStatus();
      return;
    }
    setStatuses((prev) => new Map(prev).set(entry.eventId, entry));
  }, []);

  const removeStatuses = useCallback((eventIds: readonly string[]) => {
    setStatuses((prev) => {
      if (!eventIds.some((id) => prev.has(id))) return prev;
      const next = new Map(prev);
      for (const id of eventIds) next.delete(id);
      return next;
    });
  }, []);

  /** Read by the reconciler at each of its steps, so never from a stale render. */
  const reconcilerDepsRef = useRef<CallStatusReconcilerDeps | null>(null);
  reconcilerDepsRef.current = {
    getMembershipEventId: () =>
      canSendCallReactions ? ownMembershipEventId : null,
    getKnown: () =>
      [...statusesRef.current.values()].filter(
        (entry) =>
          entry.userId === currentUserId && entry.deviceId === ownDeviceId,
      ),
    send: (kind, membershipEventId, raisedAt) => {
      if (!client || !callRoomId) {
        return Promise.reject(new Error('Not in a call'));
      }
      const target = { client, roomId: callRoomId, membershipEventId };
      return kind === 'away'
        ? sendCallAway(target)
        : raiseCallHand({ ...target, raisedAt });
    },
    redact: (eventId) =>
      client && callRoomId
        ? redactCallStatus({ client, roomId: callRoomId, eventId }).catch(
            (error: unknown) => {
              /** A request can fail after the server has removed it. */
              if (!removedRef.current.has(eventId)) throw error;
            },
          )
        : Promise.reject(new Error('Not in a call')),
    onSent: (sent) => {
      if (!currentUserId || !ownDeviceId) return;
      arrivedRef.current.add(`${sent.kind}|${sent.membershipEventId}`);
      /** The echo may be here first, with the server's time. */
      setStatuses((prev) =>
        prev.has(sent.eventId) || loweredRef.current.has(sent.eventId)
          ? prev
          : new Map(prev).set(sent.eventId, {
              ...sent,
              userId: currentUserId,
              deviceId: ownDeviceId,
              raisedAt:
                sent.kind === 'hand'
                  ? reconcilerRef.current?.getDesired().raisedAt ?? Date.now()
                  : 0,
            }),
      );
    },
    onRedacting: (eventId) => {
      loweredRef.current.add(eventId);
      removeStatuses([eventId]);
      bumpStatus();
    },
    onDesiredChanged: bumpStatus,
  };
  const reconcilerRef = useRef<CallStatusReconciler | null>(null);
  if (!reconcilerRef.current) {
    reconcilerRef.current = createCallStatusReconciler({
      getMembershipEventId: () =>
        reconcilerDepsRef.current!.getMembershipEventId(),
      getKnown: () => reconcilerDepsRef.current!.getKnown(),
      send: (...args) => reconcilerDepsRef.current!.send(...args),
      redact: (eventId) => reconcilerDepsRef.current!.redact(eventId),
      onSent: (sent) => reconcilerDepsRef.current!.onSent(sent),
      onRedacting: (eventId) => reconcilerDepsRef.current!.onRedacting(eventId),
      onDesiredChanged: () => reconcilerDepsRef.current!.onDesiredChanged(),
    });
  }
  const reconciler = reconcilerRef.current;

  /** A hand or Away from the server: shown, and our own hand takes the server's time. */
  const receiveStatus = useCallback(
    (event: MatrixEvent): StatusEntry | null => {
      const hand = parseCallRaisedHand(event, membershipsRef.current);
      const away = hand ? null : parseCallAway(event, membershipsRef.current);
      const entry: StatusEntry | null = hand
        ? { ...hand, kind: 'hand' }
        : away
        ? { ...away, kind: 'away', raisedAt: 0 }
        : null;
      if (!entry) return null;
      if (
        entry.kind === 'hand' &&
        entry.userId === currentUserId &&
        entry.deviceId === client?.getDeviceId?.() &&
        !loweredRef.current.has(entry.eventId)
      ) {
        reconciler.confirmRaisedAt(entry.raisedAt);
      }
      addStatus(entry);
      return entry;
    },
    [addStatus, client, currentUserId, reconciler],
  );

  /** Gone from the room, however we learned it. */
  const dropStatus = useCallback(
    (eventId: string) => {
      if (reconciler.removedElsewhere(eventId)) bumpStatus();
      loweredRef.current.add(eventId);
      removeStatuses([eventId]);
    },
    [reconciler, removeStatuses],
  );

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

  const feedEnergy = useCallback((kind: CallMood) => {
    energyRef.current = addCallEnergy(energyRef.current, kind, Date.now());
  }, []);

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
          -CALL_EMOJI_REACTION_MAX,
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
      dropStatus(target);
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
      if (receiveStatus(event)) return;
      /** Reactions are momentary: history and late arrivals are never shown. */
      if (toStartOfTimeline || data?.liveEvent === false) return;
      /** The server's own measure; without it, never guess from our clock. */
      if ((event.getAge() ?? 0) > REACTION_STALE_MS) return;
      const reaction = parseCallReaction(event, membershipsRef.current);
      if (reaction && reaction.userId !== currentUserId) {
        if (reaction.mood) {
          showMood(reaction.userId, reaction.mood);
          feedEnergy(reaction.mood);
        } else showEmoji(reaction.userId, reaction.emoji);
      }
    };
    /** Our own events back from the server: a status with its time, or a removal. */
    const onEcho = (event: MatrixEvent, room: Room) => {
      if (room.roomId !== callRoomId || event.status) return;
      if (event.getType() === EventType.RoomRedaction) {
        onRemoved(event);
        return;
      }
      receiveStatus(event);
    };
    /** A sync gap: raises and lowers in it never arrive, so read again. */
    const onTimelineReset = (room: Room | undefined) => {
      if (room?.roomId !== callRoomId) return;
      readRef.current.clear();
      setSettledReads(new Set());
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
    callRoomId,
    client,
    currentUserId,
    dropStatus,
    feedEnergy,
    receiveStatus,
    showEmoji,
    showMood,
  ]);

  /** The saved status was looked at for this call. */
  const restoredRef = useRef(false);
  const holdsRef = useRef<CallStatusHolds>(new Map());
  const departedHandsRef = useRef<CallDepartedHands>(NO_DEPARTED_HANDS);

  /** Nothing carries over to another room or client. */
  useEffect(() => {
    const timers = reactionTimersRef.current;
    const tileReactions = tileReactionsRef.current;
    const read = readRef.current;
    const lowered = loweredRef.current;
    const arrived = arrivedRef.current;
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
      energyRef.current = CALM_CALL_ENERGY;
      emojiSendsRef.current = [];
      read.clear();
      lowered.clear();
      arrived.clear();
      reconciler.reset();
      restoredRef.current = false;
      holdsRef.current = new Map();
      departedHandsRef.current = NO_DEPARTED_HANDS;
      setStatuses(new Map());
      setSettledReads(new Set());
      bumpReactions();
    };
  }, [callRoomId, client, reconciler]);

  /**
   * Hands raised before we knew a membership (joining late, or a long chat
   * since) come from the server, not from the loaded timeline.
   */
  useEffect(() => {
    if (!client || !callRoomId) return;
    const current = new Set(memberships.map((m) => m.eventId));
    for (const eventId of readRef.current) {
      /** Seen again later, it is read again: live events were not matched meanwhile. */
      if (current.has(eventId)) continue;
      readRef.current.delete(eventId);
      /** A read still under way found nobody there: it must not settle the membership. */
      latestReadRef.current.delete(eventId);
    }
    setSettledReads((prev) => {
      const kept = [...prev].filter((eventId) => current.has(eventId));
      return kept.length === prev.size ? prev : new Set(kept);
    });
    for (const { eventId } of memberships) {
      if (readRef.current.has(eventId)) continue;
      readRef.current.add(eventId);
      /** Only hands known before the read can be found lowered by it. */
      const known = [...statusesRef.current.values()]
        .filter((entry) => entry.membershipEventId === eventId)
        .map((entry) => entry.eventId);
      const read = ++readCountRef.current;
      latestReadRef.current.set(eventId, read);
      const superseded = () =>
        roomKeyRef.current !== callRoomId ||
        latestReadRef.current.get(eventId) !== read;
      const readAll = async () => {
        const events: MatrixEvent[] = [];
        let from: string | undefined;
        for (let page = 0; page < READ_MAX_PAGES; page += 1) {
          const result = await client.relations(
            callRoomId,
            eventId,
            RelationType.Annotation,
            EventType.Reaction,
            { dir: Direction.Backward, limit: READ_PAGE_SIZE, from },
          );
          events.push(...result.events);
          const next = result.nextBatch ?? undefined;
          if (!next) return { events, complete: true };
          if (next === from || superseded()) break;
          from = next;
        }
        return { events, complete: false };
      };
      void readAll()
        .then(async ({ events, complete }) => {
          if (superseded()) return;
          const found = new Set(
            events.map((event) => receiveStatus(event)?.eventId),
          );
          /**
           * Missing from a read is not removed: the server may not have indexed a just-sent one
           * yet. Only the event itself, redacted, says it is gone.
           */
          const checks = await Promise.allSettled(
            known
              .filter((id) => !found.has(id) && !loweredRef.current.has(id))
              .map(async (id) => {
                const raw = await client.fetchRoomEvent(callRoomId, id);
                if (roomKeyRef.current !== callRoomId) return;
                const content = raw.content as
                  | Record<string, unknown>
                  | undefined;
                if (
                  raw.unsigned?.redacted_because ||
                  !content?.['m.relates_to']
                ) {
                  removedRef.current.add(id);
                  dropStatus(id);
                }
              }),
          );
          if (superseded()) return;
          /** Unknown: kept for now, and the retry below reads and checks again. */
          const failed = checks.find((check) => check.status === 'rejected');
          if (failed) throw failed.reason;
          readFailuresRef.current.delete(eventId);
          /** Cut short, a hand may be missing: nobody's is lowered for them on that. */
          if (complete) setSettledReads((prev) => new Set(prev).add(eventId));
          else console.warn('[call-reactions] read only part of the hands');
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
  }, [callRoomId, client, dropStatus, memberships, readRound, receiveStatus]);

  /** Idempotent for the same memberships, so it can be worked out while rendering. */
  const holds = useMemo(() => {
    holdsRef.current = nextCallStatusHolds(
      holdsRef.current,
      memberships,
      Date.now(),
    );
    return holdsRef.current;
  }, [memberships]);
  const [holdTick, endHold] = useReducer((value: number) => value + 1, 0);
  /** The time holds are counted at below: one ending before the effect still needs its render. */
  const now = Date.now();
  const countedAtRef = useRef(now);
  countedAtRef.current = now;
  useEffect(() => {
    const ends = [...holds.values()]
      .flatMap((hold) => hold.previous.map(({ until }) => until))
      .filter((until) => until > countedAtRef.current);
    if (ends.length === 0) return;
    const timer = window.setTimeout(
      endHold,
      Math.max(0, Math.min(...ends) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [holds, holdTick]);

  /** Restore what a reload or "Refresh call" interrupted, once per call. */
  useEffect(() => {
    if (
      restoredRef.current ||
      !inCall ||
      !callRoomId ||
      !currentUserId ||
      !ownMembershipEventId
    ) {
      return;
    }
    restoredRef.current = true;
    const desired = reconciler.getDesired();
    if (desired.raisedAt !== null || desired.away) return;
    const saved = readCallStatus(callRoomId, currentUserId);
    if (!saved) return;
    reconciler.restore(saved);
    bumpStatus();
  }, [callRoomId, currentUserId, inCall, ownMembershipEventId, reconciler]);

  useEffect(() => {
    void reconciler.run();
  }, [canSendCallReactions, ownMembershipEventId, reconciler]);

  const persistStatus = useCallback(() => {
    if (!restoredRef.current || !callRoomId || !currentUserId) return;
    saveCallStatus(callRoomId, currentUserId, reconciler.getDesired());
  }, [callRoomId, currentUserId, reconciler]);

  useEffect(persistStatus, [persistStatus, statusVersion, statuses]);

  useEffect(() => {
    if (!inCall) return;
    const timer = window.setInterval(persistStatus, STATUS_HEARTBEAT_MS);
    window.addEventListener('pagehide', persistStatus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', persistStatus);
    };
  }, [inCall, persistStatus]);

  /** Leaving: nothing is brought back into the next call. */
  const clearCallStatus = useCallback(() => {
    reconciler.reset();
    restoredRef.current = false;
    energyRef.current = CALM_CALL_ENERGY;
    /** This device's of the call just left: their removal must not touch the next call's. */
    setStatuses((prev) => {
      const kept = [...prev].filter(
        ([, entry]) =>
          entry.userId !== currentUserId || entry.deviceId !== ownDeviceId,
      );
      return kept.length === prev.size ? prev : new Map(kept);
    });
    if (callRoomId && currentUserId) {
      saveCallStatus(callRoomId, currentUserId, reconciler.getDesired());
    }
    bumpStatus();
  }, [callRoomId, currentUserId, ownDeviceId, reconciler]);

  const wasInCallRef = useRef(false);
  useEffect(() => {
    if (inCall) {
      wasInCallRef.current = true;
    } else if (callState === 'idle' && wasInCallRef.current) {
      wasInCallRef.current = false;
      clearCallStatus();
    }
  }, [callState, clearCallStatus, inCall]);

  /** Who holds a place or is Away, as counted now. */
  const entries = [...statuses.values()];
  const raisedByUser = new Map<string, number>();
  const awayUsers = new Set<string>();
  const raisedDevices = new Set<string>();
  for (const membership of memberships) {
    const own = entries.filter(
      (entry) =>
        entry.userId === membership.userId &&
        !(entry.userId === currentUserId && reconciler.isGoing(entry.eventId)),
    );
    const counted = (kind: CallStatusKind) =>
      countedCallStatus(
        own.filter((entry) => entry.kind === kind),
        membership,
        holds,
        now,
        (eventId) => arrivedRef.current.has(`${kind}|${eventId}`),
      );
    for (const { userId, raisedAt } of counted('hand')) {
      raisedDevices.add(deviceKey(membership));
      const earlier = raisedByUser.get(userId);
      if (earlier === undefined || raisedAt < earlier) {
        raisedByUser.set(userId, raisedAt);
      }
    }
    if (counted('away').length > 0) awayUsers.add(membership.userId);
  }
  const others = memberships.filter(({ userId }) => userId !== currentUserId);
  const awayOthers = others.filter(({ userId }) => awayUsers.has(userId));
  const awayDevices = new Set(awayOthers.map(deviceKey));
  /** Out of the call ourselves (left, or refreshing it), the list empties: nobody dropped out. */
  departedHandsRef.current =
    inCall && memberships.length > 0
      ? nextDepartedHands(departedHandsRef.current, {
          waiting: new Set(
            others
              .map(deviceKey)
              .filter((key) => raisedDevices.has(key) && !awayDevices.has(key)),
          ),
          present: new Set(others.map(deviceKey)),
          away: awayDevices,
          now: Date.now(),
        })
      : NO_DEPARTED_HANDS;
  /** Our own shows from the click, whatever the server has so far. */
  const desired = reconciler.getDesired();
  if (inCall && currentUserId) {
    if (desired.raisedAt !== null) {
      raisedByUser.set(
        currentUserId,
        Math.min(
          desired.raisedAt,
          raisedByUser.get(currentUserId) ?? desired.raisedAt,
        ),
      );
    }
    if (desired.away) awayUsers.add(currentUserId);
  }
  const line: CallLineEntry[] = [...raisedByUser]
    .map(([userId, raisedAt]) => ({
      userId,
      raisedAt,
      away: awayUsers.has(userId),
      pending:
        userId === currentUserId &&
        desired.raisedAt !== null &&
        !desired.confirmed,
    }))
    .sort((a, b) => a.raisedAt - b.raisedAt);
  const localHandRaised = line.some((entry) => entry.userId === currentUserId);
  const localAway = Boolean(currentUserId && awayUsers.has(currentUserId));
  /** Gone Away on this device, as opposed to another one of theirs. */
  const deviceAway = inCall && desired.away;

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
      /** A click storm must not run into the homeserver's message rate limit. */
      const now = Date.now();
      const recent = emojiSendsRef.current.filter(
        (at) => now - at < CALL_EMOJI_REACTION_MS,
      );
      if (recent.length >= CALL_EMOJI_REACTION_MAX) return;
      emojiSendsRef.current = [...recent, now];
      /** The menu's emoji come back when this send leaves the window. */
      afterDelay(CALL_EMOJI_REACTION_MS, bumpReactions);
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
        const index = emojiSendsRef.current.indexOf(now);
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
        /** Our own counts once it is out: a failed send must not move the call. */
        if (roomKeyRef.current === callRoomId) feedEnergy(mood);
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
      feedEnergy,
      ownMembershipEventId,
      showMood,
    ],
  );

  /** Our hands and Aways on any device, which an explicit take-back covers. */
  const ownStatusIds = useCallback(
    (kind: CallStatusKind) =>
      [...statusesRef.current.values()]
        .filter(
          (entry) => entry.kind === kind && entry.userId === currentUserId,
        )
        .map((entry) => entry.eventId),
    [currentUserId],
  );

  const lowerHand = useCallback(() => {
    reconciler.withdraw(ownStatusIds('hand'));
    bumpStatus();
  }, [ownStatusIds, reconciler]);

  const toggleRaiseHand = useCallback(() => {
    if (!canSendCallReactions) return;
    if (
      reconciler.getDesired().raisedAt !== null ||
      /** As the button shows it: a hand of a device that left no longer counts. */
      (localHandRaised &&
        ownStatusIds('hand').some((id) => !reconciler.isGoing(id)))
    ) {
      lowerHand();
      return;
    }
    reconciler.raise(Date.now());
    bumpStatus();
  }, [
    canSendCallReactions,
    localHandRaised,
    lowerHand,
    ownStatusIds,
    reconciler,
  ]);

  /**
   * Coming back always works. Going Away needs a call: one that is reconnecting sends it once
   * connected (the mic was already muted for it).
   */
  const setAway = useCallback(
    (away: boolean) => {
      if (away && !inCall) return;
      const others = away ? [] : ownStatusIds('away');
      if (!away && !reconciler.getDesired().away && others.length === 0) return;
      reconciler.setAway(away, others);
      bumpStatus();
    },
    [inCall, ownStatusIds, reconciler],
  );

  useCallAutoLower({
    activeSpeakerKey,
    currentUserId,
    isSpeakingNow,
    lineKnown: memberships.every(
      ({ userId, eventId }) =>
        userId === currentUserId || settledReads.has(eventId),
    ),
    callState,
    handRaised: localHandRaised,
    away: localAway,
    othersPresent: line.some(
      (entry) => entry.userId !== currentUserId && !entry.away,
    ),
    someoneMayReturn: () => hasDepartedHands(departedHandsRef.current),
    lower: lowerHand,
  });

  const getTileReactions = useCallback(
    (userId: string | null | undefined): CallTileReactions => {
      const kept =
        (userId ? tileReactionsRef.current.get(userId) : undefined) ??
        NO_CALL_TILE_REACTIONS;
      return kept;
    },
    [reactionsVersion],
  );
  const localMood = getTileReactions(currentUserId).mood?.kind ?? null;
  const localEmojiCapped =
    emojiSendsRef.current.filter(
      (at) => Date.now() - at < CALL_EMOJI_REACTION_MS,
    ).length >= CALL_EMOJI_REACTION_MAX;

  const isAway = (userId: string | null | undefined) =>
    Boolean(userId) && awayUsers.has(userId!);

  /** Place in line, Away people included. */
  const getAttentionOrder = (userId: string | null | undefined) => {
    const index = line.findIndex((entry) => entry.userId === userId);
    return index >= 0 ? index + 1 : null;
  };

  /** Attention and Away never show together. */
  const isAttentionShown = (userId: string | null | undefined) =>
    getAttentionOrder(userId) !== null && !isAway(userId);

  const getCallEnergy = useCallback(
    () => readCallEnergy(energyRef.current, Date.now()),
    [],
  );

  return {
    getCallEnergy,
    canSendCallReactions,
    raisedHands: line,
    localHandRaised,
    localAway,
    deviceAway,
    localMood,
    localEmojiCapped,
    sendReaction,
    sendMood,
    toggleRaiseHand,
    setAway,
    clearCallStatus,
    getTileReactions,
    isAway,
    isAttentionShown,
    getAttentionOrder,
    reactionsVersion,
  };
}
