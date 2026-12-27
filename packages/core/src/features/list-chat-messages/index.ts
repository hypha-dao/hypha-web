import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { selectMatrixAccountPeople } from '../../data-access/signal-discussions';
import { failure, type Failure } from '../../access/failure';
import { isHyphaBotMatrixIdentity } from '../../matrix/matrix-member-display';
import type { MessagesChatKind } from '../messages/classify';
import {
  inspectJoinedChat,
  MESSAGES_CONCURRENCY,
  MESSAGES_ROOM_CAP,
  type RawChat,
} from '../messages/inspect';
import { mapLimited } from '../messages/map-limited';
import { chatPersonOf, chatTitle } from '../messages/people';
import {
  readRoomWindow,
  MESSAGES_READ_MAX,
  type WindowMessage,
} from '../messages/read-window';
import { requirePersonChatSession } from '../messages/session';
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
  /** When set, only this joined Messages chat. Absent: every visible DM and group. */
  roomId?: string;
  kind?: MessagesChatKind;
  after?: ChatMessageCursor;
  pageSize: number;
};

export type ChatMessageItem = {
  id: string;
  roomId: string;
  kind: MessagesChatKind;
  title: string | null;
  authorName: string | null;
  authorKind: 'person' | 'hypha' | 'unknown';
  isMine: boolean;
  sentAt: Date;
  edited: boolean;
  text: string;
  attachments: AttachmentCounts;
};

export type ListChatMessagesData = {
  items: ChatMessageItem[];
  nextAfter: ChatMessageCursor | null;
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

/**
 * Feature function "read Messages in a time window": the person's own DMs and group chats, as
 * themselves. A named chat may be archived; the inbox list is not. Never joins a room. Access is
 * joined_rooms of their Matrix session, the same rooms they can open in Hypha.
 */
export async function listChatMessages(
  input: ListChatMessagesInput,
  ctx: ReadCtx,
  { environment, now = () => Date.now() }: ListChatMessagesDeps,
): Promise<{ ok: true; data: ListChatMessagesData } | Failure> {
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
  const { person, session } = opened.data;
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
  try {
    const joined = await session.joinedRooms();
    let targetIds: string[];
    let includeArchived = false;
    if (input.roomId) {
      if (!joined.includes(input.roomId)) {
        return failure('not_found', 'Chat not found');
      }
      targetIds = [input.roomId];
      includeArchived = true;
    } else {
      targetIds = joined.slice(0, MESSAGES_ROOM_CAP);
    }

    const inspected = await mapLimited(
      targetIds,
      MESSAGES_CONCURRENCY,
      (roomId) =>
        inspectJoinedChat(session, roomId, { includeArchived, request: ctx }),
    );
    let chats = inspected.filter((chat): chat is RawChat => chat !== null);
    if (input.kind) chats = chats.filter((chat) => chat.kind === input.kind);
    if (input.roomId && chats.length === 0) {
      return failure('not_found', 'Chat not found');
    }

    const perRoom = input.after
      ? Math.max(1, Math.min(MESSAGES_READ_MAX, input.after.perRoom))
      : Math.max(1, Math.ceil(MESSAGES_READ_MAX / Math.max(1, chats.length)));
    let truncated = !input.roomId && joined.length > MESSAGES_ROOM_CAP;
    const collected: WindowMessage[] = [];
    const reads = await mapLimited(
      chats,
      MESSAGES_CONCURRENCY,
      async (chat) => ({
        chat,
        ...(await readRoomWindow(session, chat.roomId, window, perRoom)),
      }),
    );
    for (const read of reads) {
      collected.push(...read.messages);
      if (read.truncated) truncated = true;
    }
    if (collected.length > MESSAGES_READ_MAX) {
      truncated = true;
    }
    collected.sort(compareMessages);
    const capped = collected.slice(0, MESSAGES_READ_MAX);

    let start = 0;
    if (input.after) {
      const atCursor = capped.findIndex(
        (message) =>
          message.id === input.after!.messageId &&
          message.roomId === input.after!.roomId,
      );
      start =
        atCursor === -1
          ? capped.findIndex((message) => isOlderThan(message, input.after!))
          : atCursor + 1;
      if (start === -1) start = capped.length;
    }

    const pageSize = Math.max(
      1,
      Math.min(CHAT_MESSAGES_PAGE_MAX, input.pageSize),
    );
    const page = capped.slice(start, start + pageSize);
    const chatsById = new Map(chats.map((chat) => [chat.roomId, chat]));

    const accounts = await selectMatrixAccountPeople(ctx, {
      matrixUserIds: [
        ...new Set([
          ...chats.flatMap((chat) => chat.memberIds),
          ...page.flatMap((message) => [
            message.sender,
            ...mentionedAccounts(message.body),
          ]),
        ]),
      ],
    });
    const peopleOf = (chat: RawChat) =>
      chat.memberIds.map((id) => chatPersonOf(accounts.get(id), mine.has(id)));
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
              ? chatTitle(chat.kind, chat.roomName, peopleOf(chat))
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
          };
        }),
        nextAfter:
          start + page.length < capped.length && last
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
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'access_check_failed',
      'The messages could not be read right now.',
    );
  }
}
