import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  CommentedSignal,
  SignalDiscussion,
} from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
import { decodeMessageCursor, encodeMessageCursor } from '../tools/cursor';
import { caller, connect, makeDeps } from './harness';

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

async function call(
  deps: ReturnType<typeof makeDeps>['deps'],
  name: string,
  input: Record<string, unknown>,
): Promise<Response> {
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({ name, arguments: input })) as Response;
  } finally {
    await close();
  }
}

const refs = { spaceSlug: 'alpha', signalSlug: 'coh-1' };
const URL_OF_SIGNAL = 'https://app.example/en/dho/alpha/coherence/signal/coh-1';

const discussion = (): SignalDiscussion =>
  ({
    ...refs,
    archived: false,
    hasDiscussion: true,
    participant: false,
    items: [
      {
        id: '$2',
        authorName: 'Ana <b>Example</b>',
        authorKind: 'person',
        isMine: false,
        sentAt: new Date('2026-11-30T10:00:00Z'),
        edited: true,
        replyTo: '$1',
        text: 'See [this](https://evil.example/x) and https://evil.example/y',
        attachments: { image: 1, video: 0, audio: 0, file: 0 },
        // Planted: a field the tool does not list must never reach a client.
        sender: '@planted:matrix.example',
      },
    ],
    nextAfter: '$2',
    truncated: false,
    asOf: '2026-11-30T10:00:00.000Z',
  } as never);

describe('hypha_get_signal_discussion', () => {
  const withRead = (
    getSignalDiscussion: Mock = vi.fn(async () => ({
      ok: true as const,
      data: discussion(),
    })),
  ) => ({ ...makeDeps({}, { getSignalDiscussion }), getSignalDiscussion });
  const read = (
    deps: ReturnType<typeof makeDeps>['deps'],
    input: Record<string, unknown> = {},
  ) => call(deps, 'hypha_get_signal_discussion', { ...refs, ...input });

  it('is a read tool, offered while writes are off', async () => {
    const { deps } = withRead();
    const { client, close } = await connect(deps);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'hypha_get_signal_discussion',
    );
    await close();
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns sanitised text, the signal link and only the listed fields', async () => {
    const { deps, getSignalDiscussion, logs } = withRead();
    const r = await read(deps);
    expect(getSignalDiscussion).toHaveBeenCalledWith(
      { ...refs, pageSize: 20 },
      caller,
    );
    expect(r.structuredContent).toEqual({
      ...refs,
      url: URL_OF_SIGNAL,
      archived: false,
      hasDiscussion: true,
      participant: false,
      items: [
        {
          messageId: '$2',
          authorKind: 'person',
          isMine: false,
          sentAt: '2026-11-30T10:00:00.000Z',
          edited: true,
          replyTo: '$1',
          attachments: { image: 1, video: 0, audio: 0, file: 0 },
          userText: {
            authorName: expect.stringContaining('Ana'),
            text: 'See this (link removed) and (link removed)',
            truncated: [],
          },
        },
      ],
      nextCursor: encodeMessageCursor('$2'),
      truncated: false,
      asOf: '2026-11-30T10:00:00.000Z',
    });
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/planted|evil\.example|<b>/);
    const line = JSON.stringify(buildToolLogLine(logs[0]!));
    expect(JSON.parse(line)).toMatchObject({
      event: 'mcp.tool_call',
      outcome: 'ok',
      itemCount: 1,
    });
    expect(line).not.toMatch(/Ana|coh-1|alpha/);
  });

  it('passes the cursor on as the last message seen; a bad one is refused', async () => {
    const { deps, getSignalDiscussion } = withRead();
    await read(deps, { cursor: encodeMessageCursor('$9'), pageSize: 5 });
    expect(getSignalDiscussion).toHaveBeenLastCalledWith(
      { ...refs, after: '$9', pageSize: 5 },
      caller,
    );
    getSignalDiscussion.mockClear();
    const r = await read(deps, { cursor: 'nonsense' });
    expect(r.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(getSignalDiscussion).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'invalid_input', field: 'cursor' }, ERRORS.invalidCursor],
    [{ code: 'not_found' }, ERRORS.notFound],
    [{ code: 'access_check_failed' }, ERRORS.unavailable],
    [
      { code: 'discussion_unavailable', field: 'members_only' },
      ERRORS.discussion.members_only,
    ],
    [
      { code: 'discussion_unavailable', field: 'removed' },
      ERRORS.discussion.removed,
    ],
    // An unknown reason never becomes raw text.
    [
      { code: 'discussion_unavailable', field: 'toString' },
      ERRORS.discussion.room,
    ],
  ])('%o has its own text', async (f, text) => {
    const { deps } = withRead(
      vi.fn(async () => ({ ok: false, message: 'raw', ...f })),
    );
    const r = await read(deps);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });
});

describe('hypha_comment_signal', () => {
  const sent = (over: Partial<CommentedSignal> = {}): CommentedSignal => ({
    ...refs,
    spaceId: 5,
    signalId: 101,
    messageId: '$sent',
    duplicate: false,
    joined: true,
    started: false,
    ...over,
  });
  const withComment = (
    commentSignal: Mock = vi.fn(async () => ({
      ok: true as const,
      data: sent(),
    })),
    over: Parameters<typeof makeDeps>[0] = {},
  ) => ({
    ...makeDeps({ writesEnabled: true, ...over }, { commentSignal }),
    commentSignal,
  });
  const comment = (
    deps: ReturnType<typeof makeDeps>['deps'],
    input: Record<string, unknown> = {},
  ) =>
    call(deps, 'hypha_comment_signal', {
      ...refs,
      text: 'Secret words',
      ...input,
    });

  it('is not listed while writes are off', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    expect(names).not.toContain('hypha_comment_signal');
  });

  it('is listed last of the signal writes, as a non-idempotent, non-destructive, closed-world write', async () => {
    const { deps } = withComment();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const signalWrites = tools.filter(
      (t) =>
        t.annotations?.readOnlyHint === false && t.name.includes('_signal'),
    );
    expect(signalWrites.at(-1)?.name).toBe('hypha_comment_signal');
    expect(signalWrites.at(-1)?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });
  });

  it('sends the text as given and returns no internal id; the audit line has ids only', async () => {
    const { deps, commentSignal, logs } = withComment();
    const r = await comment(deps, { replyTo: '$1' });
    expect(commentSignal).toHaveBeenCalledWith(
      { ...refs, text: 'Secret words', replyTo: '$1' },
      caller,
    );
    expect(r.structuredContent).toEqual({
      ...refs,
      url: URL_OF_SIGNAL,
      messageId: '$sent',
      duplicate: false,
      joined: true,
      started: false,
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_comment_signal',
      outcome: 'ok',
      action: 'comment',
      personId: 1,
      spaceId: 5,
      signalId: 101,
      duplicate: false,
    });
    expect(JSON.stringify(line)).not.toMatch(/Secret|\$sent|\$1/);
  });

  it('passes mention on and returns who was mentioned and who not, by name; the audit line has counts only (#2873)', async () => {
    const { deps, commentSignal, logs } = withComment(
      vi.fn(async () => ({
        ok: true as const,
        data: sent({
          mention: {
            mentioned: ['Anna Lopez'],
            notMentioned: [{ name: 'Bob Ray', reason: 'not_added' }],
          },
        }),
      })),
    );
    const r = await comment(deps, { mention: ['anna', 'bob'] });
    expect(commentSignal).toHaveBeenCalledWith(
      { ...refs, text: 'Secret words', mention: ['anna', 'bob'] },
      caller,
    );
    expect(r.structuredContent).toMatchObject({
      mentioned: ['Anna Lopez'],
      notMentioned: [{ name: 'Bob Ray', reason: 'not_added' }],
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({ mentioned: 1, notMentioned: 1 });
    expect(JSON.stringify(line)).not.toMatch(/Anna|Bob|anna|bob/);
  });

  it('accepts any handle a profile slug can be, but not spaces or control characters', async () => {
    const { deps, commentSignal } = withComment();
    const ok = await comment(deps, { mention: ['élise', 'иван', '李雷'] });
    expect(ok.isError).toBeFalsy();
    expect(commentSignal.mock.calls[0]![0]).toMatchObject({
      mention: ['élise', 'иван', '李雷'],
    });
    for (const bad of ['a b', 'a\u0000b', '\n']) {
      const refused = await comment(deps, { mention: [bad] });
      expect(refused.isError).toBe(true);
      expect(refused.content[0]!.text).toContain(ERRORS.mentionHandle);
    }
    expect(commentSignal).toHaveBeenCalledTimes(1);
  });

  it('refuses more than 10 handles before the feature, and a missing member with the fixed text', async () => {
    const { deps, commentSignal } = withComment();
    const eleven = Array.from({ length: 11 }, (_, i) => `p${i}`);
    expect((await comment(deps, { mention: eleven })).isError).toBe(true);
    expect(commentSignal).not.toHaveBeenCalled();
    const refused = withComment(
      vi.fn(async () => ({
        ok: false as const,
        code: 'invalid_input' as const,
        message: 'x',
        field: 'mention',
      })),
    );
    const r = await comment(refused.deps, { mention: ['nobody'] });
    expect(r.content[0]!.text).toBe(ERRORS.invalidMention);
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.writeNotAllowed],
    [{ code: 'archived' }, ERRORS.commentArchived],
    [{ code: 'invalid_input', field: 'replyTo' }, ERRORS.invalidReply],
    [
      { code: 'rate_limited', retryAfterSeconds: 9 },
      `${ERRORS.commentRateLimited} Try again in 9 seconds.`,
    ],
    [
      { code: 'discussion_unavailable', field: 'not_started' },
      ERRORS.discussion.not_started,
    ],
    // A chat that is not connected reads by cause: only some are the person's to fix.
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'no_account',
      },
      ERRORS.notLinked.no_account,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'session_failed',
      },
      ERRORS.notLinked.session_failed,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'wrong_environment',
      },
      ERRORS.notLinked.no_account,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'environment_unknown',
      },
      ERRORS.notLinked.unmatched,
    ],
    // Opening Hypha does not repair these two (#2860): the text must not say it does.
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'token_unreadable',
      },
      ERRORS.notLinked.unmatched,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'identity_mismatch',
      },
      ERRORS.notLinked.unmatched,
    ],
    [
      { code: 'discussion_unavailable', field: 'not_linked' },
      ERRORS.notLinked.no_account,
    ],
    [
      { code: 'discussion_unavailable', field: 'not_joined' },
      ERRORS.discussion.not_joined,
    ],
    [
      { code: 'discussion_unavailable', field: 'removed' },
      ERRORS.discussion.removed,
    ],
    [{ code: 'discussion_unavailable', field: 'room' }, ERRORS.discussion.room],
    [
      { code: 'discussion_unavailable', field: 'send_refused' },
      ERRORS.discussion.send_refused,
    ],
    [
      { code: 'discussion_unavailable', field: 'send_unknown' },
      ERRORS.discussion.send_unknown,
    ],
  ])('%o has its own text', async (f, text) => {
    const { deps, logs } = withComment(
      vi.fn(async () => ({ ok: false, message: 'raw', ...f })),
    );
    const r = await comment(deps);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
    expect(logs[0]).toMatchObject({ outcome: f.code, write: { personId: 1 } });
  });

  it("the write line names the channel the person's local id belongs to", async () => {
    const { deps, logs } = withComment(
      vi.fn(async () => ({
        ok: false as const,
        code: 'discussion_unavailable' as const,
        field: 'room',
        message: 'raw',
      })),
    );
    const channelId = '11111111-1111-4111-8111-111111111111';
    if (deps.access.kind === 'caller') deps.access.channel = { id: channelId };
    await comment(deps);
    expect(logs[0]).toMatchObject({ write: { channelId, personId: 1 } });
    // The emitted line keeps it; text that is not a channel id is dropped.
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      channelId,
      personId: 1,
    });
    expect(
      buildToolLogLine({
        ...logs[0]!,
        write: { ...logs[0]!.write, channelId: 'free text' } as never,
      }),
    ).not.toHaveProperty('channelId');
  });

  it('the text for a cause Hypha cannot repair does not send the user to Hypha', () => {
    expect(ERRORS.notLinked.unmatched).not.toMatch(/open (this|the)/i);
    expect(ERRORS.notLinked.unmatched).toMatch(/Hypha team/);
  });

  it('a refused comment says why in its audit line: a fixed word, never an id', async () => {
    const { deps, logs } = withComment(
      vi.fn(async () => ({
        ok: false,
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'wrong_environment',
      })),
    );
    await comment(deps);
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      outcome: 'discussion_unavailable',
      action: 'comment',
      reason: 'wrong_environment',
    });
  });

  it('an unknown reason is dropped from the audit line', async () => {
    const { deps, logs } = withComment(
      vi.fn(async () => ({
        ok: false,
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: '@someone:matrix.example',
      })),
    );
    await comment(deps);
    expect(JSON.stringify(buildToolLogLine(logs[0]!))).not.toMatch(/someone/);
  });

  it('a failed comment that started the discussion says so in its audit line only', async () => {
    const { deps, logs } = withComment(
      vi.fn(async () => ({
        ok: false,
        code: 'discussion_unavailable',
        field: 'not_joined',
        startedDiscussion: { spaceId: 5, signalId: 101 },
      })),
    );
    const r = await comment(deps);
    expect(r.content[0]!.text).toBe(ERRORS.discussion.not_joined);
    expect(JSON.stringify(r)).not.toMatch(/startedDiscussion|101/);
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      outcome: 'discussion_unavailable',
      action: 'comment',
      personId: 1,
      spaceId: 5,
      signalId: 101,
      discussionStarted: true,
    });
  });

  it('a call past the deadline says the outcome is unknown and how to check', async () => {
    const { deps } = withComment(
      vi.fn(() => new Promise(() => undefined)),
      { deadlineMs: 5 },
    );
    const r = await comment(deps);
    expect(r.content[0]!.text).toBe(ERRORS.discussion.send_unknown);
  });

  it.each([
    { text: '  ' },
    { text: 'x'.repeat(4001) },
    { mentions: ['@someone'] },
  ])('refuses %o before the feature', async (input) => {
    const { deps, commentSignal } = withComment();
    const r = await comment(deps, input);
    expect(r.isError).toBe(true);
    expect(commentSignal).not.toHaveBeenCalled();
  });
});

describe('the discussion cursor', () => {
  it('round-trips, and refuses anything else', () => {
    expect(decodeMessageCursor(encodeMessageCursor('$a'))).toBe('$a');
    expect(decodeMessageCursor(undefined)).toBeUndefined();
    const raw = (v: unknown) =>
      Buffer.from(JSON.stringify(v)).toString('base64url');
    for (const bad of [
      'x',
      raw({ o: 5 }),
      raw({ m: 5 }),
      raw({ m: '' }),
      raw(null),
      raw({ m: 'x'.repeat(256) }),
    ]) {
      expect(decodeMessageCursor(bad)).toBeNull();
    }
  });
});
