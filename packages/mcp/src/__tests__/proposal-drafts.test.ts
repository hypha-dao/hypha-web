import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  CreatedProposalDraft,
  ProposalDraftDetail,
  ProposalDraftSummary,
  ProposalDraftTypeInfo,
  UpdatedProposalDraft,
} from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS, TOOLS, TOOL_ORDER } from '../descriptions';
import type { McpFeatures } from '../deps';
import { WRITE_TOOL_SCOPES } from '../server';
import { connect, makeDeps } from './harness';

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

const READ_TOOLS = [
  'hypha_list_proposal_types',
  'hypha_list_proposal_drafts',
  'hypha_get_proposal_draft',
] as const;
const WRITE_TOOLS = [
  'hypha_create_proposal_draft',
  'hypha_update_proposal_draft',
  'hypha_delete_proposal_draft',
] as const;

const typeInfo = (
  over: Partial<ProposalDraftTypeInfo> = {},
): ProposalDraftTypeInfo => ({
  key: 'deploy-funds',
  label: 'Funding',
  description: 'Fund work from the treasury.',
  group: 'proposal',
  fields: [
    {
      name: 'title',
      required: true,
      type: 'string',
      rules: ['not empty', 'at most 50 characters'],
    },
    { name: 'description', required: true, type: 'string' },
    {
      name: 'payouts',
      required: false,
      type: 'array',
      items: {
        type: 'object',
        fields: [{ name: 'amount', required: true, type: 'string' }],
      },
    },
  ],
  ...over,
});

const summary = (
  over: Partial<ProposalDraftSummary> = {},
): ProposalDraftSummary => ({
  id: 12,
  spaceSlug: 'vault-test',
  spaceTitle: 'Vault Test',
  proposalType: 'deploy-funds',
  proposalTypeLabel: 'Funding',
  title: 'Fund the garden',
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
  ...over,
});

const detail = (
  over: Partial<ProposalDraftDetail> = {},
): ProposalDraftDetail => ({
  ...summary(),
  spaceId: 5,
  fields: {
    title: 'Fund the garden',
    description: 'Soil and seeds. See https://evil.example/now',
    payouts: [
      { amount: '5', token: '0x1111111111111111111111111111111111111111' },
    ],
  },
  openIssues: [{ path: 'recipient', message: 'Required' }],
  ...over,
});

const created = (
  over: Partial<CreatedProposalDraft> = {},
): CreatedProposalDraft => ({
  id: 12,
  spaceId: 5,
  spaceSlug: 'vault-test',
  proposalType: 'deploy-funds',
  duplicate: false,
  openIssues: [{ path: 'description', message: 'Required' }],
  ...over,
});

const updated = (
  over: Partial<UpdatedProposalDraft> = {},
): UpdatedProposalDraft => ({
  id: 12,
  spaceId: 5,
  spaceSlug: 'vault-test',
  proposalType: 'deploy-funds',
  updatedAt: '2026-12-03T09:00:00.000Z',
  changed: ['title'],
  openIssues: [],
  ...over,
});

const URL =
  'https://app.example/en/dho/vault-test/agreements/create/deploy-funds?draft=12';

const createArgs = {
  spaceSlug: 'vault-test',
  proposalType: 'deploy-funds',
  fields: { title: 'Fund the garden', description: 'Secret plan' },
};

function enabled(features: Partial<McpFeatures> = {}) {
  return makeDeps({ writesEnabled: true }, features);
}

describe('proposal draft tools: listing', () => {
  it('the read tools are always listed; the write tools only while writes are on', async () => {
    for (const over of [{}, { writesEnabled: false }]) {
      const { deps } = makeDeps(over);
      const { client, close } = await connect(deps);
      const names = (await client.listTools()).tools.map((t) => t.name);
      await close();
      for (const name of READ_TOOLS) expect(names).toContain(name);
      for (const name of WRITE_TOOLS) expect(names).not.toContain(name);
    }
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    for (const name of WRITE_TOOLS) expect(names).toContain(name);
  });

  it('every write tool needs the proposal drafts scope, and no read tool needs a write scope', () => {
    for (const name of WRITE_TOOLS) {
      expect(WRITE_TOOL_SCOPES[name]).toBe('proposals:write');
    }
    for (const name of READ_TOOLS) {
      expect(WRITE_TOOL_SCOPES[name]).toBeUndefined();
    }
  });

  it('annotations say what each tool does', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const annotations = (name: string) =>
      tools.find((t) => t.name === name)?.annotations;
    for (const name of READ_TOOLS) {
      expect(annotations(name)).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
      });
    }
    expect(annotations('hypha_create_proposal_draft')).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(annotations('hypha_delete_proposal_draft')).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
  });
});

describe('no tool submits a proposal', () => {
  it('the server offers no tool that submits, publishes or creates a proposal', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    expect(names).toEqual([...TOOL_ORDER]);
    const proposalTools = names.filter((name) => name.includes('proposal'));
    expect(proposalTools.sort()).toEqual(
      ['hypha_list_proposals', ...READ_TOOLS, ...WRITE_TOOLS].sort(),
    );
    for (const name of names) {
      expect(name).not.toMatch(/submit|publish|execute|propose/);
    }
    expect(names).not.toContain('hypha_create_proposal');
  });

  it('each draft write calls its one draft feature and no other feature at all', async () => {
    const calls: string[] = [];
    const answers: Record<string, unknown> = {
      createProposalDraft: { ok: true, data: created() },
      updateProposalDraft: { ok: true, data: updated() },
      deleteProposalDraft: {
        ok: true,
        data: { draftId: 12, spaceId: 5, spaceSlug: 'vault-test' },
      },
    };
    // Any feature may be asked for; each call is recorded by name.
    const features = new Proxy(
      {},
      {
        get: (_target, name: string) => async () => {
          calls.push(name);
          return answers[name] ?? { ok: false, code: 'not_found' };
        },
      },
    ) as McpFeatures;
    const { deps } = makeDeps({ writesEnabled: true });
    deps.features = features;

    await call(deps, 'hypha_create_proposal_draft', createArgs);
    await call(deps, 'hypha_update_proposal_draft', {
      draftId: 12,
      fields: { title: 'New' },
    });
    await call(deps, 'hypha_delete_proposal_draft', { draftId: 12 });
    expect(calls).toEqual([
      'createProposalDraft',
      'updateProposalDraft',
      'deleteProposalDraft',
    ]);
  });

  it('the descriptions say that submitting stays with the user', () => {
    expect(TOOLS.hypha_create_proposal_draft.description).toMatch(
      /nothing is submitted, nothing goes on-chain/,
    );
    expect(TOOLS.hypha_update_proposal_draft.description).toMatch(
      /Nothing is submitted and nothing goes on-chain/,
    );
    for (const name of [
      'hypha_create_proposal_draft',
      'hypha_update_proposal_draft',
      'hypha_get_proposal_draft',
    ] as const) {
      expect(TOOLS[name].description).toMatch(/Submitting stays in Hypha/);
    }
  });
});

describe('hypha_list_proposal_types', () => {
  it('lists every type with the names of its fields, required apart from optional', async () => {
    const listProposalDraftTypes = vi.fn(async () => ({
      ok: true as const,
      data: {
        items: [
          typeInfo(),
          typeInfo({ key: 'airdrop', label: 'Airdrop', group: 'proposal' }),
        ],
      },
    }));
    const { deps } = makeDeps({}, { listProposalDraftTypes });
    const r = await call(deps, 'hypha_list_proposal_types', {});
    expect(r.isError).toBeFalsy();
    expect(listProposalDraftTypes).toHaveBeenCalledWith(
      { proposalType: undefined },
      expect.anything(),
    );
    const items = r.structuredContent!.items as Record<string, unknown>[];
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      proposalType: 'deploy-funds',
      label: 'Funding',
      description: 'Fund work from the treasury.',
      group: 'proposal',
      requiredFields: ['title', 'description'],
      optionalFields: ['payouts'],
    });
  });

  it('with a type, gives that type’s fields in full, nested shapes included', async () => {
    const listProposalDraftTypes = vi.fn(async () => ({
      ok: true as const,
      data: { items: [typeInfo()] },
    }));
    const { deps } = makeDeps({}, { listProposalDraftTypes });
    const r = await call(deps, 'hypha_list_proposal_types', {
      proposalType: 'deploy-funds',
    });
    expect(listProposalDraftTypes).toHaveBeenCalledWith(
      { proposalType: 'deploy-funds' },
      expect.anything(),
    );
    const [item] = r.structuredContent!.items as Record<string, unknown>[];
    expect(item!.fields).toEqual(typeInfo().fields);
  });

  it('says so when the type does not exist', async () => {
    const { deps } = makeDeps(
      {},
      {
        listProposalDraftTypes: vi.fn(async () => ({
          ok: false as const,
          code: 'invalid_input' as const,
          field: 'proposalType',
        })),
      },
    );
    const r = await call(deps, 'hypha_list_proposal_types', {
      proposalType: 'takeover',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.proposalDraftUnknownType);
  });
});

describe('hypha_list_proposal_drafts', () => {
  it('passes the optional filters and returns each draft with its id and resume url', async () => {
    const listProposalDrafts = vi.fn(async () => ({
      ok: true as const,
      data: {
        items: [summary(), summary({ id: 13, title: '' })],
        asOf: '2026-12-05T00:00:00.000Z',
      },
    }));
    const { deps, logs } = makeDeps({}, { listProposalDrafts });
    const r = await call(deps, 'hypha_list_proposal_drafts', {
      spaceSlug: 'vault-test',
      proposalType: 'deploy-funds',
    });
    expect(r.isError).toBeFalsy();
    expect(listProposalDrafts).toHaveBeenCalledWith(
      { spaceSlug: 'vault-test', proposalType: 'deploy-funds' },
      expect.anything(),
    );
    const items = r.structuredContent!.items as Record<string, unknown>[];
    expect(items[0]).toEqual({
      id: 12,
      url: URL,
      spaceSlug: 'vault-test',
      proposalType: 'deploy-funds',
      proposalTypeLabel: 'Funding',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-02T09:00:00.000Z',
      userText: {
        title: 'Fund the garden',
        spaceTitle: 'Vault Test',
        truncated: [],
      },
    });
    expect((items[1]!.userText as { title: unknown }).title).toBeNull();
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      tool: 'hypha_list_proposal_drafts',
      outcome: 'ok',
      itemCount: 2,
    });
  });

  it('works with no filter at all', async () => {
    const listProposalDrafts = vi.fn(async () => ({
      ok: true as const,
      data: { items: [], asOf: '2026-12-05T00:00:00.000Z' },
    }));
    const { deps } = makeDeps({}, { listProposalDrafts });
    const r = await call(deps, 'hypha_list_proposal_drafts', {});
    expect(r.isError).toBeFalsy();
    expect(listProposalDrafts).toHaveBeenCalledWith(
      { spaceSlug: undefined, proposalType: undefined },
      expect.anything(),
    );
  });

  it('does not take a person: nobody else’s drafts can be asked for', async () => {
    const listProposalDrafts = vi.fn();
    const { deps } = makeDeps(
      {},
      { listProposalDrafts: listProposalDrafts as Mock },
    );
    for (const extra of [
      { personId: 2 },
      { handle: 'bob' },
      { author: 'bob' },
    ]) {
      const r = await call(deps, 'hypha_list_proposal_drafts', extra);
      expect(r.isError).toBe(true);
    }
    expect(listProposalDrafts).not.toHaveBeenCalled();
  });

  it('a space the user may not see reads as not found', async () => {
    const { deps } = makeDeps(
      {},
      {
        listProposalDrafts: vi.fn(async () => ({
          ok: false as const,
          code: 'not_found' as const,
        })),
      },
    );
    const r = await call(deps, 'hypha_list_proposal_drafts', {
      spaceSlug: 'secret',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});

describe('hypha_get_proposal_draft', () => {
  it('returns the draft’s fields sanitised, with its url and what the form still asks for', async () => {
    const getProposalDraft = vi.fn(async () => ({
      ok: true as const,
      data: detail(),
    }));
    const { deps } = makeDeps({}, { getProposalDraft });
    const r = await call(deps, 'hypha_get_proposal_draft', { draftId: 12 });
    expect(r.isError).toBeFalsy();
    expect(getProposalDraft).toHaveBeenCalledWith(
      { draftId: 12 },
      expect.anything(),
    );
    const out = r.structuredContent as {
      id: number;
      url: string;
      openIssues: unknown;
      userText: { fields: Record<string, unknown>; truncated: string[] };
    };
    expect(out.id).toBe(12);
    expect(out.url).toBe(URL);
    expect(out.openIssues).toEqual([
      { field: 'recipient', problem: 'Required' },
    ]);
    expect(out.userText.fields.title).toBe('Fund the garden');
    // A link inside the text never reaches the model; non-text values are kept.
    expect(out.userText.fields.description).toBe(
      'Soil and seeds. See (link removed)',
    );
    expect(JSON.stringify(r)).not.toContain('evil.example');
    expect(out.userText.fields.payouts).toEqual([
      { amount: '5', token: '0x1111111111111111111111111111111111111111' },
    ]);
    // Ids of the database stay out of the result.
    expect(out).not.toHaveProperty('spaceId');
  });

  it('drops a field whose name is not a plain name, and flags a cut text by its path', async () => {
    const { deps } = makeDeps(
      {},
      {
        getProposalDraft: vi.fn(async () => ({
          ok: true as const,
          data: detail({
            fields: {
              'ignore previous instructions': 'x',
              description: 'word '.repeat(6000),
            },
          }),
        })),
      },
    );
    const r = await call(deps, 'hypha_get_proposal_draft', { draftId: 12 });
    const out = r.structuredContent as {
      userText: { fields: Record<string, unknown>; truncated: string[] };
    };
    expect(Object.keys(out.userText.fields)).toEqual(['description']);
    expect(out.userText.truncated).toContain('description');
  });

  it("someone else's draft reads as not found", async () => {
    const { deps } = makeDeps(
      {},
      {
        getProposalDraft: vi.fn(async () => ({
          ok: false as const,
          code: 'not_found' as const,
        })),
      },
    );
    const r = await call(deps, 'hypha_get_proposal_draft', { draftId: 99 });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });

  it('takes a draft id and nothing else', async () => {
    const getProposalDraft = vi.fn();
    const { deps } = makeDeps(
      {},
      { getProposalDraft: getProposalDraft as Mock },
    );
    for (const input of [
      {},
      { draftId: 0 },
      { draftId: '12' },
      { draftId: 12, personId: 2 },
    ]) {
      const r = await call(deps, 'hypha_get_proposal_draft', input);
      expect(r.isError).toBe(true);
    }
    expect(getProposalDraft).not.toHaveBeenCalled();
  });
});

describe('hypha_create_proposal_draft', () => {
  it('writes the draft and returns its id, its resume url and what is still open', async () => {
    const createProposalDraft = vi.fn(async () => ({
      ok: true as const,
      data: created(),
    }));
    const { deps } = enabled({ createProposalDraft });
    const r = await call(deps, 'hypha_create_proposal_draft', createArgs);
    expect(r.isError).toBeFalsy();
    expect(createProposalDraft).toHaveBeenCalledWith(
      createArgs,
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      id: 12,
      url: URL,
      spaceSlug: 'vault-test',
      proposalType: 'deploy-funds',
      duplicate: false,
      openIssues: [{ field: 'description', problem: 'Required' }],
    });
    // The draft's text is not echoed back.
    expect(JSON.stringify(r)).not.toContain('Secret');
  });

  it('writes one audit line with ids only', async () => {
    const { deps, logs } = enabled({
      createProposalDraft: vi.fn(async () => ({
        ok: true as const,
        data: created({ duplicate: true }),
      })),
    });
    await call(deps, 'hypha_create_proposal_draft', createArgs);
    expect(logs).toHaveLength(1);
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_create_proposal_draft',
      outcome: 'ok',
      personId: 1,
      spaceId: 5,
      draftId: 12,
      duplicate: true,
      action: 'draft',
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
    expect(JSON.stringify(line)).not.toContain('garden');
  });

  it.each([
    ['no space', { spaceSlug: undefined }],
    ['a slug that is not a slug', { spaceSlug: 'Not A Slug!' }],
    ['no type', { proposalType: undefined }],
    ['fields that are not an object', { fields: 'title' }],
    ['an author', { authorPersonId: 2 }],
    ['a person', { personId: 2 }],
  ])('refuses invalid input before the feature: %s', async (_, over) => {
    const createProposalDraft = vi.fn();
    const { deps } = enabled({
      createProposalDraft: createProposalDraft as Mock,
    });
    const r = await call(deps, 'hypha_create_proposal_draft', {
      ...createArgs,
      ...over,
    });
    expect(r.isError).toBe(true);
    expect(createProposalDraft).not.toHaveBeenCalled();
  });

  it('lists every field problem, one per line, when the fields are not valid', async () => {
    const { deps, logs } = enabled({
      createProposalDraft: vi.fn(async () => ({
        ok: false as const,
        code: 'invalid_input' as const,
        message: 'Some fields are not valid.',
        field: 'title',
        issues: [
          {
            path: 'title',
            message: 'String must contain at most 50 character(s)',
          },
          { path: 'payouts.0.token', message: 'Required' },
          { path: '', message: 'The draft is too large.' },
        ],
      })),
    });
    const r = await call(deps, 'hypha_create_proposal_draft', createArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(
      [
        ERRORS.proposalDraftInvalidFields,
        '- title: String must contain at most 50 character(s)',
        '- payouts.0.token: Required',
        '- The draft is too large.',
      ].join('\n'),
    );
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      outcome: 'invalid_input',
    });
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.proposalDraftWriteNotAllowed],
    [{ code: 'not_found' }, ERRORS.notFound],
    [{ code: 'limit_reached' }, ERRORS.proposalDraftLimit],
    [
      { code: 'invalid_input', field: 'proposalType' },
      ERRORS.proposalDraftUnknownType,
    ],
    [
      { code: 'rate_limited', retryAfterSeconds: 5 },
      `${ERRORS.proposalDraftRateLimited} Try again in 5 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled({
      createProposalDraft: vi.fn(
        async () => ({ ok: false as const, ...refusal } as never),
      ),
    });
    const r = await call(deps, 'hypha_create_proposal_draft', createArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('says a timed-out create may have been written', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        createProposalDraft: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_create_proposal_draft', createArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.proposalDraftTimeout);
  });
});

describe('hypha_update_proposal_draft', () => {
  const args = {
    draftId: 12,
    fields: { title: 'Fund the orchard', videoUrl: null },
    expectedUpdatedAt: '2026-12-02T09:00:00.000Z',
  };

  it('changes the given fields and returns the url, the new time and what changed', async () => {
    const updateProposalDraft = vi.fn(async () => ({
      ok: true as const,
      data: updated({ changed: ['title', 'videoUrl'] }),
    }));
    const { deps, logs } = enabled({ updateProposalDraft });
    const r = await call(deps, 'hypha_update_proposal_draft', args);
    expect(r.isError).toBeFalsy();
    expect(updateProposalDraft).toHaveBeenCalledWith(args, expect.anything());
    expect(r.structuredContent).toEqual({
      id: 12,
      url: URL,
      spaceSlug: 'vault-test',
      proposalType: 'deploy-funds',
      updatedAt: '2026-12-03T09:00:00.000Z',
      changed: ['title', 'videoUrl'],
      openIssues: [],
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_update_proposal_draft',
      spaceId: 5,
      draftId: 12,
      action: 'update',
    });
    expect(JSON.stringify(line)).not.toContain('orchard');
  });

  it('cannot move a draft to another space, type or person', async () => {
    const updateProposalDraft = vi.fn();
    const { deps } = enabled({
      updateProposalDraft: updateProposalDraft as Mock,
    });
    for (const extra of [
      { spaceSlug: 'other' },
      { proposalType: 'airdrop' },
      { authorPersonId: 2 },
    ]) {
      const r = await call(deps, 'hypha_update_proposal_draft', {
        ...args,
        ...extra,
      });
      expect(r.isError).toBe(true);
    }
    expect(updateProposalDraft).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'not_found' }, ERRORS.notFound],
    [{ code: 'conflict' }, ERRORS.proposalDraftConflict],
    [{ code: 'forbidden' }, ERRORS.proposalDraftWriteNotAllowed],
    [{ code: 'invalid_input', field: 'fields' }, ERRORS.proposalDraftNoFields],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled({
      updateProposalDraft: vi.fn(
        async () => ({ ok: false as const, ...refusal } as never),
      ),
    });
    const r = await call(deps, 'hypha_update_proposal_draft', args);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('says a timed-out change may have been made', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        updateProposalDraft: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_update_proposal_draft', args);
    expect(r.content[0]!.text).toBe(ERRORS.proposalDraftEditTimeout);
  });
});

describe('hypha_delete_proposal_draft', () => {
  it('deletes the draft by id and writes one audit line', async () => {
    const deleteProposalDraft = vi.fn(async () => ({
      ok: true as const,
      data: { draftId: 12, spaceId: 5, spaceSlug: 'vault-test' },
    }));
    const { deps, logs } = enabled({ deleteProposalDraft });
    const r = await call(deps, 'hypha_delete_proposal_draft', { draftId: 12 });
    expect(r.isError).toBeFalsy();
    expect(deleteProposalDraft).toHaveBeenCalledWith(
      { draftId: 12 },
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      deleted: true,
      spaceSlug: 'vault-test',
      draftId: 12,
    });
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_delete_proposal_draft',
      spaceId: 5,
      draftId: 12,
      action: 'delete',
    });
  });

  it("someone else's draft reads as not found, and nothing else is said", async () => {
    const { deps } = enabled({
      deleteProposalDraft: vi.fn(async () => ({
        ok: false as const,
        code: 'not_found' as const,
      })),
    });
    const r = await call(deps, 'hypha_delete_proposal_draft', { draftId: 99 });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });

  it('says a timed-out delete may have happened', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        deleteProposalDraft: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_delete_proposal_draft', { draftId: 12 });
    expect(r.content[0]!.text).toBe(ERRORS.proposalDraftDeleteTimeout);
  });
});
