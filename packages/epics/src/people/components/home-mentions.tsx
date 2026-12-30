'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClientEvent } from 'matrix-js-sdk';
import useSWR from 'swr';
import {
  isSpaceContextSectionKey,
  matrixMemberDisplayLabelFromRoom,
  matrixUserIdToCanonicalPrivySub,
  pickUserVisibleMemberLabel,
  usePeopleBySubs,
} from '@hypha-platform/core/client';
import { useMatrix } from '@hypha-platform/core/matrix-context';
import type { MemberHomeMention } from '@hypha-platform/core/member-home-feed';
import { useJwt } from '@hypha-platform/core/use-jwt';

import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import {
  collectHomeMentions,
  homeMentionText,
  type HomeMentionEvent,
} from './home-mentions-scan';
import {
  channelDisplayName,
  inboxCoherenceSlug,
  inboxContextHref,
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

/** How long Home waits for the Matrix session before it shows no mentions. */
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
  onChange,
}: {
  lang: string;
  /** Room title of a direct chat, where the sender is the whole context. */
  directMessageLabel: string;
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
        setStatus('ready');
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
    scan();
    client.on(ClientEvent.Sync, schedule);
    return () => {
      if (timer != null) window.clearTimeout(timer);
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
        body: JSON.stringify({ rooms: rooms.split(',') }),
      });
      if (!response.ok) {
        throw new Error(`message-inbox-context ${response.status}`);
      }
      return (await response.json()) as InboxContext;
    },
    { keepPreviousData: true, revalidateOnFocus: false },
  );

  const senderSubs = useMemo(
    () =>
      events.flatMap((event) => {
        const sub = matrixUserIdToCanonicalPrivySub(event.senderId);
        return sub ? [sub] : [];
      }),
    [events],
  );
  const { peopleBySub } = usePeopleBySubs({ subs: senderSubs });

  const rows = useMemo<MentionRow[]>(() => {
    if (!client) return [];
    const labelIn = (roomId: string, matrixUserId: string) => {
      const sub = matrixUserIdToCanonicalPrivySub(matrixUserId);
      const known = sub ? personName(peopleBySub.get(sub)) : '';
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
      const spaceTitle = place?.spaceTitle?.trim() || null;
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
          text: homeMentionText(event.body, (id) => labelIn(event.roomId, id)),
          timestamp: event.timestamp,
          spaceSlug: place?.spaceSlug?.trim() || null,
          spaceTitle,
          spaceLogo: place?.logoUrl
            ? {
                logoUrl: place.logoUrl,
                ecosystemLogoUrlLight: null,
                ecosystemLogoUrlDark: null,
              }
            : null,
          roomTitle: channel && channel !== spaceTitle ? channel : '',
        },
      };
    });
  }, [client, directMessageLabel, events, inboxContext, peopleBySub]);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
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
        openCoherenceChat(
          event.roomId,
          title,
          inboxCoherenceSlug(place),
          null,
          place.kind === 'network'
            ? null
            : place.spaceSlug || place.ecosystemSlug,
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
      openCoherenceChat(event.roomId, title, '', null, null, {
        scrollToEventId: event.eventId,
      });
      return true;
    },
    [directMessageLabel, lang, openCoherenceChat],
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
  useEffect(() => {
    onChangeRef.current({ status, mentions, open });
  }, [mentions, open, status]);

  return null;
}

export default HomeMentionsBridge;
