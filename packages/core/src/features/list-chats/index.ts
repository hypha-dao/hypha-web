import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { getMessageInboxContext } from '../../data-access/message-inbox';
import { selectMatrixAccountPeople } from '../../data-access/signal-discussions';
import { failure, type Failure } from '../../access/failure';
import { filterChatsBySpaceGrants } from '../messages/grants';
import {
  inspectJoinedChat,
  MESSAGES_CONCURRENCY,
  MESSAGES_ROOM_CAP,
  type RawChat,
} from '../messages/inspect';
import { chatPersonOf, chatTitle, type ChatPerson } from '../messages/people';
import {
  boundedReads,
  mapRooms,
  MESSAGES_READ_BUDGET_MS,
  readErrorFields,
  type MessagesReadStep,
} from '../messages/room-reads';
import { requirePersonChatSession } from '../messages/session';
import {
  compareInboxKinds,
  EMPTY_INBOX,
  isProvisioningRoomId,
  matchesInboxContext,
  placeForRoom,
  type ChatPlace,
  type MessagesInboxContextFilter,
  type MessagesInboxKind,
} from '../messages/inbox';

export type { ChatPlace, MessagesInboxContextFilter, MessagesInboxKind };

export const CHATS_PAGE_MAX = 50;

export type ListChatsInput = {
  kind?: MessagesInboxKind;
  /** Messages context switcher. Default: all. */
  context?: MessagesInboxContextFilter;
  paging: { offset: number; limit: number };
};

export type ChatSummary = {
  roomId: string;
  kind: MessagesInboxKind;
  title: string | null;
  people: ChatPerson[];
  memberCount: number;
  place: ChatPlace;
};

export type ListChatsData = {
  items: ChatSummary[];
  total: number;
  /**
   * True when the list may miss chats: more joined rooms existed than one read covers, or some
   * rooms could not be read.
   */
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
  const byKind = compareInboxKinds(a.kind, b.kind);
  if (byKind !== 0) return byKind;
  return a.roomId.localeCompare(b.roomId, 'en');
}

function present(raw: RawChat, people: ChatPerson[]): ChatSummary {
  return {
    roomId: raw.roomId,
    kind: raw.kind,
    title: chatTitle(raw.kind, raw.roomName, people, raw.place.labelTitle),
    people,
    memberCount: people.length,
    place: raw.place,
  };
}

/**
 * Feature function "list the person's Messages chats": every conversation they
 * see in Hypha Messages (Direct, Spaces, Ecosystems, Network), as themselves.
 * Archived groups are left out (they live on the archived tab in Hypha).
 * Quest channels the inbox lists before they join are included with a link;
 * their messages cannot be read until they join. Never joins a room.
 */
export async function listChats(
  input: ListChatsInput,
  ctx: ReadCtx,
  { environment, now = () => Date.now() }: ListChatsDeps,
): Promise<{ ok: true; data: ListChatsData } | Failure> {
  const startedMs = Date.now();
  const opened = await requirePersonChatSession(ctx, environment);
  if (!opened.ok) return opened;
  const { person } = opened.data;
  const session = boundedReads(
    opened.data.session,
    startedMs + MESSAGES_READ_BUDGET_MS,
  );
  const mine = new Set(person.matrixUserIds);
  const at = now();
  let step: MessagesReadStep = 'joined_rooms';
  try {
    const joined = await session.joinedRooms();
    const capped = joined.length > MESSAGES_ROOM_CAP;
    const roomIds = joined.slice(0, MESSAGES_ROOM_CAP);
    step = 'inbox';
    const caller = ctx.actor;
    const inbox =
      caller.kind === 'user'
        ? await getMessageInboxContext(ctx, {
            memberId: caller.person.id,
            walletAddress: caller.address,
            joinedRoomIds: roomIds,
            strictMemberSpaces: true,
          })
        : EMPTY_INBOX;

    step = 'inspect';
    const inspected = await mapRooms(
      roomIds,
      {
        concurrency: MESSAGES_CONCURRENCY,
        step,
        log: '[features] list chats room reads failed',
      },
      (roomId) =>
        inspectJoinedChat(session, roomId, {
          includeArchived: false,
          request: ctx,
          inbox,
          now: at,
          matchListVisibility: true,
          selfIds: person.matrixUserIds,
        }),
    );
    const truncated = capped || inspected.partial;
    let raw = inspected.results.filter(
      (chat): chat is RawChat => chat !== null,
    );

    const known = new Set(raw.map((chat) => chat.roomId));
    for (const quest of inbox.quests) {
      const roomId = quest.roomId.trim();
      if (!roomId || isProvisioningRoomId(roomId) || known.has(roomId)) {
        continue;
      }
      known.add(roomId);
      raw.push({
        roomId,
        kind: 'quest',
        roomName: quest.title,
        archived: false,
        memberIds: [],
        place: placeForRoom('quest', roomId, inbox),
      });
    }

    step = 'grants';
    const granted = await filterChatsBySpaceGrants(raw, inbox, ctx);
    if (!granted.ok) return granted;
    raw = granted.chats;

    if (input.kind) raw = raw.filter((chat) => chat.kind === input.kind);
    if (input.context) {
      raw = raw.filter((chat) => matchesInboxContext(chat.kind, input.context));
    }

    step = 'people';
    const memberIds = [...new Set(raw.flatMap((chat) => chat.memberIds))];
    const accounts =
      memberIds.length === 0
        ? new Map()
        : await selectMatrixAccountPeople(ctx, {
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
        asOf: new Date(at).toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list chats failed', {
      step,
      ...readErrorFields(error),
    });
    return failure(
      'access_check_failed',
      'The chats could not be read right now.',
    );
  }
}
