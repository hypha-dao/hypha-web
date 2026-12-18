import { describe, expect, it } from 'vitest';
import type { McpFeatures } from '../deps';
import { ERRORS } from '../descriptions';
import { connect, makeDeps } from './harness';

type ListInput = Parameters<McpFeatures['listDeals']>[0];

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown> & {
    items?: Record<string, unknown>[];
    userText?: Record<string, unknown>;
  };
};

const item = (over: Record<string, unknown> = {}) => ({
  spaceId: 5,
  spaceSlug: 'alpha',
  dealId: 42,
  title: 'Wind farm. See https://evil.example/x',
  track: 'Sales',
  trackName: 'Sales',
  stage: 'Identified',
  stageName: 'Identified',
  terminal: null,
  status: 'active',
  priority: 'medium',
  value: 10_000,
  currency: '€',
  successRate: 5,
  successRateOverride: null,
  country: 'NL',
  region: 'Benelux',
  blocked: false,
  blockerReason: null,
  nextAction: 'Call next week',
  nextActionDate: '2026-12-20',
  notes: 'Internal note with https://evil.example/x',
  tags: ['energy'],
  owner: { handle: 'ada', name: 'Ada Lovelace' },
  accountManager: { handle: 'charles', name: 'Charles Babbage' },
  team: [{ handle: 'charles', name: 'Charles Babbage' }],
  contacts: [
    {
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'Decision Maker',
      dept: null,
      contactType: null,
      isPrimary: true,
    },
  ],
  contactPerson: 'Ada',
  linkedinUrl: 'https://linkedin.com/in/ada',
  contactUrl: null,
  submissionDeadline: null,
  fundingRateSme: null,
  maxProjectSize: null,
  expectedPartners: null,
  isConsortiumLead: null,
  eligibleCountries: [],
  callReference: null,
  programme: null,
  eligibilityNotes: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
  ...over,
});

const listing = (
  items: unknown[],
  extra: Record<string, unknown> = {},
  seen?: (input: ListInput) => void,
): Partial<McpFeatures> => ({
  listDeals: async (input: ListInput) => {
    seen?.(input);
    return {
      ok: true as const,
      data: {
        spaceSlug: 'alpha',
        items,
        total: extra.total ?? items.length,
        asOf: '2026-12-15T00:00:00.000Z',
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
      name: 'hypha_list_deals',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
};

const callGet = async (
  features: Partial<McpFeatures>,
  args: Record<string, unknown> = { spaceSlug: 'alpha', dealId: 42 },
): Promise<Response> => {
  const { deps } = makeDeps({}, features);
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_get_deal',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
};

const callConfig = async (
  features: Partial<McpFeatures>,
  args: Record<string, unknown> = { spaceSlug: 'alpha' },
): Promise<Response> => {
  const { deps } = makeDeps({}, features);
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_get_pipeline_config',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
};

describe('hypha_list_deals', () => {
  it('is a read tool, offered while writes are off', async () => {
    const { deps } = makeDeps({}, listing([]));
    const { client, close } = await connect(deps);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'hypha_list_deals',
    );
    await close();
    expect(tool?.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it('returns urls, userText, weighted value, and no emails or internal ids', async () => {
    const r = await callList(listing([item()]));
    expect(r.isError).toBeUndefined();
    const first = r.structuredContent!.items![0]!;
    expect(first.url).toBe('https://app.example/en/dho/alpha/pipeline/deal/42');
    expect(first.dealId).toBe(42);
    expect(first.weightedValue).toBe(500);
    expect(first.userText).toEqual({
      title: 'Wind farm. See (link removed)',
      nextAction: 'Call next week',
      blockerReason: null,
      contactPerson: 'Ada',
      truncated: [],
    });
    expect(JSON.parse(r.content[0]!.text)).toEqual(r.structuredContent);
    expect(JSON.stringify(r.structuredContent)).not.toMatch(
      /"(id|spaceId|chatRoomId|personId|email|contactEmail)"/,
    );
    expect(JSON.stringify(r.structuredContent)).not.toContain('evil.example');
  });

  it('passes filters and paging to the feature', async () => {
    let seen: ListInput | undefined;
    await callList(
      listing([], {}, (input) => (seen = input)),
      {
        spaceSlug: 'alpha',
        q: 'wind',
        track: 'Sales',
        stage: ['Identified', 'Qualified'],
        mine: true,
        pageSize: 10,
      },
    );
    expect(seen).toMatchObject({
      spaceSlug: 'alpha',
      q: 'wind',
      track: 'Sales',
      stage: ['Identified', 'Qualified'],
      mine: true,
      paging: { offset: 0, limit: 10 },
    });
  });

  it('rejects a garbage cursor with a tool error and never reaches the feature', async () => {
    let called = false;
    const r = await callList(
      listing([], {}, () => {
        called = true;
      }),
      { spaceSlug: 'alpha', cursor: 'not-a-cursor' },
    );
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(called).toBe(false);
  });

  it('rejects a bad slug before the feature', async () => {
    let called = false;
    const features = listing([], {}, () => {
      called = true;
    });
    expect((await callList(features, { spaceSlug: '../etc' })).isError).toBe(
      true,
    );
    expect(called).toBe(false);
  });

  it('maps not found', async () => {
    const r = await callList({
      listDeals: async () => ({
        ok: false as const,
        code: 'not_found' as const,
        message: 'x',
      }),
    });
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });

  it('maps a membership refusal', async () => {
    const r = await callList({
      listDeals: async () => ({
        ok: false as const,
        code: 'forbidden' as const,
        message: 'x',
      }),
    });
    expect(r.content[0]!.text).toBe(ERRORS.pipelineNotAllowed);
  });
});

describe('hypha_get_deal', () => {
  it('returns full notes and contacts without emails, with a url', async () => {
    let seen: Parameters<McpFeatures['getDeal']>[0] | undefined;
    const r = await callGet({
      getDeal: async (input) => {
        seen = input;
        return { ok: true as const, data: item() as never };
      },
    });
    expect(seen).toEqual({ spaceSlug: 'alpha', dealId: 42 });
    expect(r.structuredContent).toMatchObject({
      dealId: 42,
      url: 'https://app.example/en/dho/alpha/pipeline/deal/42',
      contacts: [
        {
          firstName: 'Ada',
          lastName: 'Lovelace',
          role: 'Decision Maker',
          isPrimary: true,
        },
      ],
      userText: {
        notes: 'Internal note with (link removed)',
      },
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(
      /"(id|spaceId|chatRoomId|email)"/,
    );
    expect(JSON.stringify(r.structuredContent)).not.toContain('evil.example');
  });

  it('maps not found', async () => {
    const r = await callGet({
      getDeal: async () => ({
        ok: false as const,
        code: 'not_found' as const,
        message: 'x',
      }),
    });
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});

describe('hypha_get_pipeline_config', () => {
  it('returns tracks, stages and a Pipeline url', async () => {
    const r = await callConfig({
      getPipelineConfig: async () => ({
        ok: true as const,
        data: {
          spaceSlug: 'alpha',
          pageTitle: 'Pipeline',
          itemSingular: 'Opportunity',
          itemPlural: 'Opportunities',
          regions: ['Benelux'],
          defaultRegion: 'Benelux',
          tracks: [{ slug: 'Sales', name: 'Sales', position: 0 }],
          stages: [
            {
              slug: 'Identified',
              name: 'Identified',
              position: 0,
              terminal: null,
            },
            { slug: 'Won', name: 'Won', position: 1, terminal: 'won' },
          ],
          probabilities: { Sales: { Identified: 5, Won: 100 } },
        },
      }),
    });
    expect(r.structuredContent).toMatchObject({
      spaceSlug: 'alpha',
      url: 'https://app.example/en/dho/alpha/pipeline',
      tracks: [{ slug: 'Sales', name: 'Sales' }],
      stages: [
        { slug: 'Identified', terminal: null },
        { slug: 'Won', terminal: 'won' },
      ],
    });
  });
});
