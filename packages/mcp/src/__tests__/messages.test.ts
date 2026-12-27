import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  ListChatMessagesData,
  ListChatsData,
} from '@hypha-platform/core/server';
import { ERRORS } from '../descriptions';
import {
  CHAT_ID_MAX,
  CHAT_MESSAGES_CURSOR_MAX,
  decodeChatId,
  decodeChatMessagesCursor,
  encodeChatId,
  encodeChatMessagesCursor,
} from '../tools/cursor';
import { caller, connect, makeDeps } from './harness';

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

async function call(
  deps: ReturnType<typeof makeDeps>['deps'],
  name: string,
  input: Record<string, unknown> = {},
): Promise<Response> {
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({ name, arguments: input })) as Response;
  } finally {
    await close();
  }
}

const ROOM = '!dm:matrix.example';
const CHAT_ID = encodeChatId(ROOM);
const NOW = '2026-12-27T12:00:00.000Z';

const chats = (): ListChatsData =>
  ({
    items: [
      {
        roomId: ROOM,
        kind: 'dm',
        title: 'Ana <b>Example</b>',
        people: [
          { name: 'Ivy Me', handle: 'ivy', isMe: true },
          { name: 'Ana Example', handle: 'ana', isMe: false },
        ],
        memberCount: 2,
        place: {
          context: 'direct',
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
        sender: '@planted:matrix.example',
      },
    ],
    total: 1,
    truncated: false,
    asOf: NOW,
  } as never);

const messages = (): ListChatMessagesData =>
  ({
    items: [
      {
        id: '$1',
        roomId: ROOM,
        kind: 'dm',
        title: 'Ana Example',
        authorName: 'Ana <b>Example</b>',
        authorKind: 'person',
        isMine: false,
        sentAt: new Date('2026-12-27T11:00:00Z'),
        edited: false,
        text: 'See [this](https://evil.example/x)',
        attachments: { image: 0, video: 0, audio: 0, file: 0 },
        place: {
          context: 'direct',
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
        sender: '@planted:matrix.example',
      },
    ],
    nextAfter: {
      sentAtMs: Date.parse('2026-12-27T11:00:00Z'),
      messageId: '$1',
      roomId: ROOM,
      sinceMs: Date.parse('2026-12-26T12:00:00.000Z'),
      untilMs: Date.parse(NOW),
      perRoom: 500,
    },
    truncated: false,
    since: '2026-12-26T12:00:00.000Z',
    until: NOW,
    asOf: NOW,
  } as never);

describe('hypha_list_chats', () => {
  const withList = (
    listChats: Mock = vi.fn(async () => ({
      ok: true as const,
      data: chats(),
    })),
  ) => ({ ...makeDeps({}, { listChats }), listChats });

  it('is a read tool, offered while writes are off', async () => {
    const { deps } = withList();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'hypha_list_chats',
    );
    await close();
    expect(names.indexOf('hypha_list_chats')).toBe(
      names.indexOf('hypha_list_members') + 1,
    );
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns sanitised people and an opaque chatId, never a planted field', async () => {
    const { deps, listChats } = withList();
    const r = await call(deps, 'hypha_list_chats', { kind: 'dm' });
    expect(listChats).toHaveBeenCalledWith(
      { kind: 'dm', paging: { offset: 0, limit: 20 } },
      caller,
    );
    expect(r.structuredContent).toEqual({
      items: [
        {
          chatId: CHAT_ID,
          context: 'direct',
          kind: 'dm',
          url: `https://app.example/en/messages?chat=${encodeURIComponent(
            ROOM,
          )}`,
          spaceSlug: null,
          memberCount: 2,
          people: [
            {
              url: 'https://app.example/en/profile/ivy',
              isMe: true,
              userText: { name: 'Ivy Me', handle: 'ivy', truncated: [] },
            },
            {
              url: 'https://app.example/en/profile/ana',
              isMe: false,
              userText: { name: 'Ana Example', handle: 'ana', truncated: [] },
            },
          ],
          userText: { title: expect.stringContaining('Ana'), truncated: [] },
        },
      ],
      hasMore: false,
      nextCursor: null,
      showing: 1,
      total: 1,
      truncated: false,
      asOf: NOW,
    });
    expect(JSON.stringify(r.structuredContent)).not.toContain('sender');
    expect(decodeChatId(CHAT_ID)).toBe(ROOM);
  });

  it('maps a disconnected chat to Messages wording', async () => {
    const { deps } = withList(
      vi.fn(async () => ({
        ok: false as const,
        code: 'discussion_unavailable' as const,
        field: 'not_linked',
        reason: 'no_account',
      })),
    );
    const r = await call(deps, 'hypha_list_chats');
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.messagesNotLinked.no_account);
  });

  it('passes a Messages context and maps a Spaces chat to its Hypha page', async () => {
    const spaceChat = {
      ...chats(),
      items: [
        {
          roomId: '!sig:matrix.example',
          kind: 'signal' as const,
          title: 'Need water',
          people: [],
          memberCount: 0,
          place: {
            context: 'spaces' as const,
            spaceSlug: 'alpha',
            spaceTitle: 'Alpha',
            ecosystemSlug: 'root',
            ecosystemTitle: 'Root',
            signalSlug: 'need-water',
            questSlug: null,
            proposalSlug: null,
            sectionKey: null,
            dealId: null,
            labelTitle: 'Need water',
            spaceId: 1,
            web3SpaceId: 101,
          },
        },
      ],
    };
    const listChats = vi.fn(async () => ({
      ok: true as const,
      data: spaceChat,
    }));
    const { deps } = { ...makeDeps({}, { listChats }) };
    const r = await call(deps, 'hypha_list_chats', { context: 'spaces' });
    expect(listChats).toHaveBeenCalledWith(
      { context: 'spaces', paging: { offset: 0, limit: 20 } },
      caller,
    );
    const item = (r.structuredContent as { items: Record<string, unknown>[] })
      .items[0];
    expect(item?.context).toBe('spaces');
    expect(item?.kind).toBe('signal');
    expect(item?.spaceSlug).toBe('alpha');
    expect(item?.url).toBe(
      'https://app.example/en/dho/alpha/coherence/signal/need-water',
    );
  });
});

describe('hypha_list_chat_messages', () => {
  const withRead = (
    listChatMessages: Mock = vi.fn(async () => ({
      ok: true as const,
      data: messages(),
    })),
  ) => ({ ...makeDeps({}, { listChatMessages }), listChatMessages });

  it('is listed after hypha_list_chats and is read-only', async () => {
    const { deps } = withRead();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'hypha_list_chat_messages',
    );
    await close();
    expect(names.indexOf('hypha_list_chat_messages')).toBe(
      names.indexOf('hypha_list_chats') + 1,
    );
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('passes since, lookbackHours and an opaque chatId, and sanitises text', async () => {
    const { deps, listChatMessages } = withRead();
    const r = await call(deps, 'hypha_list_chat_messages', {
      chatId: CHAT_ID,
      since: '2026-12-27T11:00:00.000Z',
      lookbackHours: 1,
      pageSize: 10,
    });
    expect(listChatMessages).toHaveBeenCalledWith(
      {
        roomId: ROOM,
        since: new Date('2026-12-27T11:00:00.000Z'),
        lookbackHours: 1,
        pageSize: 10,
      },
      caller,
    );
    const item = (r.structuredContent as { items: Record<string, unknown>[] })
      .items[0];
    expect(item?.chatId).toBe(CHAT_ID);
    expect(item?.messageId).toBe('$1');
    expect(item?.url).toContain('msg=');
    expect(item?.context).toBe('direct');
    expect(item?.spaceSlug).toBeNull();
    expect((item?.userText as { text: string }).text).toContain(
      '(link removed)',
    );
    expect(JSON.stringify(r.structuredContent)).not.toContain('sender');
    expect(JSON.stringify(r.structuredContent)).not.toContain('@planted');
  });

  it('passes a Messages context when chatId is omitted', async () => {
    const { deps, listChatMessages } = withRead();
    await call(deps, 'hypha_list_chat_messages', { context: 'network' });
    expect(listChatMessages).toHaveBeenCalledWith(
      { context: 'network', pageSize: 20 },
      caller,
    );
  });

  it('rejects a bad chatId and a bad cursor before calling the feature', async () => {
    const { deps, listChatMessages } = withRead();
    const badId = await call(deps, 'hypha_list_chat_messages', {
      chatId: 'not-a-chat',
    });
    expect(badId.isError).toBe(true);
    expect(badId.content[0]!.text).toBe(ERRORS.invalidChatId);
    const badCursor = await call(deps, 'hypha_list_chat_messages', {
      cursor: 'not-a-cursor',
    });
    expect(badCursor.isError).toBe(true);
    expect(badCursor.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(listChatMessages).not.toHaveBeenCalled();
  });

  it('passes a paging cursor decoded to the room', async () => {
    const { deps, listChatMessages } = withRead();
    const cursor = encodeChatMessagesCursor({
      sentAtMs: 1_700_000_000_000,
      messageId: '$1',
      chatId: CHAT_ID,
      sinceMs: 1_700_000_000_000 - 86_400_000,
      untilMs: 1_700_000_000_000,
      perRoom: 250,
    });
    await call(deps, 'hypha_list_chat_messages', { cursor });
    expect(listChatMessages).toHaveBeenCalledWith(
      {
        after: {
          sentAtMs: 1_700_000_000_000,
          messageId: '$1',
          roomId: ROOM,
          sinceMs: 1_700_000_000_000 - 86_400_000,
          untilMs: 1_700_000_000_000,
          perRoom: 250,
        },
        pageSize: 20,
      },
      caller,
    );
  });

  it('round-trips a maximum-size cursor that the previous 500 cap would reject', async () => {
    const roomId = `!${'a'.repeat(254)}`;
    const messageId = '$' + 'm'.repeat(254);
    const chatId = encodeChatId(roomId);
    const cursor = encodeChatMessagesCursor({
      sentAtMs: 1_700_000_000_000,
      messageId,
      chatId,
      sinceMs: 1_700_000_000_000 - 86_400_000,
      untilMs: 1_700_000_000_000,
      perRoom: 500,
    });
    expect(messageId).toHaveLength(255);
    expect(cursor.length).toBeGreaterThan(500);
    expect(cursor.length).toBeLessThanOrEqual(CHAT_MESSAGES_CURSOR_MAX);
    expect(decodeChatMessagesCursor(cursor)).toEqual({
      sentAtMs: 1_700_000_000_000,
      messageId,
      chatId,
      sinceMs: 1_700_000_000_000 - 86_400_000,
      untilMs: 1_700_000_000_000,
      perRoom: 500,
    });
    const { deps, listChatMessages } = withRead();
    const r = await call(deps, 'hypha_list_chat_messages', { cursor });
    expect(r.isError).toBeFalsy();
    expect(listChatMessages).toHaveBeenCalledWith(
      {
        after: {
          sentAtMs: 1_700_000_000_000,
          messageId,
          roomId,
          sinceMs: 1_700_000_000_000 - 86_400_000,
          untilMs: 1_700_000_000_000,
          perRoom: 500,
        },
        pageSize: 20,
      },
      caller,
    );
  });

  it('accepts a returned chatId and nextCursor for quote and control-character room ids', async () => {
    const cases = [
      { roomId: `!${'"'.repeat(254)}`, minChatId: 500, minCursor: 500 },
      {
        roomId: `!${'\u0001'.repeat(254)}`,
        minChatId: 2000,
        minCursor: 1200,
      },
    ];
    for (const { roomId, minChatId, minCursor } of cases) {
      const data = {
        ...messages(),
        items: [{ ...messages().items[0]!, roomId }],
        nextAfter: { ...messages().nextAfter!, roomId },
      };
      const listChatMessages = vi.fn(async () => ({
        ok: true as const,
        data,
      }));
      const { deps } = { ...makeDeps({}, { listChatMessages }) };
      const first = await call(deps, 'hypha_list_chat_messages');
      const content = first.structuredContent as {
        items: { chatId: string }[];
        nextCursor: string;
      };
      expect(content.items[0]?.chatId.length).toBeGreaterThan(minChatId);
      expect(content.items[0]?.chatId.length).toBeLessThanOrEqual(CHAT_ID_MAX);
      expect(content.nextCursor.length).toBeGreaterThan(minCursor);
      expect(content.nextCursor.length).toBeLessThanOrEqual(
        CHAT_MESSAGES_CURSOR_MAX,
      );
      const second = await call(deps, 'hypha_list_chat_messages', {
        chatId: content.items[0]!.chatId,
        cursor: content.nextCursor,
      });
      expect(second.isError).toBeFalsy();
      expect(listChatMessages).toHaveBeenLastCalledWith(
        {
          roomId,
          after: {
            sentAtMs: data.nextAfter.sentAtMs,
            messageId: data.nextAfter.messageId,
            roomId,
            sinceMs: data.nextAfter.sinceMs,
            untilMs: data.nextAfter.untilMs,
            perRoom: data.nextAfter.perRoom,
          },
          pageSize: 20,
        },
        caller,
      );
    }
  });

  it('maps an empty window and a disconnected session', async () => {
    const empty = withRead(
      vi.fn(async () => ({
        ok: false as const,
        code: 'invalid_input' as const,
        field: 'until',
      })),
    );
    const emptyR = await call(empty.deps, 'hypha_list_chat_messages');
    expect(emptyR.content[0]!.text).toBe(ERRORS.invalidTimeWindow);

    const unlinked = withRead(
      vi.fn(async () => ({
        ok: false as const,
        code: 'discussion_unavailable' as const,
        field: 'not_linked',
        reason: 'session_failed',
      })),
    );
    const unlinkedR = await call(unlinked.deps, 'hypha_list_chat_messages');
    expect(unlinkedR.content[0]!.text).toBe(
      ERRORS.messagesNotLinked.session_failed,
    );
  });
});
