import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  CreatedQuestDraft,
  PostedQuestUpdate,
} from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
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

const draft = (over: Partial<CreatedQuestDraft> = {}): CreatedQuestDraft => ({
  id: 42,
  spaceId: 5,
  spaceSlug: 'alpha',
  duplicate: false,
  ...over,
});

const posted = (over: Partial<PostedQuestUpdate> = {}): PostedQuestUpdate => ({
  spaceId: 5,
  questId: 77,
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  milestone: 2,
  ...over,
});

const draftArgs = {
  spaceSlug: 'alpha',
  title: 'Secret title',
  goal: 'Secret goal',
  scopeIn: ['Map the wells'],
  milestones: [{ name: 'Survey', dueDate: '2027-01-15' }],
  rewards: [{ amount: '500', token: 'HYPHA' }],
  targetDate: '2027-03-01',
};

const updateArgs = {
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  text: 'Secret progress',
  milestone: 2,
  links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
};

/** Loosely typed on purpose: tests swap in failures, which the success type would reject. */
const enabled = (
  createQuestDraft: Mock = vi.fn(async () => ({
    ok: true as const,
    data: draft(),
  })),
  postQuestUpdate: Mock = vi.fn(async () => ({
    ok: true as const,
    data: posted(),
  })),
) => {
  const made = makeDeps(
    { writesEnabled: true },
    { createQuestDraft, postQuestUpdate },
  );
  return { ...made, createQuestDraft, postQuestUpdate };
};

describe('quest writes: listing', () => {
  it('are not listed while writes are off', async () => {
    for (const over of [{}, { writesEnabled: false }]) {
      const { deps } = makeDeps(over);
      const { client, close } = await connect(deps);
      const names = (await client.listTools()).tools.map((t) => t.name);
      await close();
      expect(names).not.toContain('hypha_create_quest_draft');
      expect(names).not.toContain('hypha_update_quest_draft');
      expect(names).not.toContain('hypha_delete_quest_draft');
      expect(names).not.toContain('hypha_post_quest_update');
      expect(names).not.toContain('hypha_create_quest_task');
      expect(names).not.toContain('hypha_update_quest_task');
      expect(names).not.toContain('hypha_update_quest');
      expect(names).not.toContain('hypha_delete_quest');
    }
  });

  it('come last, as closed-world writes; delete is the destructive one', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const writes = tools.filter((t) => t.annotations?.readOnlyHint === false);
    const questWrites = writes.filter((t) => t.name.includes('_quest'));
    expect(questWrites.map((t) => t.name)).toEqual([
      'hypha_create_quest_draft',
      'hypha_update_quest_draft',
      'hypha_delete_quest_draft',
      'hypha_post_quest_update',
      'hypha_create_quest_task',
      'hypha_update_quest_task',
      'hypha_update_quest',
      'hypha_delete_quest',
    ]);
    for (const t of questWrites) {
      expect(t.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint:
          t.name === 'hypha_delete_quest' ||
          t.name === 'hypha_delete_quest_draft',
        idempotentHint:
          t.name === 'hypha_update_quest' ||
          t.name === 'hypha_update_quest_draft',
        openWorldHint: false,
      });
    }
  });
});

describe('hypha_create_quest_draft', () => {
  it('passes the fields on and returns only the id, the draft url and the duplicate flag', async () => {
    const { deps, createQuestDraft } = enabled();
    const r = await call(deps, 'hypha_create_quest_draft', draftArgs);
    expect(r.isError).toBeFalsy();
    expect(createQuestDraft).toHaveBeenCalledWith(
      expect.objectContaining(draftArgs),
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      id: 42,
      url: 'https://app.example/en/dho/alpha/quests/new?draft=42',
      spaceSlug: 'alpha',
      duplicate: false,
    });
    expect(JSON.stringify(r)).not.toContain('Secret');
  });

  it('writes one audit line with ids only, never the text', async () => {
    const { deps, logs } = enabled();
    await call(deps, 'hypha_create_quest_draft', draftArgs);
    expect(logs).toHaveLength(1);
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_create_quest_draft',
      outcome: 'ok',
      personId: 1,
      spaceId: 5,
      draftId: 42,
      duplicate: false,
      action: 'draft',
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
  });

  it('returns the earlier draft as a duplicate', async () => {
    const { deps } = enabled(
      vi.fn(async () => ({ ok: true, data: draft({ duplicate: true }) })),
    );
    const r = await call(deps, 'hypha_create_quest_draft', draftArgs);
    expect(r.structuredContent).toMatchObject({ id: 42, duplicate: true });
  });

  it.each([
    ['blank', '', null],
    [
      'a complete https link',
      'https://example.org/map',
      'https://example.org/map',
    ],
  ] as const)(
    'passes a deliverable url that is %s on to the feature',
    async (_, url, stored) => {
      const { deps, createQuestDraft } = enabled();
      const r = await call(deps, 'hypha_create_quest_draft', {
        ...draftArgs,
        deliverables: [{ name: 'Map', url }],
      });
      expect(r.isError).toBeFalsy();
      expect(createQuestDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          deliverables: [expect.objectContaining({ name: 'Map', url: stored })],
        }),
        expect.anything(),
      );
    },
  );

  it('passes named people on, by handle, never person id', async () => {
    const { deps, createQuestDraft } = enabled();
    const people = {
      lead: 'ana',
      members: [{ handle: 'bob', roleLabel: 'Engineer' }],
      milestones: [
        {
          name: 'Survey',
          dueDate: '2027-01-15',
          owner: 'ana',
          tasks: [{ title: 'Map', assignee: 'bob' }],
        },
      ],
    };
    const r = await call(deps, 'hypha_create_quest_draft', {
      ...draftArgs,
      ...people,
    });
    expect(r.isError).toBeFalsy();
    expect(createQuestDraft).toHaveBeenCalledWith(
      expect.objectContaining(people),
      expect.anything(),
    );
  });

  it.each([
    ['people are not accepted by person id', { leadPersonId: 3 }],
    [
      'a milestone owner is not accepted by person id',
      { milestones: [{ name: 'A', ownerPersonId: 3 }] },
    ],
    ['a date must be YYYY-MM-DD', { targetDate: 'next week' }],
    [
      'an amount must be a plain number',
      { rewards: [{ amount: 'lots', token: 'HYPHA' }] },
    ],
    ['a title is required', { title: '' }],
    [
      'scope items over the scope text limit together',
      { scopeIn: Array.from({ length: 25 }, () => 'x'.repeat(1000)) },
    ],
    ['a board that is not a board slug', { board: 'Not-A-Board' }],
    [
      'a deliverable url that is only a scheme',
      { deliverables: [{ name: 'Map', url: 'https://' }] },
    ],
  ])('refuses invalid input before the feature: %s', async (_, over) => {
    const { deps, createQuestDraft } = enabled();
    const r = await call(deps, 'hypha_create_quest_draft', {
      ...draftArgs,
      ...over,
    });
    expect(r.isError).toBe(true);
    expect(createQuestDraft).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'limit_reached' }, ERRORS.questDraftLimit],
    [{ code: 'forbidden' }, ERRORS.questWriteNotAllowed],
    [{ code: 'invalid_input', field: 'board' }, ERRORS.invalidBoard],
    [{ code: 'invalid_input' }, ERRORS.invalidInput],
    [{ code: 'invalid_identity' }, ERRORS.noWallet],
    [{ code: 'not_found' }, ERRORS.notFound],
    [
      { code: 'rate_limited', retryAfterSeconds: 30 },
      `${ERRORS.questDraftRateLimited} Try again in 30 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps, logs } = enabled(
      vi.fn(async () => ({ ok: false, ...refusal })),
    );
    const r = await call(deps, 'hypha_create_quest_draft', draftArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      event: 'mcp.write',
      outcome: refusal.code,
    });
  });

  it('says a timed-out draft is safe to retry with the same title and goal', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        createQuestDraft: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_create_quest_draft', draftArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questDraftTimeout);
  });
});

describe('hypha_post_quest_update', () => {
  it('passes the update on and returns the quest url and milestone, never the text', async () => {
    const { deps, postQuestUpdate } = enabled();
    const r = await call(deps, 'hypha_post_quest_update', updateArgs);
    expect(r.isError).toBeFalsy();
    expect(postQuestUpdate).toHaveBeenCalledWith(updateArgs, expect.anything());
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      url: 'https://app.example/en/dho/alpha/quests/quest/clean-water',
      milestone: 2,
    });
    expect(JSON.stringify(r)).not.toContain('Secret');
  });

  it('writes one audit line with ids only', async () => {
    const { deps, logs } = enabled();
    await call(deps, 'hypha_post_quest_update', updateArgs);
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_post_quest_update',
      outcome: 'ok',
      personId: 1,
      spaceId: 5,
      questId: 77,
      action: 'post',
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
    expect(JSON.stringify(line)).not.toContain('github');
  });

  it.each([
    [
      'a link that is not a web link',
      { links: [{ label: 'x', url: 'javascript:alert(1)' }] },
    ],
    [
      'more than 8 links',
      {
        links: Array.from({ length: 9 }, () => ({
          label: 'x',
          url: 'https://a.example',
        })),
      },
    ],
    ['an empty text', { text: '  ' }],
    ['a text over 2000 characters', { text: 'x'.repeat(2001) }],
    ['a milestone that is not a whole number', { milestone: 1.5 }],
  ])('refuses invalid input before the feature: %s', async (_, over) => {
    const { deps, postQuestUpdate } = enabled();
    const r = await call(deps, 'hypha_post_quest_update', {
      ...updateArgs,
      ...over,
    });
    expect(r.isError).toBe(true);
    expect(postQuestUpdate).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'forbidden', field: 'quest' }, ERRORS.questMemberOnly],
    [{ code: 'forbidden' }, ERRORS.questWriteNotAllowed],
    [{ code: 'archived' }, ERRORS.questArchived],
    [{ code: 'not_active' }, ERRORS.questNotActive],
    [{ code: 'invalid_input', field: 'milestone' }, ERRORS.invalidMilestone],
    [{ code: 'not_found' }, ERRORS.notFound],
    [
      { code: 'rate_limited', retryAfterSeconds: 5 },
      `${ERRORS.questUpdateRateLimited} Try again in 5 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled(
      undefined,
      vi.fn(async () => ({ ok: false, ...refusal })),
    );
    const r = await call(deps, 'hypha_post_quest_update', updateArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('says a timed-out update may have been posted and cannot be removed', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        postQuestUpdate: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_post_quest_update', updateArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questUpdateTimeout);
  });
});
