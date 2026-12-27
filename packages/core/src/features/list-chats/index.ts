import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { selectMatrixAccountPeople } from '../../data-access/signal-discussions';
import { failure, type Failure } from '../../access/failure';
import {
  inspectJoinedChat,
  MESSAGES_CONCURRENCY,
  MESSAGES_ROOM_CAP,
  type RawChat,
} from '../messages/inspect';
import { mapLimited } from '../messages/map-limited';
import { chatPersonOf, chatTitle, type ChatPerson } from '../messages/people';
import { requirePersonChatSession } from '../messages/session';
import type { MessagesChatKind } from '../messages/classify';

export const CHATS_PAGE_MAX = 50;

export type ListChatsInput = {
  kind?: MessagesChatKind;
  paging: { offset: number; limit: number };
};

export type ChatSummary = {
  roomId: string;
  kind: MessagesChatKind;
  title: string | null;
  people: ChatPerson[];
  memberCount: number;
};

export type ListChatsData = {
  items: ChatSummary[];
  total: number;
  /** True when more joined rooms existed than one read covers. */
  truncated: boolean;
  asOf: string;
};

export type ListChatsDeps = {
  environment: string | null;
  now?: () => number;
};

function sortKey(chat: ChatSummary): string {
  return (chat.title ?? '').toLocaleLowerCase('en');
}

function compareChats(a: ChatSummary, b: ChatSummary): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  if (ka !== kb) {
    if (!ka) return 1;
    if (!kb) return -1;
    const byTitle = ka.localeCompare(kb, 'en');
    if (byTitle !== 0) return byTitle;
  }
  if (a.kind !== b.kind) return a.kind === 'dm' ? -1 : 1;
  return a.roomId.localeCompare(b.roomId, 'en');
}

function present(raw: RawChat, people: ChatPerson[]): ChatSummary {
  return {
    roomId: raw.roomId,
    kind: raw.kind,
    title: chatTitle(raw.kind, raw.roomName, people),
    people,
    memberCount: people.length,
  };
}

/**
 * Feature function "list the person's Messages chats": the direct messages and group chats they
 * have joined, as themselves. Archived groups are left out (they live on the archived tab in
 * Hypha). Space, signal, Compass and other rooms are not Messages. Never joins a room.
 */
export async function listChats(
  input: ListChatsInput,
  ctx: ReadCtx,
  { environment, now = () => Date.now() }: ListChatsDeps,
): Promise<{ ok: true; data: ListChatsData } | Failure> {
  const opened = await requirePersonChatSession(ctx, environment);
  if (!opened.ok) return opened;
  const { person, session } = opened.data;
  const mine = new Set(person.matrixUserIds);
  try {
    const joined = await session.joinedRooms();
    const truncated = joined.length > MESSAGES_ROOM_CAP;
    const roomIds = joined.slice(0, MESSAGES_ROOM_CAP);
    const inspected = await mapLimited(
      roomIds,
      MESSAGES_CONCURRENCY,
      (roomId) =>
        inspectJoinedChat(session, roomId, {
          includeArchived: false,
          request: ctx,
        }),
    );
    let raw = inspected.filter((chat): chat is RawChat => chat !== null);
    if (input.kind) raw = raw.filter((chat) => chat.kind === input.kind);

    const memberIds = [...new Set(raw.flatMap((chat) => chat.memberIds))];
    const accounts = await selectMatrixAccountPeople(ctx, {
      matrixUserIds: memberIds,
    });

    const items = raw
      .map((chat) => {
        const people = chat.memberIds.map((id) =>
          chatPersonOf(accounts.get(id), mine.has(id)),
        );
        return present(chat, people);
      })
      .sort(compareChats);

    const limit = Math.max(1, Math.min(CHATS_PAGE_MAX, input.paging.limit));
    const offset = Math.max(0, input.paging.offset);
    return {
      ok: true,
      data: {
        items: items.slice(offset, offset + limit),
        total: items.length,
        truncated,
        asOf: new Date(now()).toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list chats failed', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'access_check_failed',
      'The chats could not be read right now.',
    );
  }
}
