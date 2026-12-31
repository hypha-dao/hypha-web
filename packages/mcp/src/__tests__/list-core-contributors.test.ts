import { describe, expect, it, vi } from 'vitest';
import type {
  ListCoreContributorsData,
  ListCoreContributorUpdatesData,
} from '@hypha-platform/core/server';
import { ERRORS } from '../descriptions';
import { encodeCursor } from '../tools/cursor';
import { connect, makeDeps } from './harness';

const ZERO_WIDTH = String.fromCodePoint(0x200b);

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

async function call(
  deps: ReturnType<typeof makeDeps>['deps'],
  name: string,
  args: Record<string, unknown>,
): Promise<Response> {
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({ name, arguments: args })) as Response;
  } finally {
    await close();
  }
}

const listData = (
  over: Partial<ListCoreContributorsData> = {},
): ListCoreContributorsData => ({
  spaceSlug: 'alpha',
  items: [
    {
      handle: 'ada',
      name: `Ada${ZERO_WIDTH} Lovelace`,
      isMe: true,
      roles: [{ title: 'Core Engineer', status: 'active' }],
    },
    {
      handle: 'bob',
      name: 'Bob Stone',
      isMe: false,
      roles: [{ title: 'Steward', status: 'expired' }],
    },
  ],
  asOf: '2026-12-28T00:00:00.000Z',
  ...over,
});

const updatesData = (
  over: Partial<ListCoreContributorUpdatesData> = {},
): ListCoreContributorUpdatesData => ({
  spaceSlug: 'alpha',
  handle: 'ada',
  name: 'Ada Lovelace',
  items: [
    {
      createdAt: '2026-12-28T10:00:00.000Z',
      text: 'Shipped the payouts table.',
      links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
      origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
    },
  ],
  total: 1,
  asOf: '2026-12-28T12:00:00.000Z',
  ...over,
});

describe('hypha_list_core_contributors', () => {
  it('is listed as read-only after the Pipeline tools', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const names = tools.map((t) => t.name);
    expect(names.indexOf('hypha_get_deal')).toBeLessThan(
      names.indexOf('hypha_list_core_contributors'),
    );
    const tool = tools.find((t) => t.name === 'hypha_list_core_contributors');
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns people by handle, never person ids, with isMe and a page url', async () => {
    const listCoreContributors = vi.fn(async () => ({
      ok: true as const,
      data: listData(),
    }));
    const { deps } = makeDeps({}, { listCoreContributors });
    const r = await call(deps, 'hypha_list_core_contributors', {
      spaceSlug: 'alpha',
      query: 'ada',
    });
    expect(r.isError).toBeFalsy();
    expect(listCoreContributors).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', query: 'ada' },
      expect.anything(),
    );
    expect(r.structuredContent).toMatchObject({
      spaceSlug: 'alpha',
      showing: 2,
      items: [
        {
          handle: 'ada',
          isMe: true,
          url: 'https://app.example/en/dho/alpha/core-contributors/person/ada',
        },
        {
          handle: 'bob',
          isMe: false,
          url: 'https://app.example/en/dho/alpha/core-contributors/person/bob',
        },
      ],
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(/"id":\s*[0-9]/);
  });

  it('forwards optional status and omits it when unset', async () => {
    const listCoreContributors = vi.fn(async () => ({
      ok: true as const,
      data: listData(),
    }));
    const { deps } = makeDeps({}, { listCoreContributors });
    await call(deps, 'hypha_list_core_contributors', {
      spaceSlug: 'alpha',
      status: 'past',
    });
    expect(listCoreContributors).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', status: 'past' },
      expect.anything(),
    );
    await call(deps, 'hypha_list_core_contributors', { spaceSlug: 'alpha' });
    expect(listCoreContributors).toHaveBeenLastCalledWith(
      { spaceSlug: 'alpha' },
      expect.anything(),
    );
  });

  it('maps a hidden space to not found', async () => {
    const { deps } = makeDeps(
      {},
      {
        listCoreContributors: vi.fn(async () => ({
          ok: false as const,
          code: 'not_found' as const,
          message: 'Space not found',
        })),
      },
    );
    const r = await call(deps, 'hypha_list_core_contributors', {
      spaceSlug: 'alpha',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});

describe('hypha_list_core_contributor_updates', () => {
  it('is listed as read-only after the people list', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const names = tools.map((t) => t.name);
    expect(names.indexOf('hypha_list_core_contributors')).toBeLessThan(
      names.indexOf('hypha_list_core_contributor_updates'),
    );
    const tool = tools.find(
      (t) => t.name === 'hypha_list_core_contributor_updates',
    );
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns activity for a handle, with a time window and the page url', async () => {
    const listCoreContributorUpdates = vi.fn(async () => ({
      ok: true as const,
      data: updatesData(),
    }));
    const { deps } = makeDeps({}, { listCoreContributorUpdates });
    const r = await call(deps, 'hypha_list_core_contributor_updates', {
      spaceSlug: 'alpha',
      handle: 'ada',
      since: '2026-12-21T00:00:00.000Z',
      until: '2026-12-28T00:00:00.000Z',
    });
    expect(r.isError).toBeFalsy();
    expect(listCoreContributorUpdates).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        handle: 'ada',
        since: new Date('2026-12-21T00:00:00.000Z'),
        until: new Date('2026-12-28T00:00:00.000Z'),
        paging: { offset: 0, limit: 20 },
      }),
      expect.anything(),
    );
    expect(r.structuredContent).toMatchObject({
      spaceSlug: 'alpha',
      handle: 'ada',
      url: 'https://app.example/en/dho/alpha/core-contributors/person/ada',
      hasMore: false,
      nextCursor: null,
      showing: 1,
      total: 1,
      items: [
        {
          createdAt: '2026-12-28T10:00:00.000Z',
          origin: { kind: 'mcp_client' },
        },
      ],
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(/"id":\s*[0-9]/);
  });

  it('pages with a cursor', async () => {
    const listCoreContributorUpdates = vi.fn(async () => ({
      ok: true as const,
      data: updatesData({ total: 41 }),
    }));
    const { deps } = makeDeps({}, { listCoreContributorUpdates });
    const r = await call(deps, 'hypha_list_core_contributor_updates', {
      spaceSlug: 'alpha',
      handle: 'ada',
      cursor: encodeCursor(20),
      pageSize: 20,
    });
    expect(listCoreContributorUpdates).toHaveBeenCalledWith(
      expect.objectContaining({
        paging: { offset: 20, limit: 20 },
      }),
      expect.anything(),
    );
    expect(r.structuredContent).toMatchObject({
      hasMore: true,
      nextCursor: encodeCursor(40),
    });
  });

  it('maps a missing person to not found', async () => {
    const { deps } = makeDeps(
      {},
      {
        listCoreContributorUpdates: vi.fn(async () => ({
          ok: false as const,
          code: 'not_found' as const,
          message: 'Core contributor not found',
        })),
      },
    );
    const r = await call(deps, 'hypha_list_core_contributor_updates', {
      spaceSlug: 'alpha',
      handle: 'ada',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});
