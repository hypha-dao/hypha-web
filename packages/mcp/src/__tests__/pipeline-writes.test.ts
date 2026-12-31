import { describe, expect, it, vi, type Mock } from 'vitest';
import type { CreatedDeal, UpdatedDeal } from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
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

const created = (over: Partial<CreatedDeal> = {}): CreatedDeal =>
  ({
    spaceId: 5,
    spaceSlug: 'alpha',
    dealId: 42,
    title: 'Wind farm',
    track: 'Sales',
    trackName: 'Sales',
    stage: 'Identified',
    stageName: 'Identified',
    terminal: null,
    status: 'active',
    priority: 'medium',
    value: 0,
    currency: '€',
    successRate: 5,
    successRateOverride: null,
    country: null,
    region: 'Benelux',
    blocked: false,
    blockerReason: null,
    nextAction: null,
    nextActionDate: null,
    notes: 'Secret note',
    tags: [],
    owner: { handle: 'ada', name: 'Ada Lovelace' },
    accountManager: null,
    team: [],
    contacts: [],
    contactPerson: null,
    linkedinUrl: null,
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
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
    ...over,
  } as CreatedDeal);

const updated = (over: Partial<UpdatedDeal> = {}): UpdatedDeal =>
  ({
    ...created(),
    fields: ['stage'],
    stage: 'Qualified',
    stageName: 'Qualified',
    ...over,
  } as UpdatedDeal);

const WRITE_NAMES = [
  'hypha_create_deal',
  'hypha_update_deal',
  'hypha_delete_deal',
] as const;

const enabled = (features: Record<string, Mock> = {}) => {
  const createDeal: Mock =
    features.createDeal ??
    vi.fn(async () => ({ ok: true as const, data: created() }));
  const updateDeal: Mock =
    features.updateDeal ??
    vi.fn(async () => ({ ok: true as const, data: updated() }));
  const deleteDeal: Mock =
    features.deleteDeal ??
    vi.fn(async () => ({
      ok: true as const,
      data: { spaceId: 5, dealId: 42, spaceSlug: 'alpha' },
    }));
  const made = makeDeps(
    { writesEnabled: true },
    { createDeal, updateDeal, deleteDeal },
  );
  return { ...made, createDeal, updateDeal, deleteDeal };
};

describe('Pipeline writes: listing', () => {
  it('are not listed while writes are off', async () => {
    for (const over of [{}, { writesEnabled: false }]) {
      const { deps } = makeDeps(over);
      const { client, close } = await connect(deps);
      const names = (await client.listTools()).tools.map((t) => t.name);
      await close();
      for (const name of WRITE_NAMES) expect(names).not.toContain(name);
    }
  });

  it('come last, as closed-world writes; delete is the destructive one; update is idempotent', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const writes = tools.filter((t) => t.annotations?.readOnlyHint === false);
    const pipeline = writes.filter((t) => t.name.includes('_deal'));
    expect(pipeline.map((t) => t.name)).toEqual([...WRITE_NAMES]);
    expect(pipeline.at(-1)?.name).toBe('hypha_delete_deal');
    for (const t of pipeline) {
      expect(t.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: t.name === 'hypha_delete_deal',
        idempotentHint: t.name === 'hypha_update_deal',
        openWorldHint: false,
      });
    }
  });
});

describe('hypha_create_deal', () => {
  it('passes a new opportunity on and returns a url, never emails or the notes in the audit line', async () => {
    const { deps, createDeal, logs } = enabled();
    const r = await call(deps, 'hypha_create_deal', {
      spaceSlug: 'alpha',
      title: 'Wind farm',
      track: 'Sales',
      stage: 'Identified',
    });
    expect(r.isError).toBeFalsy();
    expect(createDeal).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        title: 'Wind farm',
        track: 'Sales',
        stage: 'Identified',
      }),
      caller,
    );
    expect(r.structuredContent).toMatchObject({
      dealId: 42,
      url: 'https://app.example/en/dho/alpha/pipeline/deal/42',
      userText: { title: 'Wind farm' },
    });
    expect(r.structuredContent).not.toHaveProperty('spaceSlug');
    expect(JSON.stringify(r.structuredContent)).not.toMatch(
      /"(id|spaceId|email)"/,
    );
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_create_deal',
      outcome: 'ok',
      action: 'create',
      personId: 1,
      spaceId: 5,
      dealId: 42,
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.pipelineWriteNotAllowed],
    [{ code: 'invalid_input', field: 'track' }, ERRORS.invalidTrack],
    [{ code: 'invalid_input', field: 'stage' }, ERRORS.invalidStage],
    [{ code: 'not_found' }, ERRORS.notFound],
    [
      { code: 'rate_limited', retryAfterSeconds: 12 },
      `${ERRORS.pipelineCreateRateLimited} Try again in 12 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled({
      createDeal: vi.fn(async () => ({ ok: false, ...refusal })),
    });
    const r = await call(deps, 'hypha_create_deal', {
      spaceSlug: 'alpha',
      title: 'Wind farm',
      track: 'Sales',
      stage: 'Identified',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });
});

describe('hypha_update_deal', () => {
  it('passes the fields on and lists only those names in the audit line', async () => {
    const { deps, updateDeal, logs } = enabled();
    const r = await call(deps, 'hypha_update_deal', {
      spaceSlug: 'alpha',
      dealId: 42,
      stage: 'Qualified',
    });
    expect(r.isError).toBeFalsy();
    expect(updateDeal).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', dealId: 42, stage: 'Qualified' },
      caller,
    );
    expect(r.structuredContent).toMatchObject({
      dealId: 42,
      fields: ['stage'],
      url: 'https://app.example/en/dho/alpha/pipeline/deal/42',
    });
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      event: 'mcp.write',
      action: 'update',
      fields: 'stage',
      dealId: 42,
      spaceId: 5,
    });
  });

  it('maps an empty patch', async () => {
    const { deps } = enabled({
      updateDeal: vi.fn(async () => ({
        ok: false as const,
        code: 'invalid_input' as const,
        field: 'empty',
      })),
    });
    expect(
      (
        await call(deps, 'hypha_update_deal', {
          spaceSlug: 'alpha',
          dealId: 42,
          title: 'x',
        })
      ).content[0]!.text,
    ).toBe(ERRORS.pipelinePatchEmpty);
  });
});

describe('hypha_delete_deal', () => {
  it('deletes the opportunity and returns deleted', async () => {
    const { deps, deleteDeal } = enabled();
    const r = await call(deps, 'hypha_delete_deal', {
      spaceSlug: 'alpha',
      dealId: 42,
    });
    expect(r.isError).toBeFalsy();
    expect(deleteDeal).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', dealId: 42 },
      caller,
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      dealId: 42,
      deleted: true,
    });
  });
});
