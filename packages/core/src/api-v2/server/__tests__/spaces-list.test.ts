import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The space list across channels (#2785) when something fails or there are many channels. The list
 * on real databases is `shared-space-list.db.integration.test.ts`.
 */
vi.mock('server-only', () => ({}));

const fakes = vi.hoisted(() => ({
  listSpaces: vi.fn(),
  findSharingChannels: vi.fn(),
  rows: vi.fn(),
  existing: vi.fn(),
  owned: vi.fn(),
  levels: vi.fn(),
  governance: vi.fn(),
  documents: vi.fn(),
}));
vi.mock('../../../features/list-spaces', () => ({
  listSpaces: fakes.listSpaces,
}));
vi.mock('../../../access/shared-sources', () => ({
  findSharingChannels: fakes.findSharingChannels,
}));
vi.mock('../../../data-access/spaces', () => ({
  listSharedSourceSpaces: fakes.rows,
  findExistingSlugs: fakes.existing,
}));
vi.mock('../../../data-access/space-index', () => ({
  findOwnedSlugs: fakes.owned,
}));
vi.mock('../../../access/space-read-gate', () => ({}));
vi.mock('../../../access/viewer-access', () => ({
  filterSpacesForViewer: fakes.levels,
}));
vi.mock('../../../access/chain-reads', () => ({
  readChainClock: async () => ({ asOf: 'now', asOfBlock: 1 }),
  readSpaceGovernanceBatch: fakes.governance,
  readAcceptedCountBatch: fakes.documents,
}));

import { SOURCE_TIMEOUT_MS } from '../../../features/list-shared-spaces';
import {
  buildSpacesListV2,
  SHARING_CHANNELS_PER_PAGE,
  type SpacesListQuery,
} from '../spaces-list';

type Row = { slug: string; title: string; web3SpaceId: number };
const spaces = (channel: string, count: number): Row[] =>
  Array.from({ length: count }, (_, index) => ({
    slug: `${channel}-${String(index).padStart(3, '0')}`,
    title: 'Same',
    web3SpaceId: index + 1,
  }));

/** Channels `c0`, `c1`, … with their rows. */
let source: Record<string, Row[]>;
const opened: string[] = [];
const share = (channels: Record<string, Row[]>) => {
  source = channels;
  fakes.findSharingChannels.mockResolvedValue({
    own: { slug: 'own', name: 'Own' },
    sharing: Object.keys(channels).map((slug) => ({
      channel: { slug, name: slug },
      open: async () => {
        opened.push(slug);
        return { channelId: slug, actor: { kind: 'visitor' } };
      },
    })),
  });
};
const list = (query: SpacesListQuery = {}) =>
  buildSpacesListV2(
    { channels: 'all', pageSize: 100, ...query },
    { kind: 'guest' },
    'own-id',
  );
const page = async (query?: SpacesListQuery) => {
  const result = await list(query);
  if (!result.ok) throw new Error(result.code);
  return result.body;
};

beforeEach(() => {
  opened.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  fakes.listSpaces.mockResolvedValue({
    ok: true,
    data: { items: [{ slug: 'mine', title: 'Mine' }], hasMore: false },
  });
  fakes.rows.mockImplementation(
    async ({ channelId }: { channelId: string }) => source[channelId],
  );
  fakes.existing.mockResolvedValue(new Set());
  fakes.governance.mockResolvedValue(new Map());
  fakes.documents.mockResolvedValue(new Map());
  fakes.owned.mockImplementation(
    async (channelId: string) =>
      new Map(source[channelId]!.map((row) => [row.slug, row.web3SpaceId])),
  );
  fakes.levels.mockImplementation(async (rows: Row[]) => ({
    visible: rows,
    levels: new Map(
      rows.map((row) => [row.web3SpaceId, { discoverability: 0, access: 0 }]),
    ),
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('many sharing channels', () => {
  it('one page reads a few of them, and the next pages the others', async () => {
    const count = SHARING_CHANNELS_PER_PAGE * 2 + 1;
    share(
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`c${i}`, spaces(`c${i}`, 1)]),
      ),
    );
    const slugs: string[] = [];
    let cursor: string | undefined;
    do {
      opened.length = 0;
      const body = await page({ cursor });
      expect(opened.length).toBeLessThanOrEqual(SHARING_CHANNELS_PER_PAGE);
      expect(body.unavailableChannels).toEqual([]);
      slugs.push(...body.data.map(({ slug }) => slug));
      cursor = body.pagination.nextCursor ?? undefined;
    } while (cursor);
    expect(slugs).toEqual([
      'mine',
      ...Array.from({ length: count }, (_, i) => `c${i}-000`),
    ]);
  });
});

it('chosen spaces only: the shares are not looked at', async () => {
  share({ c0: spaces('c0', 1) });
  await page({ chosen: true });
  expect(fakes.findSharingChannels).toHaveBeenLastCalledWith(
    expect.anything(),
    { ownOnly: true },
  );
});

describe('what takes long', () => {
  const after = <T>(ms: number, value: T) =>
    new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
  /** The page, while time passes. */
  const slowPage = async (query?: SpacesListQuery) => {
    const result = page(query);
    await vi.advanceTimersByTimeAsync(60_000);
    return result;
  };
  /** Every 100 spaces take 3 s to check, and only `listed` may be listed. */
  const slowChecks = (listed: string[]) =>
    fakes.levels.mockImplementation((rows: Row[]) =>
      after(3_000, {
        visible: rows.filter(({ slug }) => listed.includes(slug)),
        levels: new Map(
          rows.map((row) => [
            row.web3SpaceId,
            { discoverability: 0, access: 0 },
          ]),
        ),
      }),
    );

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('a long list goes on in the next page, and nothing is lost', async () => {
    share({ c0: spaces('c0', 250), c1: spaces('c1', 1) });
    slowChecks(['c0-010', 'c0-150', 'c0-240', 'c1-000']);
    const first = await slowPage();
    expect(first.data.map(({ slug }) => slug)).toEqual([
      'mine',
      'c0-010',
      'c0-150',
    ]);
    // The cursor names the last listed space, not the last one that was checked.
    const cursor = first.pagination.nextCursor!;
    const inside = Buffer.from(cursor, 'base64url').toString();
    expect(inside).toContain('c0-150');
    expect(inside).not.toContain('c0-199');
    const second = await slowPage({ cursor });
    expect(second.data.map(({ slug }) => slug)).toEqual(['c0-240', 'c1-000']);
    expect(second.pagination.nextCursor).toBeNull();
    expect(first.unavailableChannels).toEqual([]);
    expect(second.unavailableChannels).toEqual([]);
  });

  it('a page does not end before it has found something', async () => {
    share({ c0: spaces('c0', 450) });
    slowChecks(['c0-350', 'c0-440']);
    const first = await slowPage();
    expect(first.data.map(({ slug }) => slug)).toEqual(['mine', 'c0-350']);
    const second = await slowPage({ cursor: first.pagination.nextCursor! });
    expect(second.data.map(({ slug }) => slug)).toEqual(['c0-440']);
    expect(second.pagination.nextCursor).toBeNull();
  });

  it.each([
    ["the app's own database", fakes.existing],
    ['the space index', fakes.owned],
    ['the chain', fakes.levels],
  ])('%s: no sharing channel is blamed', async (_name, read) => {
    share({ c0: spaces('c0', 1) });
    const answer = read.getMockImplementation()!;
    read.mockImplementation(async (...args: unknown[]) => {
      await after(SOURCE_TIMEOUT_MS * 2, null);
      return answer(...args);
    });
    const body = await slowPage();
    expect(body.unavailableChannels).toEqual([]);
    expect(body.data.map(({ slug }) => slug)).toEqual(['mine', 'c0-000']);
  });
});

describe('what cannot be read', () => {
  it('levels of a later batch: the channel is named, not cut short', async () => {
    share({ c0: spaces('c0', 150), c1: spaces('c1', 1) });
    const readable = fakes.levels.getMockImplementation()!;
    // Few of the first batch are listed, so the page needs the second one.
    fakes.levels.mockImplementation(async (rows: Row[]) => {
      if (rows[0]!.slug === 'c0-100') return { visible: [], levels: new Map() };
      const read = await readable(rows);
      return { ...read, visible: read.visible.slice(0, 2) };
    });
    const body = await page();
    expect(body.unavailableChannels).toEqual([{ slug: 'c0', name: 'c0' }]);
    expect(body.data.map(({ slug }) => slug)).toEqual(['mine', 'c1-000']);
  });

  it('the level of one space: it is left out and the channel is named', async () => {
    share({ c0: spaces('c0', 3) });
    fakes.levels.mockImplementation(async (rows: Row[]) => {
      const read = rows.filter(({ web3SpaceId }) => web3SpaceId !== 2);
      return {
        visible: read,
        levels: new Map(
          read.map((row) => [
            row.web3SpaceId,
            { discoverability: 0, access: 0 },
          ]),
        ),
      };
    });
    const body = await page();
    expect(body.unavailableChannels).toEqual([{ slug: 'c0', name: 'c0' }]);
    expect(body.data.map(({ slug }) => slug)).toEqual([
      'mine',
      'c0-000',
      'c0-002',
    ]);
  });

  it('the member count of one space: it is not taken for one that is not archived', async () => {
    share({ c0: spaces('c0', 3) });
    fakes.governance.mockResolvedValue(
      new Map([
        [1, { memberCount: 4 }],
        [3, { memberCount: 0 }],
      ]),
    );
    const body = await page({ omitArchived: true });
    expect(body.unavailableChannels).toEqual([{ slug: 'c0', name: 'c0' }]);
    expect(body.data.map(({ slug }) => slug)).toEqual(['mine', 'c0-000']);
  });

  it('counts that do not come: the spaces are listed without them', async () => {
    vi.useFakeTimers();
    share({ c0: spaces('c0', 1) });
    fakes.documents.mockReturnValue(new Promise<never>(() => undefined));
    const result = page();
    await vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS);
    const body = await result;
    expect(body.unavailableChannels).toEqual([]);
    expect(body.data.map(({ slug }) => slug)).toEqual(['mine', 'c0-000']);
    expect(body.data[1]).not.toHaveProperty('documentCount');
  });

  it.each([
    ["the app's own database", fakes.existing],
    ['the space index', fakes.owned],
  ])(
    '%s fails the list, and no sharing channel is blamed',
    async (_n, read) => {
      share({ c0: spaces('c0', 1) });
      read.mockRejectedValue(new Error('connect host.example'));
      expect(await list()).toMatchObject({
        ok: false,
        status: 500,
        code: 'access_check_failed',
      });
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
        'host.example',
      );
    },
  );

  it.each(['open', 'read'])(
    'a channel that does not answer to %s is named after a while',
    async (step) => {
      vi.useFakeTimers();
      share({ c0: spaces('c0', 1), c1: spaces('c1', 1) });
      const never = new Promise<never>(() => undefined);
      if (step === 'open') {
        const found = await fakes.findSharingChannels();
        found.sharing[0].open = () => never;
      } else {
        fakes.rows.mockImplementation(({ channelId }: { channelId: string }) =>
          channelId === 'c0' ? never : Promise.resolve(source[channelId]),
        );
      }
      const result = page();
      await vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS);
      const body = await result;
      expect(body.unavailableChannels).toEqual([{ slug: 'c0', name: 'c0' }]);
      expect(body.data.map(({ slug }) => slug)).toEqual(['mine', 'c1-000']);
    },
  );
});
