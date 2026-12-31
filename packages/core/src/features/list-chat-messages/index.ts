import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { getMessageInboxContext } from '../../data-access/message-inbox';
import { selectMatrixAccountPeople } from '../../data-access/signal-discussions';
import { failure, type Failure } from '../../access/failure';
import { roomSpaceAccessFor } from '../../access/room-space-access';
import { isHyphaBotMatrixIdentity } from '../../matrix/matrix-member-display';
import { filterChatsBySpaceGrants } from '../messages/grants';
import {
  chatMemberIds,
  inspectJoinedChat,
  MESSAGES_CONCURRENCY,
  MESSAGES_SYNCED_CONCURRENCY,
  type RawChat,
} from '../messages/inspect';
import { chatPersonOf, chatTitle } from '../messages/people';
import {
  isQuietIn,
  readRoomWindow,
  MESSAGES_READ_MAX,
  type WindowMessage,
} from '../messages/read-window';
import {
  boundedReads,
  mapRooms,
  MESSAGES_INSPECT_BUDGET_MS,
  MESSAGES_READ_BUDGET_MS,
  readErrorFields,
  type MessagesReadStep,
} from '../messages/room-reads';
import { requirePersonChatSession } from '../messages/session';
import {
  isFiltered,
  kindFilter,
  readInboxRooms,
  SYNC_MESSAGES_PER_ROOM,
} from '../messages/snapshot';
import {
  EMPTY_INBOX,
  type ChatPlace,
  type MessagesInboxContextFilter,
  type MessagesInboxKind,
} from '../messages/inbox';
import {
  MAX_LOOKBACK_HOURS,
  resolveTimeWindow,
  type TimeWindow,
  type TimeWindowInput,
} from '../messages/window';
import {
  mentionedAccounts,
  withoutMatrixIds,
  type AttachmentCounts,
} from '../signal-discussion/messages';

export const CHAT_MESSAGES_PAGE_MAX = 50;
/**
 * Floor for the messages kept per room on an unscoped read. Splitting
 * `MESSAGES_READ_MAX` evenly across hundreds of inbox rooms would otherwise
 * leave only 1–2 events per room and hide conversations the user can see.
 * `/sync` already brings this many.
 */
export const MESSAGES_PER_ROOM_MIN = SYNC_MESSAGES_PER_ROOM;

export type ChatMessageCursor = {
  sentAtMs: number;
  messageId: string;
  roomId: string;
  /** Resolved window of the first page; later pages reuse it so the lower edge does not move. */
  sinceMs: number;
  untilMs: number;
  /** Per-room fetch budget of the first page; later pages reuse it if the chat count changes. */
  perRoom: number;
};

export type ListChatMessagesInput = TimeWindowInput & {
  /** When set, only this joined Messages chat. Absent: every visible inbox chat. */
  roomId?: string;
  kind?: MessagesInboxKind;
  context?: MessagesInboxContextFilter;
  after?: ChatMessageCursor;
  pageSize: number;
};

export type ChatMessageItem = {
  id: string;
  roomId: string;
  kind: MessagesInboxKind;
  title: string | null;
  authorName: string | null;
  authorKind: 'person' | 'hypha' | 'unknown';
  isMine: boolean;
  sentAt: Date;
  edited: boolean;
  text: string;
  attachments: AttachmentCounts;
  place: ChatPlace;
};

export type ListChatMessagesData = {
  items: ChatMessageItem[];
  nextAfter: ChatMessageCursor | null;
  /** True when messages may be missing: a read cap was hit, or some rooms could not be read. */
  truncated: boolean;
  since: string;
  until: string;
  asOf: string;
};

export type ListChatMessagesDeps = {
  environment: string | null;
  now?: () => number;
};

function compareMessages(a: WindowMessage, b: WindowMessage): number {
  const ta = a.sentAt.getTime();
  const tb = b.sentAt.getTime();
  if (ta !== tb) return tb - ta;
  if (a.id !== b.id) return a.id < b.id ? 1 : -1;
  return a.roomId < b.roomId ? 1 : b.roomId < a.roomId ? -1 : 0;
}

function isOlderThan(
  message: WindowMessage,
  cursor: ChatMessageCursor,
): boolean {
  if (message.sentAt.getTime() !== cursor.sentAtMs) {
    return message.sentAt.getTime() < cursor.sentAtMs;
  }
  if (message.id !== cursor.messageId) return message.id < cursor.messageId;
  return message.roomId < cursor.roomId;
}

function perRoomBudget(chatCount: number): number {
  return Math.min(
    MESSAGES_READ_MAX,
    Math.max(
      MESSAGES_PER_ROOM_MIN,
      Math.ceil(MESSAGES_READ_MAX / Math.max(1, chatCount)),
    ),
  );
}

/**
 * Feature function "read Messages in a time window": the person's own inbox,
 * as themselves. A named chat may be archived; the inbox list is not. Never
 * joins a room. Access is joined_rooms of their Matrix session, the same rooms
 * they can open in Hypha Messages.
 */
export async function listChatMessages(
  input: ListChatMessagesInput,
  ctx: ReadCtx,
  { environment, now = () => Date.now() }: ListChatMessagesDeps,
): Promise<{ ok: true; data: ListChatMessagesData } | Failure> {
  const startedMs = Date.now();
  const opened = await requirePersonChatSession(ctx, environment);
  if (!opened.ok) return opened;
  if (
    input.lookbackHours !== undefined &&
    (!Number.isInteger(input.lookbackHours) ||
      input.lookbackHours < 1 ||
      input.lookbackHours > MAX_LOOKBACK_HOURS)
  ) {
    return failure('invalid_input', 'The lookback is not valid.', {
      field: 'lookbackHours',
    });
  }
  const { person, matrixUserId } = opened.data;
  const session = boundedReads(
    opened.data.session,
    startedMs + MESSAGES_READ_BUDGET_MS,
  );
  // Classifying a large inbox must leave time to read messages; one named chat needs no split.
  const inspectSession = input.roomId
    ? session
    : boundedReads(opened.data.session, startedMs + MESSAGES_INSPECT_BUDGET_MS);
  const mine = new Set(person.matrixUserIds);
  const at = now();
  const window: TimeWindow = input.after
    ? { sinceMs: input.after.sinceMs, untilMs: input.after.untilMs }
    : resolveTimeWindow(input, at);
  if (window.untilMs < window.sinceMs) {
    return failure('invalid_input', 'The time window is empty.', {
      field: 'until',
    });
  }
  const roomLog = '[features] list chat messages room reads failed';
  let step: MessagesReadStep = 'joined_rooms';
  try {
    const joined = await session.joinedRooms();
    if (input.roomId && !joined.includes(input.roomId)) {
      return failure('not_found', 'Chat not found');
    }

    step = 'inbox';
    const caller = ctx.actor;
    const wanted = kindFilter(input);
    // One named chat costs a few requests: no need to ask about every room.
    const rooms = input.roomId
      ? null
      : await readInboxRooms(ctx, {
          session,
          self: matrixUserId,
          joined,
          wanted,
          // Keep rooms that paging already started; a newly joined room must not
          // take a slot in the 500-room cap and drop a chat still waiting.
          keepAll: input.after !== undefined,
          log: roomLog,
        });
    const snapshot = rooms?.snapshot;
    const inbox =
      rooms?.inbox ??
      (caller.kind === 'user'
        ? await getMessageInboxContext(ctx, {
            memberId: caller.person.id,
            walletAddress: caller.address,
            joinedRoomIds: [input.roomId!],
            strictMemberSpaces: true,
            roomSpaceAccess: roomSpaceAccessFor(ctx, { joinedRooms: joined }),
          })
        : EMPTY_INBOX);
    // A room `/sync` shows to be silent in the window has no message to add.
    const isQuiet = (roomId: string) =>
      isQuietIn(snapshot?.recent(roomId), window);
    const targetIds = rooms?.roomIds ?? [input.roomId!];
    const chatSession = rooms ? rooms.over(session) : session;

    // A named chat is the only room here, so its failure is the failure of the read.
    step = 'inspect';
    const classifySession = rooms ? rooms.over(inspectSession) : session;
    const inspected = await mapRooms(
      targetIds,
      {
        concurrency: rooms?.synced
          ? MESSAGES_SYNCED_CONCURRENCY
          : MESSAGES_CONCURRENCY,
        step,
        log: roomLog,
      },
      (roomId) =>
        inspectJoinedChat(classifySession, roomId, {
          includeArchived: input.roomId !== undefined,
          request: ctx,
          inbox,
          now: at,
          matchListVisibility: !input.roomId,
          selfIds: person.matrixUserIds,
          wanted,
          snapshot,
          deferMembers: !input.roomId,
          skipRequests: isQuiet,
        }),
    );
    let chats = inspected.results.filter(
      (chat): chat is RawChat => chat !== null,
    );
    step = 'grants';
    const granted = await filterChatsBySpaceGrants(chats, inbox, ctx);
    if (!granted.ok) return granted;
    chats = granted.chats;
    if (input.roomId && chats.length === 0) {
      return failure('not_found', 'Chat not found');
    }
    if (chats.length === 0 && inspected.partial && isFiltered(input)) {
      // The chats asked for may be among the rooms that could not be read. Chats that were read and
      // have no message in the window are an empty result instead.
      return failure(
        'access_check_failed',
        'The messages could not be read right now.',
      );
    }

    const perRoom = input.after
      ? Math.max(1, Math.min(MESSAGES_READ_MAX, input.after.perRoom))
      : perRoomBudget(chats.filter((chat) => !isQuiet(chat.roomId)).length);
    let truncated = inspected.partial || rooms?.capped === true;
    const collected: WindowMessage[] = [];
    step = 'read';
    const reads = await mapRooms(
      chats,
      { concurrency: MESSAGES_CONCURRENCY, step, log: roomLog },
      async (chat) => ({
        chat,
        ...(await readRoomWindow(
          session,
          chat.roomId,
          window,
          perRoom,
          snapshot?.recent(chat.roomId),
        )),
      }),
    );
    if (reads.partial) truncated = true;
    for (const read of reads.results) {
      collected.push(...read.messages);
      if (read.truncated) truncated = true;
    }
    collected.sort(compareMessages);

    let start = 0;
    if (input.after) {
      const atCursor = collected.findIndex(
        (message) =>
          message.id === input.after!.messageId &&
          message.roomId === input.after!.roomId,
      );
      start =
        atCursor === -1
          ? collected.findIndex((message) => isOlderThan(message, input.after!))
          : atCursor + 1;
      if (start === -1) start = collected.length;
    }

    const afterCursor = collected.slice(start);
    if (afterCursor.length > MESSAGES_READ_MAX) {
      truncated = true;
    }
    const capped = afterCursor.slice(0, MESSAGES_READ_MAX);

    const pageSize = Math.max(
      1,
      Math.min(CHAT_MESSAGES_PAGE_MAX, input.pageSize),
    );
    const page = capped.slice(0, pageSize);
    const chatsById = new Map(chats.map((chat) => [chat.roomId, chat]));

    step = 'people';
    // Members only name a direct chat here, so they are read for the chats of this page alone.
    const membersOf = new Map<string, string[]>();
    const unread: string[] = [];
    for (const roomId of new Set(page.map((message) => message.roomId))) {
      const memberIds = chatsById.get(roomId)?.memberIds;
      if (memberIds) membersOf.set(roomId, memberIds);
      else unread.push(roomId);
    }
    const members = await mapRooms(
      unread,
      {
        concurrency: MESSAGES_CONCURRENCY,
        step,
        log: roomLog,
        allMayFail: true,
      },
      async (roomId) => ({
        roomId,
        ids: await chatMemberIds(chatSession, roomId),
      }),
    );
    // The messages were read: a chat whose members were not only goes without its title.
    for (const { roomId, ids } of members.results) membersOf.set(roomId, ids);
    const accounts = await selectMatrixAccountPeople(ctx, {
      matrixUserIds: [
        ...new Set([
          ...[...membersOf.values()].flat(),
          ...page.flatMap((message) => [
            message.sender,
            ...mentionedAccounts(message.body),
          ]),
        ]),
      ],
    });
    const peopleOf = (chat: RawChat) =>
      (membersOf.get(chat.roomId) ?? []).map((id) =>
        chatPersonOf(accounts.get(id), mine.has(id)),
      );
    const nameOf = (id: string) =>
      isHyphaBotMatrixIdentity(id)
        ? 'Hypha'
        : chatPersonOf(accounts.get(id), false).name;

    const last = page[page.length - 1];
    return {
      ok: true,
      data: {
        items: page.map((message) => {
          const chat = chatsById.get(message.roomId);
          const isBot = isHyphaBotMatrixIdentity(message.sender);
          const author = isBot
            ? null
            : chatPersonOf(
                accounts.get(message.sender),
                mine.has(message.sender),
              ).name;
          return {
            id: message.id,
            roomId: message.roomId,
            kind: chat?.kind ?? 'group',
            title: chat
              ? chatTitle(
                  chat.kind,
                  chat.roomName,
                  peopleOf(chat),
                  chat.place.labelTitle,
                )
              : null,
            authorName: author,
            authorKind: isBot
              ? ('hypha' as const)
              : accounts.has(message.sender)
              ? ('person' as const)
              : ('unknown' as const),
            isMine: mine.has(message.sender),
            sentAt: message.sentAt,
            edited: message.edited,
            text: withoutMatrixIds(message.body, nameOf),
            attachments: message.attachments,
            place: chat?.place ?? {
              context: 'direct' as const,
              spaceSlug: null,
              spaceTitle: null,
              ecosystemSlug: null,
              ecosystemTitle: null,
              signalSlug: null,
              questSlug: null,
              proposalSlug: null,
              sectionKey: null,
              dealId: null,
              labelTitle: null,
              spaceId: null,
              web3SpaceId: null,
            },
          };
        }),
        nextAfter:
          page.length < capped.length && last
            ? {
                sentAtMs: last.sentAt.getTime(),
                messageId: last.id,
                roomId: last.roomId,
                sinceMs: window.sinceMs,
                untilMs: window.untilMs,
                perRoom,
              }
            : null,
        truncated,
        since: new Date(window.sinceMs).toISOString(),
        until: new Date(window.untilMs).toISOString(),
        asOf: new Date(at).toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list chat messages failed', {
      step,
      ...readErrorFields(error),
    });
    return failure(
      'access_check_failed',
      'The messages could not be read right now.',
    );
  }
}
