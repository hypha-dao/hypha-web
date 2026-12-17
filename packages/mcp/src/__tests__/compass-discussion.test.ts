import { describe, expect, it, vi, type Mock } from 'vitest';
import type { CompassSectionDiscussion } from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
import { encodeMessageCursor } from '../tools/cursor';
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

const refs = { spaceSlug: 'alpha', sectionKey: 'mission' };
const URL_OF_SECTION =
  'https://app.example/en/dho/alpha/compass?section=mission';

const discussion = (
  over: Partial<CompassSectionDiscussion> = {},
): CompassSectionDiscussion =>
  ({
    ...refs,
    removed: false,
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
        sender: '@planted:matrix.example',
      },
    ],
    nextAfter: '$2',
    truncated: false,
    asOf: '2026-11-30T10:00:00.000Z',
    ...over,
  } as never);

describe('hypha_get_compass_section_discussion', () => {
  const withRead = (
    getCompassSectionDiscussion: Mock = vi.fn(async () => ({
      ok: true as const,
      data: discussion(),
    })),
  ) => ({
    ...makeDeps({}, { getCompassSectionDiscussion }),
    getCompassSectionDiscussion,
  });
  const read = (
    deps: ReturnType<typeof makeDeps>['deps'],
    input: Record<string, unknown> = {},
  ) =>
    call(deps, 'hypha_get_compass_section_discussion', { ...refs, ...input });

  it('is a read tool, offered while writes are off', async () => {
    const { deps } = withRead();
    const { client, close } = await connect(deps);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'hypha_get_compass_section_discussion',
    );
    await close();
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns sanitised text, the Compass section link and only the listed fields', async () => {
    const { deps, getCompassSectionDiscussion, logs } = withRead();
    const r = await read(deps);
    expect(getCompassSectionDiscussion).toHaveBeenCalledWith(
      { ...refs, pageSize: 20 },
      caller,
    );
    expect(r.structuredContent).toEqual({
      ...refs,
      url: URL_OF_SECTION,
      removed: false,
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
    expect(text).not.toMatch(/planted|evil\.example|<b>|chatRoomId|matrix/);
    const line = JSON.stringify(buildToolLogLine(logs[0]!));
    expect(JSON.parse(line)).toMatchObject({
      event: 'mcp.tool_call',
      outcome: 'ok',
      itemCount: 1,
    });
    expect(line).not.toMatch(/Ana|mission|alpha/);
  });

  it('an empty discussion when no room exists yet', async () => {
    const { deps } = withRead(
      vi.fn(async () => ({
        ok: true as const,
        data: discussion({
          hasDiscussion: false,
          items: [],
          nextAfter: null,
        }),
      })),
    );
    const r = await read(deps);
    expect(r.structuredContent).toMatchObject({
      hasDiscussion: false,
      items: [],
      nextCursor: null,
    });
  });

  it('passes the cursor on as the last message seen; a bad one is refused', async () => {
    const { deps, getCompassSectionDiscussion } = withRead();
    await read(deps, { cursor: encodeMessageCursor('$9'), pageSize: 5 });
    expect(getCompassSectionDiscussion).toHaveBeenLastCalledWith(
      { ...refs, after: '$9', pageSize: 5 },
      caller,
    );
    getCompassSectionDiscussion.mockClear();
    const r = await read(deps, { cursor: 'nonsense' });
    expect(r.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(getCompassSectionDiscussion).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'invalid_input', field: 'cursor' }, ERRORS.invalidCursor],
    [{ code: 'not_found' }, ERRORS.notFound],
    [{ code: 'access_check_failed' }, ERRORS.unavailable],
    [
      { code: 'discussion_unavailable', field: 'members_only' },
      ERRORS.compassDiscussion.members_only,
    ],
    [
      { code: 'discussion_unavailable', field: 'removed' },
      ERRORS.compassDiscussion.removed,
    ],
    [
      { code: 'discussion_unavailable', field: 'toString' },
      ERRORS.compassDiscussion.room,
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
