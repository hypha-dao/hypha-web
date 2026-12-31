'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClientEvent, SyncState, type MatrixClient } from 'matrix-js-sdk';
import useSWR from 'swr';
import {
  isSpaceContextSectionKey,
  matrixMemberDisplayLabelFromRoom,
  matrixUserIdToCanonicalPrivySub,
  pickUserVisibleMemberLabel,
  uniqueCanonicalPrivySubsFromMxids,
  usePeopleBySubs,
} from '@hypha-platform/core/client';
import { useMatrix } from '@hypha-platform/core/matrix-context';
import type { MemberHomeMention } from '@hypha-platform/core/member-home-feed';
import { useJwt } from '@hypha-platform/core/use-jwt';

import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import {
  collectHomeMentions,
  homeMentionText,
  homeMentionUserIds,
  type HomeMentionEvent,
} from './home-mentions-scan';
import {
  channelDisplayName,
  inboxCoherenceSlug,
  inboxContextHref,
  inboxRoomSpace,
  resolveInboxPlace,
  type InboxContext,
  type InboxPlace,
} from './messages-inbox';

/**
 * `loading` until the Matrix session is there, `ready` once it was read, and
 * `unavailable` when chat is off, the session never came up, or the read
 * failed. Home lists proposals either way.
 */
export type HomeMentionsStatus = 'loading' | 'ready' | 'unavailable';

export type HomeMentionsState = {
  status: HomeMentionsStatus;
  mentions: MemberHomeMention[];
  /**
   * Opens the mention in the chat drawer, scrolled to the message. False when
   * it is no longer in the list.
   */
  open: (mentionId: string) => boolean;
};

/** Channels that belong to one item; their thread links back to it. */
const ITEM_THREAD_KINDS: ReadonlySet<string> = new Set([
  'signal',
  'quest',
  'proposal',
  'pipeline',
  'context',
]);

/**
 * How long Home waits for the Matrix session, and then for its first sync,
 * before it says mentions are unavailable.
 */
const SESSION_WAIT_MS = 15_000;
const RESCAN_DEBOUNCE_MS = 500;

type MentionRow = {
  event: HomeMentionEvent;
  place: InboxPlace | null;
  roomName: string;
  mention: MemberHomeMention;
};

function sameEvents(left: HomeMentionEvent[], right: HomeMentionEvent[]) {
  return (
    left.length === right.length &&
    left.every((event, index) => {
      const other = right[index];
      return (
        other != null &&
        other.eventId === event.eventId &&
        other.body === event.body &&
        other.unread === event.unread
      );
    })
  );
}

/** True once the session has its rooms: before the first sync it knows none. */
function firstSyncDone(client: MatrixClient): boolean {
  try {
    return (
      client.getSyncState() === SyncState.Prepared ||
      (typeof client.isInitialSyncComplete === 'function' &&
        client.isInitialSyncComplete())
    );
  } catch {
    return false;
  }
}

function sameMentions(left: MemberHomeMention[], right: MemberHomeMention[]) {
  return (
    left.length === right.length &&
    left.every((mention, index) => {
      const other = right[index];
      return (
        other != null &&
        other.id === mention.id &&
        other.roomId === mention.roomId &&
        other.senderName === mention.senderName &&
        other.text === mention.text &&
        other.timestamp === mention.timestamp &&
        other.spaceSlug === mention.spaceSlug &&
        other.spaceTitle === mention.spaceTitle &&
        other.spaceLogo?.logoUrl === mention.spaceLogo?.logoUrl &&
        other.roomTitle === mention.roomTitle
      );
    })
  );
}

function personName(
  person:
    | {
        name?: string | null;
        surname?: string | null;
        nickname?: string | null;
      }
    | undefined,
): string {
  if (!person) return '';
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname?.trim() || '';
}

/**
 * Reads the viewer's unread, unanswered @mentions from the Matrix session
 * already running in the browser, and reports them to Home. It renders
 * nothing. It never asks the server to read Matrix for it: the only request
 * is the Messages inbox lookup that names the space of each room, and without
 * that answer the rows still show with the room's own name.
 */
export function HomeMentionsBridge({
  lang,
  directMessageLabel,
  unknownMemberLabel,
  onChange,
}: {
  lang: string;
  /** Room title of a direct chat, where the sender is the whole context. */
  directMessageLabel: string;
  /** Stands in a message for a mentioned member nobody can name. */
  unknownMemberLabel: string;
  /** Called when the status or the list changes, not on every render. */
  onChange: (state: HomeMentionsState) => void;
}) {
  const { client } = useMatrix();
  const { jwt } = useJwt();
  const { openCoherenceChat } = useHumanChatPanel();
  const [events, setEvents] = useState<HomeMentionEvent[]>([]);
  const [status, setStatus] = useState<HomeMentionsStatus>('loading');
  // Mentions opened from Home stay listed until answered: opening the room
  // marks them read, and they must not vanish while the reply is being written.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const keptRef = useRef(kept);
  keptRef.current = kept;

  useEffect(() => {
    if (client) return;
    setStatus((current) => (current === 'ready' ? 'unavailable' : current));
    const timer = window.setTimeout(
      () => setStatus('unavailable'),
      SESSION_WAIT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [client]);

  useEffect(() => {
    if (!client) return;
    let timer: number | null = null;
    const scan = () => {
      timer = null;
      try {
        const viewerId = client.getUserId();
        if (!viewerId) return;
        const next = collectHomeMentions(client, viewerId, {
          now: Date.now(),
          keep: keptRef.current,
        });
        setEvents((current) => (sameEvents(current, next) ? current : next));
        // Before the first sync an empty list only means "not read yet".
        if (next.length > 0 || firstSyncDone(client)) {
          if (waiting != null) window.clearTimeout(waiting);
          waiting = null;
          setStatus('ready');
        }
      } catch (error) {
        console.warn('[home-mentions] could not read mentions', error);
        setEvents([]);
        setStatus('unavailable');
      }
    };
    const schedule = () => {
      if (timer != null) return;
      timer = window.setTimeout(scan, RESCAN_DEBOUNCE_MS);
    };
    // A first sync that never comes must not leave Home saying "checking".
    let waiting: number | null = firstSyncDone(client)
      ? null
      : window.setTimeout(() => {
          waiting = null;
          setStatus((current) =>
            current === 'loading' ? 'unavailable' : current,
          );
        }, SESSION_WAIT_MS);
    scan();
    client.on(ClientEvent.Sync, schedule);
    return () => {
      if (timer != null) window.clearTimeout(timer);
      if (waiting != null) window.clearTimeout(waiting);
      client.removeListener(ClientEvent.Sync, schedule);
    };
  }, [client, kept]);

  const roomKey = useMemo(
    () => [...new Set(events.map((event) => event.roomId))].sort().join(','),
    [events],
  );
  const { data: inboxContext } = useSWR<InboxContext>(
    jwt && roomKey
      ? ['/api/v1/people/me/message-inbox-context', jwt, roomKey]
      : null,
    async ([url, token, rooms]: readonly [string, string, string]) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        // The space that owns each room, which the server only gives for a
        // room it can prove this member may know the space of.
        body: JSON.stringify({ rooms: rooms.split(','), roomSpaces: true }),
      });
      if (!response.ok) {
        throw new Error(`message-inbox-context ${response.status}`);
      }
      return (await response.json()) as InboxContext;
    },
    { keepPreviousData: true, revalidateOnFocus: false },
  );

  // Everyone a row names: the sender, and each member the message mentions.
  const subs = useMemo(
    () =>
      uniqueCanonicalPrivySubsFromMxids(
        events.flatMap((event) => [
          event.senderId,
          ...homeMentionUserIds(event.body),
        ]),
      ).sort(),
    [events],
  );
  const { peopleBySub } = usePeopleBySubs({ subs });
  // The hook answers with a new Map on every render. Only the names in it may
  // rebuild the rows: a list that is new on every render would be reported to
  // Home on every render, which renders this again, without end.
  const namesKey = subs
    .map((sub) => `${sub}\u0000${personName(peopleBySub.get(sub))}`)
    .join('\u0001');
  const nameBySub = useMemo(
    () =>
      new Map(
        namesKey
          ? namesKey
              .split('\u0001')
              .map((entry) => entry.split('\u0000') as [string, string])
          : [],
      ),
    [namesKey],
  );

  const rows = useMemo<MentionRow[]>(() => {
    if (!client) return [];
    const labelIn = (roomId: string, matrixUserId: string) => {
      const sub = matrixUserIdToCanonicalPrivySub(matrixUserId);
      const known = sub ? nameBySub.get(sub) ?? '' : '';
      return (
        pickUserVisibleMemberLabel(
          matrixUserId,
          known,
          matrixMemberDisplayLabelFromRoom(client, roomId, matrixUserId),
        ) ?? ''
      );
    };
    return events.map((event) => {
      const room = client.getRoom(event.roomId);
      const aliases = room
        ? [room.getCanonicalAlias(), ...(room.getAltAliases() ?? [])].filter(
            (alias): alias is string => typeof alias === 'string',
          )
        : [];
      const roomName =
        pickUserVisibleMemberLabel(event.roomId, room?.name) ?? '';
      let place: InboxPlace | null = null;
      try {
        place = resolveInboxPlace(
          {
            roomId: event.roomId,
            roomType: room?.getType()?.trim() || '',
            aliases,
          },
          inboxContext,
        );
      } catch {
        place = null;
      }
      // A room no channel label covers still has an owner in the database
      // (an archived signal, a room in a space the membership lookup missed).
      // Only for a room that is a channel: a direct chat belongs to no space.
      const owner =
        place &&
        place.kind !== 'dm' &&
        place.kind !== 'group' &&
        place.kind !== 'network' &&
        !place.spaceTitle?.trim()
          ? inboxRoomSpace(inboxContext, event.roomId)
          : null;
      const spaceTitle = place?.spaceTitle?.trim() || owner?.title || null;
      const spaceLogoUrl = place?.logoUrl?.trim() || owner?.logoUrl || null;
      const channel = place
        ? channelDisplayName({ name: roomName }, place, roomName)
        : roomName || directMessageLabel;
      return {
        event,
        place,
        roomName,
        mention: {
          id: event.eventId,
          roomId: event.roomId,
          senderName: labelIn(event.roomId, event.senderId),
          text: homeMentionText(
            event.body,
            (id) => labelIn(event.roomId, id),
            unknownMemberLabel,
          ),
          timestamp: event.timestamp,
          spaceSlug: place?.spaceSlug?.trim() || owner?.slug || null,
          spaceTitle,
          spaceLogo: spaceLogoUrl
            ? {
                logoUrl: spaceLogoUrl,
                ecosystemLogoUrlLight: null,
                ecosystemLogoUrlDark: null,
              }
            : null,
          roomTitle: channel && channel !== spaceTitle ? channel : '',
        },
      };
    });
  }, [
    client,
    directMessageLabel,
    events,
    inboxContext,
    nameBySub,
    unknownMemberLabel,
  ]);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // Through a ref, so `open` keeps its identity while the drawer's state
  // changes: Home gets a new report only for a new status or list.
  const openChatRef = useRef(openCoherenceChat);
  openChatRef.current = openCoherenceChat;
  const open = useCallback(
    (mentionId: string) => {
      const row = rowsRef.current.find(
        (candidate) => candidate.event.eventId === mentionId,
      );
      if (!row) return false;
      setKept((current) =>
        current.has(mentionId) ? current : new Set([...current, mentionId]),
      );
      const { event, place, mention } = row;
      const title =
        mention.roomTitle ||
        mention.spaceTitle ||
        mention.senderName ||
        row.roomName ||
        directMessageLabel;
      if (place && place.kind !== 'dm' && place.kind !== 'group') {
        openChatRef.current(
          event.roomId,
          title,
          inboxCoherenceSlug(place),
          null,
          // The panel names the space in its header and reads its members
          // from this slug, so the room's owner counts when no label has it.
          place.kind === 'network'
            ? null
            : place.spaceSlug || mention.spaceSlug || place.ecosystemSlug,
          {
            public: place.kind === 'space-public',
            channel: place.kind,
            itemHref: ITEM_THREAD_KINDS.has(place.kind)
              ? inboxContextHref(lang, place)
              : null,
            contextSectionKey:
              place.kind === 'context' &&
              place.contextSectionKey &&
              isSpaceContextSectionKey(place.contextSectionKey)
                ? place.contextSectionKey
                : null,
            scrollToEventId: event.eventId,
          },
        );
        return true;
      }
      // A direct or group chat, or a room nothing names: opened by room id.
      openChatRef.current(event.roomId, title, '', null, null, {
        scrollToEventId: event.eventId,
      });
      return true;
    },
    [directMessageLabel, lang],
  );

  // A kept mention that was answered leaves the list, so it is forgotten.
  useEffect(() => {
    setKept((current) => {
      if (current.size === 0) return current;
      const listed = new Set(events.map((event) => event.eventId));
      const next = [...current].filter((id) => listed.has(id));
      return next.length === current.size ? current : new Set(next);
    });
  }, [events]);

  const mentions = useMemo(() => rows.map((row) => row.mention), [rows]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Home keeps what is reported in state and renders again, so a report that
  // says nothing new must not be sent.
  const reported = useRef<HomeMentionsState | null>(null);
  useEffect(() => {
    const last = reported.current;
    if (
      last &&
      last.status === status &&
      last.open === open &&
      sameMentions(last.mentions, mentions)
    ) {
      return;
    }
    const next = { status, mentions, open };
    reported.current = next;
    onChangeRef.current(next);
  }, [mentions, open, status]);

  return null;
}

export default HomeMentionsBridge;
