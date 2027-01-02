import { describe, expect, it } from 'vitest';
import type { McpFeatures } from '../deps';
import { ERRORS } from '../descriptions';
import { encodeCursor } from '../tools/cursor';
import { connect, makeDeps } from './harness';

type Input = Parameters<McpFeatures['getQuest']>[0];
type Update = {
  kind: string;
  createdAt: string;
  milestoneOrder: number | null;
  links: { url: string; userText: { label: string | null } }[];
  origin: { kind: string; clientName: string | null };
  userText: {
    text: string | null;
    authorName: string | null;
    milestoneLabel: string | null;
    truncated: string[];
  };
};
type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown> & {
    settings: {
      stewardHealthSummaries: boolean;
      memberUpdateAlerts: boolean;
      deliverablesEnabled: boolean;
    };
    userText: Record<string, unknown>;
    updates: {
      items: Update[];
      hasMore: boolean;
      nextCursor: string | null;
      showing: number;
      total: number;
    };
    tasks: {
      items: unknown[];
      showing: number;
      total: number;
    };
  };
};

const LONG = 'word '.repeat(300).trim();

const update = (over: Record<string, unknown> = {}) => ({
  kind: 'post',
  authorName: 'Grace H',
  milestone: { order: 1, label: 'Dig' },
  text: 'Dug two beds',
  links: [
    { label: 'photos', url: 'https://x.example/photos' },
    { label: 'bad', url: 'javascript:alert(1)' },
    { label: 'creds', url: 'https://user:pw@x.example/' },
  ],
  origin: { kind: 'app', clientLabel: null },
  createdAt: '2026-11-20T00:00:00.000Z',
  ...over,
});

const detail = (over: Record<string, unknown> = {}) => ({
  uid: 'quest_01h455vb4pex5vsknk084sn02q',
  slug: 'garden',
  name: 'Build the garden',
  status: 'active',
  goal: LONG,
  scopeIn: '- beds',
  scopeOut: '- roof',
  successCriteria: 'It grows',
  rewards: [],
  targetDate: '2026-12-31',
  lead: 'Ada L',
  members: [],
  milestones: [],
  deliverables: [],
  health: {
    state: 'on_track',
    marker: 80,
    summary: '',
    updatesThisWeek: 1,
    lastUpdateAt: '2026-11-20T00:00:00.000Z',
    daysToTarget: 30,
  },
  proposal: null,
  acceptedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  viewer: { isLead: false, isMember: false },
  settings: {
    stewardHealthSummaries: false,
    memberUpdateAlerts: true,
    deliverablesEnabled: true,
  },
  origin: { kind: 'app', clientLabel: null },
  updates: { total: 12, items: [update()] },
  tasks: {
    total: 2,
    items: [
      {
        slug: 'write-brief',
        status: 'todo',
        type: 'content',
        milestoneOrder: 1,
        title: 'Write the brief',
        assignees: ['Ada L'],
        checklist: { done: 1, total: 3 },
      },
    ],
  },
  asOf: '2026-11-29T00:00:00.000Z',
  ...over,
});

const call = async (
  features: Partial<McpFeatures>,
  args: Record<string, unknown> = { spaceSlug: 'alpha', questSlug: 'garden' },
): Promise<Response> => {
  const { deps } = makeDeps({}, features);
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_get_quest',
      arguments: args,
    })) as Response;
  } finally {
    await close();
  }
};

describe('hypha_get_quest', () => {
  it('returns the quest with its long texts in full and a first page of 10 updates', async () => {
    let seen: Input | undefined;
    const r = await call({
      getQuest: async (input: Input) => {
        seen = input;
        return { ok: true as const, data: detail() as never };
      },
    });
    expect(r.isError).toBeUndefined();
    expect(seen).toEqual({
      spaceSlug: 'alpha',
      questSlug: 'garden',
      includeProposalStatus: false,
      updates: { offset: 0, limit: 10 },
    });
    const s = r.structuredContent!;
    expect(s.url).toBe('https://app.example/en/dho/alpha/quests/quest/garden');
    expect(s.userText.goal).toBe(LONG);
    expect(s.updates).toMatchObject({
      total: 12,
      showing: 1,
      hasMore: true,
      nextCursor: encodeCursor(10),
    });
    expect(s.updates.items[0]).toEqual({
      kind: 'post',
      createdAt: '2026-11-20T00:00:00.000Z',
      milestoneOrder: 1,
      links: [
        {
          url: 'https://x.example/photos',
          userText: { label: 'photos', truncated: [] },
        },
      ],
      origin: { kind: 'app', clientName: null },
      userText: {
        text: 'Dug two beds',
        authorName: 'Grace H',
        milestoneLabel: 'Dig',
        truncated: [],
      },
    });
    expect(JSON.parse(r.content[0]!.text)).toEqual(r.structuredContent);
    expect(s.settings).toEqual({
      stewardHealthSummaries: false,
      memberUpdateAlerts: true,
      deliverablesEnabled: true,
    });
    expect(s.tasks).toMatchObject({
      total: 2,
      showing: 1,
      items: [
        {
          slug: 'write-brief',
          status: 'todo',
          type: 'content',
          milestoneOrder: 1,
          checklist: { done: 1, total: 3 },
        },
      ],
    });
  });

  it('pages the updates with the cursor; the last page has no next cursor', async () => {
    let seen: Input | undefined;
    const r = await call(
      {
        getQuest: async (input: Input) => {
          seen = input;
          return { ok: true as const, data: detail() as never };
        },
      },
      {
        spaceSlug: 'alpha',
        questSlug: 'garden',
        updatesCursor: encodeCursor(10),
        updatesPageSize: 5,
        includeProposalStatus: true,
      },
    );
    expect(seen).toMatchObject({
      includeProposalStatus: true,
      updates: { offset: 10, limit: 5 },
    });
    expect(r.structuredContent!.updates).toMatchObject({
      hasMore: false,
      nextCursor: null,
    });
  });

  it('an invalid cursor is bad input and never reaches the feature', async () => {
    let called = false;
    const r = await call(
      {
        getQuest: async () => {
          called = true;
          return { ok: true as const, data: detail() as never };
        },
      },
      { spaceSlug: 'alpha', questSlug: 'garden', updatesCursor: 'nope' },
    );
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(called).toBe(false);
  });

  it('sanitises update text and never carries a person id, an address or an avatar', async () => {
    const r = await call({
      getQuest: async () => ({
        ok: true as const,
        data: detail({
          updates: {
            total: 1,
            items: [
              update({
                text: 'Read [this](https://evil.example/x) now',
                authorName: '<b>Grace</b>',
                authorPersonId: 99,
                authorAvatarUrl: 'https://x/g.png',
                address: '0xabc0000000000000000000000000000000000001',
              }),
            ],
          },
        }) as never,
      }),
    });
    const text = JSON.stringify(r.structuredContent);
    expect(text).not.toContain('evil.example');
    expect(text).not.toContain('0x');
    expect(text).not.toMatch(/authorPersonId|avatar|javascript:|user:pw/);
    expect(text).not.toMatch(/[<>]/);
    expect(r.structuredContent!.updates.items[0]!.userText.text).toBe(
      'Read this (link removed) now',
    );
  });

  it('not found and unreadable answer with the neutral texts', async () => {
    const r = await call({
      getQuest: async () => ({ ok: false, code: 'not_found' }),
    });
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
    const u = await call({
      getQuest: async () => ({ ok: false, code: 'chain_read_failed' }),
    });
    expect(u.content[0]!.text).toBe(ERRORS.unavailable);
  });
});
