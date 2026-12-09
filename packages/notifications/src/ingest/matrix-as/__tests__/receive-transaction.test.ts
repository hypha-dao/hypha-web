import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../dedupe', () => ({ claimProcessedEvent: vi.fn() }));
vi.mock('../resolve-room-to-space', () => ({ resolveRoomToSpace: vi.fn() }));
vi.mock('../resolve-direct-room', () => ({
  resolveDirectRecipient: vi.fn().mockResolvedValue(null),
}));

import { claimProcessedEvent } from '../dedupe';
import { resolveDirectRecipient } from '../resolve-direct-room';
import { resolveRoomToSpace } from '../resolve-room-to-space';
import { receiveTransaction } from '../receive-transaction';
import type { MatrixEvent, RoomSpaceContext } from '../types';

// Fixed timestamp, with `Date` pinned to it in each test: the ingest pipeline skips events older
// than `NOTIFICATION_MAX_EVENT_AGE` as stale, so a real clock could age the fixtures mid-run.
const EVENT_TS = new Date('2026-12-01T12:00:00.000Z').getTime();
const claimMock = vi.mocked(claimProcessedEvent);
const resolveMock = vi.mocked(resolveRoomToSpace);
const directMock = vi.mocked(resolveDirectRecipient);

const SPACE_CTX: RoomSpaceContext = {
  kind: 'space',
  spaceId: 7,
  spaceSlug: 'acme',
};

const db = {} as never;

function msg(overrides: Partial<MatrixEvent> = {}): MatrixEvent {
  return {
    type: 'm.room.message',
    event_id: '$e1',
    room_id: '!room:hs',
    sender: '@alice:hs',
    origin_server_ts: EVENT_TS,
    content: { msgtype: 'm.text', body: 'hi' },
    ...overrides,
  };
}

function run(
  events: MatrixEvent[],
  dispatch = vi.fn().mockResolvedValue(undefined),
  txnId = 'txn-1',
) {
  return receiveTransaction(
    { txnId, body: { events } },
    { db, dispatch, botUserIds: ['@hypha_bot:hs'] },
  ).then((result) => ({ result, dispatch }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(EVENT_TS);
  resolveMock.mockResolvedValue(SPACE_CTX);
  directMock.mockResolvedValue(null);
  claimMock.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('receiveTransaction', () => {
  it('dispatches a plain message as chat.message exactly once', async () => {
    const { result, dispatch } = await run([msg()]);

    expect(result).toMatchObject({ dispatched: 1, duplicates: 0, ignored: 0 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'chat.message',
        source: { kind: 'matrix', externalEventId: '$e1' },
        actor: { externalUserId: '@alice:hs' },
        context: SPACE_CTX,
        payload: expect.objectContaining({
          body: 'hi',
          mentionedMatrixUserIds: [],
          occurredAt: EVENT_TS,
        }),
      }),
    );
  });

  it('classifies a message with mentions for others as chat.mention', async () => {
    const { dispatch } = await run([
      msg({
        content: {
          msgtype: 'm.text',
          body: 'hey',
          ['m.mentions']: { user_ids: ['@bob:hs', '@alice:hs'] },
        },
      }),
    ]);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'chat.mention',
        payload: expect.objectContaining({
          // sender stripped out of the mention list
          mentionedMatrixUserIds: ['@bob:hs'],
        }),
      }),
    );
  });

  it('treats a self-mention-only message as chat.message', async () => {
    const { dispatch } = await run([
      msg({
        content: {
          msgtype: 'm.text',
          body: 'note to self',
          ['m.mentions']: { user_ids: ['@alice:hs'] },
        },
      }),
    ]);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'chat.message' }),
    );
  });

  it('ignores messages sent by a suppressed bot MXID (no claim, no dispatch)', async () => {
    const { result, dispatch } = await run([msg({ sender: '@hypha_bot:hs' })]);
    expect(result).toMatchObject({ dispatched: 0, ignored: 1 });
    expect(claimMock).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('ignores non-message events', async () => {
    const { result, dispatch } = await run([
      { ...msg(), type: 'm.room.member' },
      { ...msg(), type: 'm.reaction' },
    ]);
    expect(result).toMatchObject({ dispatched: 0, ignored: 2 });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('treats a private message as a mention of the other person', async () => {
    resolveMock.mockResolvedValue(null);
    directMock.mockResolvedValue('@bob:hs');
    const { result, dispatch } = await run([msg()]);

    expect(result).toMatchObject({ dispatched: 1, ignored: 0 });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'chat.mention',
        context: { kind: 'direct' },
        payload: expect.objectContaining({
          mentionedMatrixUserIds: ['@bob:hs'],
        }),
      }),
    );
  });

  it('keeps an explicit mention and still includes the private-message recipient', async () => {
    resolveMock.mockResolvedValue(null);
    directMock.mockResolvedValue('@bob:hs');
    const { dispatch } = await run([
      msg({
        content: {
          msgtype: 'm.text',
          body: 'hey',
          ['m.mentions']: { user_ids: ['@cara:hs'] },
        },
      }),
    ]);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'chat.mention',
        payload: expect.objectContaining({
          mentionedMatrixUserIds: ['@cara:hs', '@bob:hs'],
        }),
      }),
    );
  });

  it('records an unmapped room as processed but does not dispatch', async () => {
    resolveMock.mockResolvedValue(null);
    const { result, dispatch } = await run([msg()]);

    expect(result).toMatchObject({ dispatched: 0, ignored: 1 });
    expect(dispatch).not.toHaveBeenCalled();
    expect(claimMock).toHaveBeenCalledWith(
      expect.objectContaining({
        matrixEventId: '$e1',
        eventType: 'm.room.message#unmapped',
      }),
      db,
    );
  });

  it('treats a lost claim race as a duplicate — no dispatch', async () => {
    claimMock.mockResolvedValue(false);
    const { result, dispatch } = await run([msg()]);
    expect(result).toMatchObject({ dispatched: 0, duplicates: 1 });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('deduplicates the same event across two different txnIds', async () => {
    claimMock.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const dispatch = vi.fn().mockResolvedValue(undefined);

    const first = await receiveTransaction(
      { txnId: 'txn-A', body: { events: [msg()] } },
      { db, dispatch, botUserIds: [] },
    );
    const second = await receiveTransaction(
      { txnId: 'txn-B', body: { events: [msg()] } },
      { db, dispatch, botUserIds: [] },
    );

    expect(first.dispatched).toBe(1);
    expect(second).toMatchObject({ dispatched: 0, duplicates: 1 });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('propagates a durable-write failure (crash-before-ack → route returns 5xx)', async () => {
    claimMock.mockRejectedValue(new Error('db unavailable'));
    await expect(
      receiveTransaction(
        { txnId: 't', body: { events: [msg()] } },
        { db, dispatch: vi.fn(), botUserIds: [] },
      ),
    ).rejects.toThrow('db unavailable');
  });

  it('swallows a dispatch() failure (at-most-once) and still resolves', async () => {
    const dispatch = vi.fn().mockRejectedValue(new Error('dispatch boom'));
    const { result } = await run([msg()], dispatch);
    expect(result).toMatchObject({ dispatched: 0, dispatchFailures: 1 });
  });

  it('aggregates counts across a mixed batch', async () => {
    resolveMock.mockResolvedValue(SPACE_CTX);
    claimMock.mockImplementation(
      async (entry) => entry.matrixEventId !== '$dup',
    );

    const { result, dispatch } = await run([
      msg({ event_id: '$a' }), // dispatched
      msg({ event_id: '$dup' }), // claim returns false -> duplicate
      { ...msg({ event_id: '$b' }), type: 'm.room.member' }, // ignored (not a message)
      msg({ event_id: '$c', sender: '@hypha_bot:hs' }), // ignored (bot)
    ]);

    expect(result).toEqual({
      dispatched: 1,
      dispatchFailures: 0,
      duplicates: 1,
      ignored: 2,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});

describe('receiveTransaction: attention maps (#2864)', () => {
  const SIGNAL_CTX: RoomSpaceContext = {
    kind: 'signal',
    spaceId: 7,
    spaceSlug: 'acme',
    coherenceId: 9,
  };
  const runWith = (
    events: MatrixEvent[],
    onSignalRoomActivity = vi.fn().mockResolvedValue(undefined),
  ) =>
    receiveTransaction(
      { txnId: 'txn-a', body: { events } },
      {
        db,
        dispatch: vi.fn().mockResolvedValue(undefined),
        botUserIds: ['@hypha_bot:hs'],
        onSignalRoomActivity,
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      },
    ).then((result) => ({ result, onSignalRoomActivity }));
  const reaction = (overrides: Partial<MatrixEvent> = {}): MatrixEvent => ({
    type: 'm.reaction',
    event_id: '$r1',
    room_id: '!room:hs',
    sender: '@bob:hs',
    origin_server_ts: EVENT_TS,
    content: {
      'm.relates_to': { rel_type: 'm.annotation', event_id: '$e1', key: '👍' },
    },
    ...overrides,
  });

  it('a message in a signal room reports the sender and the people it mentions (m.mentions and ids in the body), the sender included when named, without the bots', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const { onSignalRoomActivity } = await runWith([
      msg({
        content: {
          msgtype: 'm.text',
          body: '@carol:hs and @alice:hs and @hypha_bot:hs, see this',
          'm.mentions': { user_ids: ['@bob:hs', '@alice:hs'] },
        },
      }),
    ]);
    expect(onSignalRoomActivity).toHaveBeenCalledTimes(1);
    expect(onSignalRoomActivity).toHaveBeenCalledWith({
      roomId: '!room:hs',
      eventId: '$e1',
      senderMxid: '@alice:hs',
      mentionedMatrixUserIds: ['@bob:hs', '@alice:hs', '@carol:hs'],
      occurredAt: EVENT_TS,
    });
  });

  it('the sender is reported as mentioned only when the message names them explicitly (#2873)', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const own = await runWith([
      msg({
        content: {
          msgtype: 'm.text',
          body: '@alice:hs',
          'm.mentions': { user_ids: ['@alice:hs'] },
        },
      }),
    ]);
    expect(
      own.onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual(['@alice:hs']);
    const byId = await runWith([
      msg({ content: { msgtype: 'm.text', body: 'for @alice:hs to answer' } }),
    ]);
    expect(
      byId.onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual(['@alice:hs']);
    const none = await runWith([
      msg({ content: { msgtype: 'm.text', body: 'no names here' } }),
    ]);
    expect(
      none.onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual([]);
  });

  it('the sender named only by m.mentions or a pill, or only inside the reply quote, is not reported as mentioned (a reply to their own message)', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const viaField = await runWith([
      msg({
        content: {
          msgtype: 'm.text',
          body: 'thanks',
          'm.mentions': { user_ids: ['@alice:hs'] },
        },
      }),
    ]);
    expect(
      viaField.onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual([]);
    const viaPill = await runWith([
      msg({
        content: {
          msgtype: 'm.text',
          body: 'thanks',
          format: 'org.matrix.custom.html',
          formatted_body:
            '<mx-reply><a href="https://matrix.to/#/@alice:hs">alice</a></mx-reply>thanks',
        },
      }),
    ]);
    expect(
      viaPill.onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual([]);
    const quoted = await runWith([
      msg({
        content: {
          msgtype: 'm.text',
          body: '> <@alice:hs> earlier\n\nthanks',
          'm.mentions': { user_ids: ['@alice:hs'] },
          'm.relates_to': { 'm.in_reply_to': { event_id: '$e0' } },
        },
      }),
    ]);
    expect(
      quoted.onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual([]);
  });

  it('a self-mention does not turn into a notification for the sender', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const { dispatch } = await run([
      msg({
        content: {
          msgtype: 'm.text',
          body: '@alice:hs',
          'm.mentions': { user_ids: ['@alice:hs'] },
        },
      }),
    ]);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0].payload.mentionedMatrixUserIds).toEqual(
      [],
    );
  });

  it('a reply counts its target through m.mentions, never the ids inside the quoted fallback', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const { onSignalRoomActivity } = await runWith([
      msg({
        sender: '@carol:hs',
        content: {
          msgtype: 'm.text',
          body: '> <@alice:hs> hey @bob:hs can you look?\n\nagreed',
          'm.mentions': { user_ids: ['@alice:hs'] },
          'm.relates_to': { 'm.in_reply_to': { event_id: '$e0' } },
        },
      }),
    ]);
    expect(
      onSignalRoomActivity.mock.calls[0]![0].mentionedMatrixUserIds,
    ).toEqual(['@alice:hs']);
  });

  it('a plain message in a signal room still reports the sender (it may answer a mention)', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const { onSignalRoomActivity } = await runWith([msg()]);
    expect(onSignalRoomActivity.mock.calls[0]![0]).toMatchObject({
      senderMxid: '@alice:hs',
      mentionedMatrixUserIds: [],
    });
  });

  it('not for a space room, nor for an event already processed (a replay never brings a mention back)', async () => {
    resolveMock.mockResolvedValue(SPACE_CTX);
    expect(
      (await runWith([msg()])).onSignalRoomActivity,
    ).not.toHaveBeenCalled();
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    claimMock.mockResolvedValue(false);
    expect(
      (await runWith([msg()])).onSignalRoomActivity,
    ).not.toHaveBeenCalled();
  });

  it('a failure of the attention update never fails the transaction nor stops the notification', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const { result } = await runWith(
      [msg()],
      vi.fn().mockRejectedValue(new Error('matrix down')),
    );
    expect(result.dispatched).toBe(1);
  });

  it('a reaction in a signal room is a response of its sender; it is neither recorded nor notified', async () => {
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    const { result, onSignalRoomActivity } = await runWith([reaction()]);
    expect(onSignalRoomActivity).toHaveBeenCalledWith({
      roomId: '!room:hs',
      eventId: '$r1',
      senderMxid: '@bob:hs',
      mentionedMatrixUserIds: [],
      occurredAt: EVENT_TS,
    });
    expect(claimMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ dispatched: 0, ignored: 1 });
  });

  it('reactions elsewhere, by a bot, or that are not annotations are left alone; a lookup failure is swallowed', async () => {
    resolveMock.mockResolvedValue(SPACE_CTX);
    expect(
      (await runWith([reaction()])).onSignalRoomActivity,
    ).not.toHaveBeenCalled();
    resolveMock.mockResolvedValue(SIGNAL_CTX);
    expect(
      (await runWith([reaction({ sender: '@hypha_bot:hs' })]))
        .onSignalRoomActivity,
    ).not.toHaveBeenCalled();
    expect(
      (
        await runWith([
          reaction({
            content: { 'm.relates_to': { rel_type: 'm.reference' } },
          }),
        ])
      ).onSignalRoomActivity,
    ).not.toHaveBeenCalled();
    resolveMock.mockRejectedValue(new Error('db'));
    await expect(runWith([reaction()])).resolves.toMatchObject({
      result: { ignored: 1 },
    });
  });

  it('without the hook, a reaction does not even look the room up', async () => {
    await run([reaction()]);
    expect(resolveMock).not.toHaveBeenCalled();
  });
});
