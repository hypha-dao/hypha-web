'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  ClientEvent,
  EventType,
  UserEvent,
  type MatrixClient,
  type Room,
} from 'matrix-js-sdk';
import { isHyphaBotMatrixIdentity } from '../../common/human-chat-panel/matrix-room-member-display';
import type { Locale } from '@hypha-platform/i18n';
import { Wave } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  findNamedDirectRoomId,
  getMessageReplaceTargetEventId,
  isRedactedRoomMessageEvent,
  messageCountsByMatrixUser,
  messageCountsByPersonId,
  rankClosestContributors,
  useMatrix,
  useMatrixUserIdsByPersonIds,
  type ConversationSnapshot,
  type MemberIntelligence,
  type NamedRoomSnapshot,
} from '@hypha-platform/core/client';

import {
  eventContentIsSignalThread,
  isRememberedSignalThreadRoom,
  readRememberedDirectRoom,
  rememberDirectRoom,
  rememberSignalThreadRooms,
} from './member-connections';
import {
  presenceRank,
  readMemberPresence,
  type PresenceLevel,
} from './member-presence';
import { PersonAvatar } from './person-avatar';

type ClosestPerson = MemberIntelligence['connections'][number];

const VISIBLE_PEOPLE = 5;
/** Matches `PersonAvatar` size="md" on the live sensing row. */
export const MEMBER_HOME_CLOSEST_PORTRAIT_PX = 40;

type MemberHomeClosestProps = {
  lang: Locale;
  people: ClosestPerson[];
  fallbackName: string;
  onOpenChat: (person: ClosestPerson) => Promise<boolean>;
};

/**
 * Same geometry as the live sensing row (label + 32px circles), for the home
 * loading / partial mask so the greeting block does not jump when people land.
 */
export function MemberHomeClosestSkeleton({
  count = VISIBLE_PEOPLE,
}: {
  count?: number;
}) {
  const t = useTranslations('MemberHome');
  return (
    <nav aria-hidden aria-busy="true" className="mt-1 min-w-0 max-w-full pb-3">
      <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
        {t('sensingAround')}
      </p>
      <div className="mt-2 flex gap-2">
        {Array.from({ length: count }, (_, index) => (
          <Wave
            key={index}
            className="rounded-full"
            delayMs={index * 70}
            style={{
              width: MEMBER_HOME_CLOSEST_PORTRAIT_PX,
              height: MEMBER_HOME_CLOSEST_PORTRAIT_PX,
            }}
          />
        ))}
      </div>
    </nav>
  );
}

function sameCounts(left: Map<number, number>, right: Map<number, number>) {
  if (left.size !== right.size) return false;
  for (const [id, count] of left) {
    if (right.get(id) !== count) return false;
  }
  return true;
}

function personLabel(person: ClosestPerson, fallback: string) {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname || fallback;
}

/** Joined rooms, with the org bot left out so a direct chat stays two people. */
export function readJoinedPeopleRooms(client: MatrixClient): {
  conversations: ConversationSnapshot[];
  named: NamedRoomSnapshot[];
} {
  const botId = process.env.NEXT_PUBLIC_MATRIX_BOT_USER_ID?.trim() || null;
  const conversations: ConversationSnapshot[] = [];
  const named: NamedRoomSnapshot[] = [];

  for (const room of client.getRooms()) {
    if (room.getMyMembership() !== 'join') continue;
    const knownMembers = room
      .getMembers()
      .filter(
        (member) =>
          member.membership === 'join' || member.membership === 'invite',
      );
    const joinedUserIds = (
      knownMembers.length > 0 ? knownMembers : room.getJoinedMembers()
    )
      .map((member) => member.userId)
      .filter((id) => id && id !== botId && !isHyphaBotMatrixIdentity(id));

    const messageSenderIds: string[] = [];
    for (const event of room.getLiveTimeline().getEvents()) {
      if (event.getType() !== EventType.RoomMessage) continue;
      if (isRedactedRoomMessageEvent(event)) continue;
      if (getMessageReplaceTargetEventId(event) != null) continue;
      const sender = event.getSender();
      if (!sender || sender === botId || isHyphaBotMatrixIdentity(sender)) {
        continue;
      }
      messageSenderIds.push(sender);
    }
    const signalThread =
      isRememberedSignalThreadRoom(room.roomId) ||
      room
        .getLiveTimeline()
        .getEvents()
        .some((event) => {
          if (event.getType() !== EventType.RoomMessage) return false;
          return eventContentIsSignalThread(
            event.getContent() as Record<string, unknown> | null,
          );
        });
    if (signalThread) {
      rememberSignalThreadRooms([room.roomId], { quiet: true });
      continue;
    }
    named.push({
      roomId: room.roomId,
      name: room.name ?? '',
      joinedUserIds,
      lastActiveTs: room.getLastActiveTimestamp(),
      messageCount: messageSenderIds.length,
    });
    conversations.push({ joinedUserIds, messageSenderIds });
  }

  return { conversations, named };
}

function roomIsSignalThread(room: Room) {
  if (isRememberedSignalThreadRoom(room.roomId)) return true;
  return room
    .getLiveTimeline()
    .getEvents()
    .some((event) => {
      if (event.getType() !== EventType.RoomMessage) return false;
      return eventContentIsSignalThread(
        event.getContent() as Record<string, unknown> | null,
      );
    });
}

/** Reopen the direct room already used with this person instead of creating another. */
export function findDirectRoomId(
  client: MatrixClient,
  selfUserId: string,
  otherUserId: string,
  roomName: string,
) {
  const named: NamedRoomSnapshot[] = [];
  for (const room of client.getRooms()) {
    const membership = room.getMyMembership();
    if (membership !== 'join' && membership !== 'invite') continue;
    if (roomIsSignalThread(room)) continue;
    const joinedUserIds = room
      .getMembers()
      .filter(
        (member) =>
          member.membership === 'join' || member.membership === 'invite',
      )
      .map((member) => member.userId)
      .filter((id) => id && !isHyphaBotMatrixIdentity(id));
    named.push({
      roomId: room.roomId,
      name: room.name ?? '',
      joinedUserIds,
      lastActiveTs: room.getLastActiveTimestamp(),
    });
  }
  const existing = findNamedDirectRoomId(
    named,
    selfUserId,
    otherUserId,
    roomName,
  );
  if (existing) {
    rememberDirectRoom(selfUserId, otherUserId, existing);
    return existing;
  }

  const remembered = readRememberedDirectRoom(selfUserId, otherUserId);
  const rememberedRoom = remembered ? client.getRoom(remembered) : null;
  const rememberedMembership = rememberedRoom?.getMyMembership();
  if (
    rememberedRoom &&
    (rememberedMembership === 'join' || rememberedMembership === 'invite')
  ) {
    const participants = [
      ...new Set(
        rememberedRoom
          .getMembers()
          .filter(
            (member) =>
              member.membership === 'join' || member.membership === 'invite',
          )
          .map((member) => member.userId)
          .filter((id) => id && !isHyphaBotMatrixIdentity(id))
          .map((id) => id.toLowerCase()),
      ),
    ];
    const self = selfUserId.trim().toLowerCase();
    const other = otherUserId.trim().toLowerCase();
    if (
      self &&
      other &&
      participants.length === 2 &&
      participants.includes(self) &&
      participants.includes(other)
    ) {
      return remembered;
    }
  }
  return null;
}

function samePresence(
  left: Map<number, PresenceLevel>,
  right: Map<number, PresenceLevel>,
) {
  if (left.size !== right.size) return false;
  for (const [id, level] of left) {
    if (right.get(id) !== level) return false;
  }
  return true;
}

export function MemberHomeClosest({
  lang,
  people,
  fallbackName,
  onOpenChat,
}: MemberHomeClosestProps) {
  const t = useTranslations('MemberHome');
  const matrix = useMatrix();
  const [messageCounts, setMessageCounts] = useState<Map<number, number>>(
    () => new Map(),
  );
  const [presenceById, setPresenceById] = useState<Map<
    number,
    PresenceLevel
  > | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const openingRef = useRef(false);
  const personIds = useMemo(() => people.map((person) => person.id), [people]);
  const { personIdToMatrixUserId, isLoading: matrixIdsLoading } =
    useMatrixUserIdsByPersonIds({
      personIds,
    });

  useEffect(() => {
    const client = matrix.client;
    if (!client || !matrix.isAuthenticated || personIds.length === 0) {
      setMessageCounts((current) => (current.size === 0 ? current : new Map()));
      return;
    }

    let timer = 0;
    const recompute = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selfId = client.getUserId() ?? '';
        const { conversations } = readJoinedPeopleRooms(client);
        const next = messageCountsByPersonId(
          messageCountsByMatrixUser(conversations, selfId),
          personIdToMatrixUserId,
        );
        setMessageCounts((current) =>
          sameCounts(current, next) ? current : next,
        );
      }, 250);
    };

    recompute();
    client.on(ClientEvent.Sync, recompute);
    return () => {
      window.clearTimeout(timer);
      client.removeListener(ClientEvent.Sync, recompute);
    };
  }, [
    matrix.client,
    matrix.isAuthenticated,
    personIdToMatrixUserId,
    personIds.length,
  ]);

  useEffect(() => {
    const client = matrix.client;
    if (personIds.length === 0) {
      setPresenceById((current) =>
        current && current.size === 0 ? current : new Map(),
      );
      return;
    }
    if (!client || !matrix.isAuthenticated || matrixIdsLoading) return;

    let cancelled = false;
    let timer = 0;
    const recompute = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void (async () => {
          const next = new Map<number, PresenceLevel>();
          const resolvable: Array<{ personId: number; matrixUserId: string }> =
            [];
          for (const personId of personIds) {
            const matrixUserId = personIdToMatrixUserId[personId];
            if (!matrixUserId) {
              next.set(personId, 'offline');
              continue;
            }
            resolvable.push({ personId, matrixUserId });
          }
          const [head, ...tail] = resolvable;
          if (head) {
            next.set(
              head.personId,
              await readMemberPresence(client, head.matrixUserId),
            );
          }
          await Promise.all(
            tail.map(async ({ personId, matrixUserId }) => {
              next.set(
                personId,
                await readMemberPresence(client, matrixUserId),
              );
            }),
          );
          if (cancelled) return;
          setPresenceById((current) =>
            current && samePresence(current, next) ? current : next,
          );
        })();
      }, 250);
    };

    recompute();
    const interval = window.setInterval(recompute, 30_000);
    client.on(UserEvent.Presence, recompute);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      client.removeListener(UserEvent.Presence, recompute);
    };
  }, [
    matrix.client,
    matrix.isAuthenticated,
    matrixIdsLoading,
    personIdToMatrixUserId,
    personIds,
  ]);

  const ranked = useMemo(
    () => rankClosestContributors(people, messageCounts, VISIBLE_PEOPLE),
    [messageCounts, people],
  );
  const visiblePeople = useMemo(() => {
    if (!presenceById) return ranked.people;
    return [...ranked.people].sort((left, right) => {
      const byPresence =
        presenceRank(presenceById.get(left.id) ?? 'offline') -
        presenceRank(presenceById.get(right.id) ?? 'offline');
      if (byPresence !== 0) return byPresence;
      return (
        (messageCounts.get(right.id) ?? 0) - (messageCounts.get(left.id) ?? 0)
      );
    });
  }, [messageCounts, presenceById, ranked.people]);

  const label = t('sensingAround');
  const rest = Math.max(0, people.length - visiblePeople.length);

  if (people.length === 0) return null;

  return (
    <nav aria-label={label} className="mt-1 min-w-0 max-w-full pb-3">
      <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
        {label}
      </p>
      {presenceById == null ? (
        <div className="mt-2 flex gap-2" aria-hidden>
          {Array.from(
            { length: Math.min(VISIBLE_PEOPLE, people.length) },
            (_, index) => (
              <Wave
                key={index}
                className="rounded-full"
                delayMs={index * 70}
                style={{
                  width: MEMBER_HOME_CLOSEST_PORTRAIT_PX,
                  height: MEMBER_HOME_CLOSEST_PORTRAIT_PX,
                }}
              />
            ),
          )}
        </div>
      ) : visiblePeople.length === 0 ? (
        <p className="mt-2 text-1 text-neutral-11">{t('sensingAroundEmpty')}</p>
      ) : (
        <ul className="mt-2 flex max-w-full flex-wrap items-center gap-2">
          {visiblePeople.map((person, index) => {
            const name = personLabel(person, fallbackName);
            const href = person.slug ? `/${lang}/profile/${person.slug}` : null;
            const hover =
              ranked.basis === 'sharedSpaces'
                ? `${name}. ${t('sharedSpaces', {
                    count: person.sharedSpaceCount,
                  })}`
                : name;
            const opening = openingId === person.id;
            const presence = presenceById.get(person.id) ?? 'offline';
            const portrait = (
              <span
                className={cn(
                  'inline-flex rounded-full',
                  index === 0 && 'ring-1 ring-foreground',
                )}
              >
                <PersonAvatar
                  avatarSrc={person.avatarUrl ?? undefined}
                  userName={name}
                  size="chat"
                  shape="circle"
                  personId={person.id}
                  presence={presence}
                />
              </span>
            );

            return (
              <li key={person.id} className="flex shrink-0 items-center">
                {href ? (
                  <Link
                    href={href}
                    title={hover}
                    aria-label={t('openPerson', { name })}
                    aria-busy={opening || undefined}
                    className={cn(
                      'inline-flex rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                      opening && 'opacity-60',
                    )}
                    onClick={(event) => {
                      if (
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey ||
                        event.button !== 0
                      ) {
                        return;
                      }
                      event.preventDefault();
                      if (openingRef.current) return;
                      openingRef.current = true;
                      setOpeningId(person.id);
                      void onOpenChat(person).finally(() => {
                        openingRef.current = false;
                        setOpeningId(null);
                      });
                    }}
                  >
                    {portrait}
                  </Link>
                ) : (
                  <span title={hover} className="inline-flex">
                    {portrait}
                  </span>
                )}
              </li>
            );
          })}
          {rest > 0 ? (
            <li>
              <Link
                href={`/${lang}/messages`}
                aria-label={t('seeMore')}
                className="flex items-center justify-center rounded-full border border-neutral-7 text-1 text-neutral-12"
                style={{
                  width: MEMBER_HOME_CLOSEST_PORTRAIT_PX,
                  height: MEMBER_HOME_CLOSEST_PORTRAIT_PX,
                }}
              >
                {t('sensingMore', { count: rest })}
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </nav>
  );
}
