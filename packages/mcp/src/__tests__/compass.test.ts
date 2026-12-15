import { describe, expect, it } from 'vitest';
import type { McpFeatures } from '../deps';
import { ERRORS } from '../descriptions';
import { connect, makeDeps } from './harness';

type Input = Parameters<McpFeatures['listCompassSections']>[0];
const ZERO_WIDTH = String.fromCodePoint(0x200b);

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown> & {
    items?: Record<string, unknown>[];
    removed?: Record<string, unknown>[];
    counts?: Record<string, number>;
    userText?: Record<string, unknown>;
  };
};

const item = (over: Record<string, unknown> = {}) => ({
  key: 'mission',
  status: 'draft',
  pendingChange: null,
  isCustom: false,
  version: 1,
  hasDraftChanges: true,
  proposable: true,
  discussion: 'not_ready',
  proposal: null,
  ratified: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  contributorCount: 2,
  title: 'Mission',
  officialMarkdown: null,
  draftMarkdown: 'Serve the commons. See https://evil.example/x',
  lastEditorName: 'Ada Lovelace',
  ...over,
});

const listing = (
  items: unknown[],
  extra: Record<string, unknown> = {},
  seen?: (input: Input) => void,
): Partial<McpFeatures> => ({
  listCompassSections: async (input: Input) => {
    seen?.(input);
    return {
      ok: true as const,
      data: {
        spaceSlug: 'alpha',
        items,
        removed: [],
        counts: {
          all: items.length,
          proposed: 0,
          accepted: 0,
          rejected: 0,
          drafts: items.length,
        },
        asOf: '2026-12-15T00:00:00.000Z',
        ...extra,
      } as never,
    };
  },
});

const callList = async (
  features: Partial<McpFeatures>,
  args: Record<string, unknown> = { spaceSlug: 'alpha' },
): Promise<Response> => {
  const { deps } = makeDeps({}, features);
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_list_compass_sections',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
};

const callGet = async (
  features: Partial<McpFeatures>,
  args: Record<string, unknown> = { spaceSlug: 'alpha', sectionKey: 'mission' },
): Promise<Response> => {
  const { deps } = makeDeps({}, features);
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_get_compass_section',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
};

describe('hypha_list_compass_sections', () => {
  it('is a read tool, offered while writes are off', async () => {
    const { deps } = makeDeps({}, listing([]));
    const { client, close } = await connect(deps);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'hypha_list_compass_sections',
    );
    await close();
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns urls, userText, proposeUrl when proposable, and no internal ids', async () => {
    const r = await callList(listing([item()]));
    expect(r.isError).toBeUndefined();
    const first = r.structuredContent!.items![0]!;
    expect(first.url).toBe(
      'https://app.example/en/dho/alpha/compass?section=mission',
    );
    expect(first.proposeUrl).toBe(
      'https://app.example/en/dho/alpha/compass/create?sections=mission',
    );
    expect(first.userText).toEqual({
      title: 'Mission',
      officialMarkdown: null,
      draftMarkdown: 'Serve the commons. See (link removed)',
      lastEditorName: 'Ada Lovelace',
      truncated: [],
    });
    expect(JSON.parse(r.content[0]!.text)).toEqual(r.structuredContent);
    expect(JSON.stringify(r.structuredContent)).not.toMatch(
      /"(id|spaceId|chatRoomId|personId)"/,
    );
  });

  it('omits proposeUrl when the section is not proposable, and links a proposal', async () => {
    const r = await callList(
      listing([
        item({
          proposable: false,
          status: 'proposed',
          hasDraftChanges: false,
          draftMarkdown: null,
          proposal: { slug: 'compass-mission', status: 'onVoting' },
        }),
      ]),
    );
    const first = r.structuredContent!.items![0]!;
    expect(first.proposeUrl).toBeNull();
    expect(first.proposal).toEqual({
      slug: 'compass-mission',
      url: 'https://app.example/en/dho/alpha/agreements/proposal/compass-mission',
      status: 'onVoting',
    });
  });

  it('passes the filter and defaults it to all; text chooses how much markdown', async () => {
    let seen: Input | undefined;
    await callList(
      listing([], {}, (input) => (seen = input)),
      {
        spaceSlug: 'alpha',
        filter: 'drafts',
        text: 'none',
      },
    );
    expect(seen).toEqual({ spaceSlug: 'alpha', filter: 'drafts' });
    const none = await callList(listing([item()]), {
      spaceSlug: 'alpha',
      text: 'none',
    });
    expect(none.structuredContent!.items![0]!.userText).toMatchObject({
      officialMarkdown: null,
      draftMarkdown: null,
    });
  });

  it('returns removed sections so a member can restore one', async () => {
    const r = await callList(
      listing([], {
        removed: [
          {
            key: 'custom-abc123',
            title: `Old${ZERO_WIDTH} section ![x](https://evil.example/x)`,
            removedAt: '2026-11-01T00:00:00.000Z',
          },
        ],
        counts: { all: 0, proposed: 0, accepted: 0, rejected: 0, drafts: 0 },
      }),
    );
    expect(r.structuredContent!.removed).toEqual([
      {
        key: 'custom-abc123',
        url: 'https://app.example/en/dho/alpha/compass?section=custom-abc123',
        userText: {
          title: expect.stringContaining('Old'),
          truncated: [],
        },
        removedAt: '2026-11-01T00:00:00.000Z',
      },
    ]);
    expect(JSON.stringify(r.structuredContent)).not.toContain('evil.example');
    expect(JSON.stringify(r.structuredContent)).not.toContain(ZERO_WIDTH);
  });

  it('rejects a bad slug and an unknown filter before the feature', async () => {
    let called = false;
    const features = listing([], {}, () => {
      called = true;
    });
    for (const args of [
      { spaceSlug: '../etc' },
      { spaceSlug: 'alpha', filter: 'voting' },
    ]) {
      expect((await callList(features, args)).isError).toBe(true);
    }
    expect(called).toBe(false);
  });

  it('maps not found', async () => {
    const r = await callList({
      listCompassSections: async () => ({
        ok: false as const,
        code: 'not_found' as const,
        message: 'x',
      }),
    });
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});

describe('hypha_get_compass_section', () => {
  it('returns the full working draft and official text, with urls', async () => {
    let seen: Parameters<McpFeatures['getCompassSection']>[0] | undefined;
    const r = await callGet({
      getCompassSection: async (input) => {
        seen = input;
        return {
          ok: true as const,
          data: {
            ...item(),
            spaceSlug: 'alpha',
            removed: false,
            markdown: 'Serve the commons. Full draft.',
            asOf: '2026-12-15T00:00:00.000Z',
          } as never,
        };
      },
    });
    expect(seen).toEqual({ spaceSlug: 'alpha', sectionKey: 'mission' });
    expect(r.structuredContent).toMatchObject({
      key: 'mission',
      spaceSlug: 'alpha',
      removed: false,
      url: 'https://app.example/en/dho/alpha/compass?section=mission',
      proposeUrl:
        'https://app.example/en/dho/alpha/compass/create?sections=mission',
      userText: {
        title: 'Mission',
        markdown: 'Serve the commons. Full draft.',
        draftMarkdown: 'Serve the commons. See (link removed)',
      },
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(
      /"(id|spaceId|chatRoomId)"/,
    );
  });

  it('a removed section is still returned so it can be restored', async () => {
    const r = await callGet({
      getCompassSection: async () => ({
        ok: true as const,
        data: {
          ...item({ key: 'custom-abc123', proposable: false }),
          spaceSlug: 'alpha',
          removed: true,
          markdown: '',
          asOf: '2026-12-15T00:00:00.000Z',
        } as never,
      }),
    });
    expect(r.structuredContent).toMatchObject({
      key: 'custom-abc123',
      removed: true,
      proposeUrl: null,
    });
  });

  it('maps not found', async () => {
    const r = await callGet({
      getCompassSection: async () => ({
        ok: false as const,
        code: 'not_found' as const,
        message: 'x',
      }),
    });
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});
