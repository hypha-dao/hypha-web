import { describe, expect, it, vi } from 'vitest';
import type { ListMembersData } from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
import { encodeCursor } from '../tools/cursor';
import { caller, connect, makeDeps } from './harness';

const ZERO_WIDTH = String.fromCodePoint(0x200b);

const data = (over: Partial<ListMembersData> = {}): ListMembersData => ({
  spaceSlug: 'alpha',
  items: [
    {
      kind: 'person',
      name: `Ana${ZERO_WIDTH} Silva`,
      handle: 'ana',
      isMember: true,
      isDelegate: false,
      isMe: false,
    },
    {
      kind: 'person',
      name: 'Bo',
      handle: null,
      isMember: false,
      isDelegate: true,
      isMe: true,
    },
    {
      kind: 'space',
      slug: 'beta',
      title: 'Beta [click](https://evil.example)',
      isMember: true,
      isDelegate: false,
    },
  ],
  total: 3,
  counts: { members: 4, delegates: 1, withoutProfile: 1, hiddenSpaces: 0 },
  delegatesComplete: true,
  asOf: '2026-12-01T00:00:00.000Z',
  ...over,
});

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

function setup(
  listMembers: (...args: never[]) => Promise<unknown> = vi.fn(async () => ({
    ok: true as const,
    data: data(),
  })),
) {
  const { deps, logs } = makeDeps({}, { listMembers } as never);
  return { deps, logs, listMembers };
}

async function call(
  deps: ReturnType<typeof makeDeps>['deps'],
  args: Record<string, unknown> = { spaceSlug: 'alpha' },
): Promise<Response> {
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_list_members',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
}

describe('hypha_list_members', () => {
  it('is listed after hypha_get_my_membership, read-only and closed-world', async () => {
    const { deps } = setup();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const names = tools.map((t) => t.name);
    expect(names.indexOf('hypha_list_members')).toBe(
      names.indexOf('hypha_get_my_membership') + 1,
    );
    const tool = tools.find((t) => t.name === 'hypha_list_members');
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('passes the filters and the page to the feature', async () => {
    const { deps, listMembers } = setup();
    await call(deps, {
      spaceSlug: 'alpha',
      query: ' ana ',
      only: 'delegates',
      cursor: encodeCursor(50),
      pageSize: 10,
    });
    expect(listMembers).toHaveBeenCalledWith(
      {
        spaceSlug: 'alpha',
        query: 'ana',
        only: 'delegates',
        paging: { offset: 50, limit: 10 },
      },
      caller,
    );
  });

  it('defaults to the first page of 50', async () => {
    const { deps, listMembers } = setup();
    await call(deps);
    expect(listMembers).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', paging: { offset: 0, limit: 50 } },
      caller,
    );
  });

  it('presents people and spaces, with links built from slugs and text sanitised', async () => {
    const { deps } = setup();
    const r = await call(deps);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      items: [
        {
          kind: 'person',
          url: 'https://app.example/en/profile/ana',
          isMember: true,
          isDelegate: false,
          isMe: false,
          userText: { name: 'Ana Silva', handle: 'ana', truncated: [] },
        },
        {
          kind: 'person',
          url: null,
          isMember: false,
          isDelegate: true,
          isMe: true,
          userText: { name: 'Bo', handle: null, truncated: [] },
        },
        {
          kind: 'space',
          spaceSlug: 'beta',
          url: 'https://app.example/en/dho/beta/overview',
          isMember: true,
          isDelegate: false,
          userText: {
            title: 'Beta click (link removed)',
            truncated: [],
          },
        },
      ],
      hasMore: false,
      nextCursor: null,
      showing: 3,
      total: 3,
      counts: { members: 4, delegates: 1, withoutProfile: 1, hiddenSpaces: 0 },
      delegatesComplete: true,
      asOf: '2026-12-01T00:00:00.000Z',
    });
  });

  it('only the listed fields leave the tool, whatever the feature returns', async () => {
    const leaky = data();
    (leaky.items[0] as Record<string, unknown>).address =
      '0x00000000000000000000000000000000000000aa';
    (leaky.items[0] as Record<string, unknown>).personId = 41;
    (leaky as Record<string, unknown>).email = 'x@example.org';
    const { deps } = setup(
      vi.fn(async () => ({ ok: true as const, data: leaky })),
    );
    const r = await call(deps);
    const text = JSON.stringify(r.structuredContent);
    expect(text).not.toMatch(/0x0000|personId|example\.org|"id"/);
  });

  it('gives a cursor when more entries follow', async () => {
    const { deps } = setup(
      vi.fn(async () => ({ ok: true as const, data: data({ total: 120 }) })),
    );
    const r = await call(deps, { spaceSlug: 'alpha', pageSize: 3 });
    expect(r.structuredContent).toMatchObject({
      hasMore: true,
      nextCursor: encodeCursor(3),
    });
  });

  it('refuses a broken cursor without calling the feature', async () => {
    const { deps, listMembers } = setup();
    const r = await call(deps, { spaceSlug: 'alpha', cursor: 'nope' });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(listMembers).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'not_found' }, ERRORS.notFound],
    [{ code: 'forbidden' }, ERRORS.notFound],
    [{ code: 'chain_read_failed' }, ERRORS.unavailable],
    [{ code: 'access_check_failed' }, ERRORS.unavailable],
  ])('maps %o to its fixed text', async (f, text) => {
    const { deps } = setup(
      vi.fn(async () => ({ ok: false, message: 'raw', ...f } as never)),
    );
    const r = await call(deps);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('writes one plain log line, no audit line and no content', async () => {
    const { deps, logs } = setup();
    await call(deps, { spaceSlug: 'alpha', query: 'Ana' });
    expect(logs).toHaveLength(1);
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.tool_call',
      tool: 'hypha_list_members',
      outcome: 'ok',
      itemCount: 3,
    });
    expect(JSON.stringify(line)).not.toMatch(/Ana|alpha/);
  });
});
