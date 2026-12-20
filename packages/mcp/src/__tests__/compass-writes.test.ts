import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  CreatedCompassSection,
  UpdatedCompassSection,
} from '@hypha-platform/core/server';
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

const section = (
  over: Partial<CreatedCompassSection> = {},
): CreatedCompassSection => ({
  spaceId: 5,
  spaceSlug: 'alpha',
  key: 'custom-abc123',
  status: 'draft',
  pendingChange: 'add',
  isCustom: true,
  version: 1,
  hasDraftChanges: true,
  proposable: true,
  discussion: 'not_ready',
  proposal: null,
  ratified: null,
  updatedAt: '2026-12-15T00:00:00.000Z',
  contributorCount: 1,
  title: 'Shared source',
  officialMarkdown: null,
  draftMarkdown: 'Secret draft',
  lastEditorName: 'Ada',
  ...over,
});

const updated = (
  over: Partial<UpdatedCompassSection> = {},
): UpdatedCompassSection => ({
  ...section(),
  fields: ['markdown'],
  ...over,
});

const comment = (over: Record<string, unknown> = {}) => ({
  spaceId: 5,
  sectionId: 42,
  spaceSlug: 'alpha',
  sectionKey: 'mission',
  messageId: '$sent',
  duplicate: false,
  joined: false,
  started: false,
  ...over,
});

const WRITE_NAMES = [
  'hypha_create_compass_section',
  'hypha_update_compass_section',
  'hypha_delete_compass_section',
  'hypha_comment_compass_section',
] as const;

/** Loosely typed on purpose: tests swap in failures, which the success type would reject. */
const enabled = (features: Record<string, Mock> = {}) => {
  const createCompassSection: Mock =
    features.createCompassSection ??
    vi.fn(async () => ({ ok: true as const, data: section() }));
  const updateCompassSection: Mock =
    features.updateCompassSection ??
    vi.fn(async () => ({ ok: true as const, data: updated() }));
  const deleteCompassSection: Mock =
    features.deleteCompassSection ??
    vi.fn(async () => ({
      ok: true as const,
      data: {
        spaceId: 5,
        spaceSlug: 'alpha',
        sectionKey: 'custom-abc123',
        deleted: true as const,
      },
    }));
  const commentCompassSection: Mock =
    features.commentCompassSection ??
    vi.fn(async () => ({ ok: true as const, data: comment() }));
  const made = makeDeps(
    { writesEnabled: true },
    {
      createCompassSection,
      updateCompassSection,
      deleteCompassSection,
      commentCompassSection,
    },
  );
  return {
    ...made,
    createCompassSection,
    updateCompassSection,
    deleteCompassSection,
    commentCompassSection,
  };
};

describe('Compass writes: listing', () => {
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
    const compass = writes.filter((t) => t.name.includes('_compass_'));
    expect(compass.map((t) => t.name)).toEqual([...WRITE_NAMES]);
    expect(
      writes.filter((t) => t.name.includes('_compass_')).at(-1)?.name,
    ).toBe('hypha_comment_compass_section');
    for (const t of compass) {
      expect(t.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: t.name === 'hypha_delete_compass_section',
        idempotentHint: t.name === 'hypha_update_compass_section',
        openWorldHint: false,
      });
    }
  });
});

describe('hypha_create_compass_section', () => {
  it('passes a new section on and returns urls, never internal ids or the draft text in the audit line', async () => {
    const { deps, createCompassSection, logs } = enabled();
    const r = await call(deps, 'hypha_create_compass_section', {
      spaceSlug: 'alpha',
      title: 'Shared source',
      markdown: 'Secret draft',
    });
    expect(r.isError).toBeFalsy();
    expect(createCompassSection).toHaveBeenCalledWith(
      {
        spaceSlug: 'alpha',
        title: 'Shared source',
        markdown: 'Secret draft',
      },
      caller,
    );
    expect(r.structuredContent).toMatchObject({
      key: 'custom-abc123',
      spaceSlug: 'alpha',
      url: 'https://app.example/en/dho/alpha/compass?section=custom-abc123',
      proposeUrl:
        'https://app.example/en/dho/alpha/compass/create?sections=custom-abc123',
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(/"(id|spaceId)"/);
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_create_compass_section',
      outcome: 'ok',
      action: 'create',
      personId: 1,
      spaceId: 5,
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
  });

  it('restores a removed section by key', async () => {
    const { deps, createCompassSection } = enabled();
    const r = await call(deps, 'hypha_create_compass_section', {
      spaceSlug: 'alpha',
      restoreSectionKey: 'custom-abc123',
    });
    expect(r.isError).toBeFalsy();
    expect(createCompassSection).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', restoreSectionKey: 'custom-abc123' },
      caller,
    );
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.compassWriteNotAllowed],
    [{ code: 'forbidden', field: 'section' }, ERRORS.compassNotAllowed],
    [{ code: 'conflict', field: 'on_voting' }, ERRORS.compassOnVoting],
    [{ code: 'conflict', field: 'removed' }, ERRORS.compassRemoved],
    [{ code: 'invalid_input', field: 'title' }, ERRORS.compassTitle],
    [{ code: 'not_found' }, ERRORS.notFound],
    [
      { code: 'rate_limited', retryAfterSeconds: 12 },
      `${ERRORS.compassCreateRateLimited} Try again in 12 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled({
      createCompassSection: vi.fn(async () => ({ ok: false, ...refusal })),
    });
    const r = await call(deps, 'hypha_create_compass_section', {
      spaceSlug: 'alpha',
      title: 'Shared source',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('says a timed-out create is unsafe to retry blindly', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        createCompassSection: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_create_compass_section', {
      spaceSlug: 'alpha',
      title: 'Shared source',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.compassCreateTimeout);
  });
});

describe('hypha_update_compass_section', () => {
  it('passes the fields on and lists only those names in the audit line', async () => {
    const { deps, updateCompassSection, logs } = enabled({
      updateCompassSection: vi.fn(async () => ({
        ok: true as const,
        data: updated({
          fields: ['markdown', 'pendingChange'],
          pendingChange: 'remove',
        }),
      })),
    });
    const r = await call(deps, 'hypha_update_compass_section', {
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      markdown: 'Secret draft',
      pendingChange: 'remove',
    });
    expect(r.isError).toBeFalsy();
    expect(updateCompassSection).toHaveBeenCalledWith(
      {
        spaceSlug: 'alpha',
        sectionKey: 'mission',
        markdown: 'Secret draft',
        pendingChange: 'remove',
      },
      caller,
    );
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      event: 'mcp.write',
      action: 'update',
      fields: 'markdown,pendingChange',
      spaceId: 5,
    });
    expect(JSON.stringify(logs[0])).not.toContain('Secret');
  });

  it('maps an empty patch and a section on voting', async () => {
    const empty = enabled({
      updateCompassSection: vi.fn(async () => ({
        ok: false as const,
        code: 'invalid_input' as const,
        field: 'empty',
      })),
    });
    expect(
      (
        await call(empty.deps, 'hypha_update_compass_section', {
          spaceSlug: 'alpha',
          sectionKey: 'mission',
          markdown: 'x',
        })
      ).content[0]!.text,
    ).toBe(ERRORS.compassPatchEmpty);
    const voting = enabled({
      updateCompassSection: vi.fn(async () => ({
        ok: false as const,
        code: 'conflict' as const,
        field: 'on_voting',
      })),
    });
    expect(
      (
        await call(voting.deps, 'hypha_update_compass_section', {
          spaceSlug: 'alpha',
          sectionKey: 'mission',
          markdown: 'x',
        })
      ).content[0]!.text,
    ).toBe(ERRORS.compassOnVoting);
  });
});

describe('hypha_delete_compass_section', () => {
  it('withdraws a suggested addition and returns deleted', async () => {
    const { deps, deleteCompassSection } = enabled();
    const r = await call(deps, 'hypha_delete_compass_section', {
      spaceSlug: 'alpha',
      sectionKey: 'custom-abc123',
    });
    expect(r.isError).toBeFalsy();
    expect(deleteCompassSection).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', sectionKey: 'custom-abc123' },
      caller,
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      sectionKey: 'custom-abc123',
      deleted: true,
    });
  });

  it('maps not allowed on an official section', async () => {
    const { deps } = enabled({
      deleteCompassSection: vi.fn(async () => ({
        ok: false as const,
        code: 'forbidden' as const,
        field: 'section',
      })),
    });
    const r = await call(deps, 'hypha_delete_compass_section', {
      spaceSlug: 'alpha',
      sectionKey: 'mission',
    });
    expect(r.content[0]!.text).toBe(ERRORS.compassNotAllowed);
  });
});

describe('hypha_comment_compass_section', () => {
  it('sends the text as given and returns the section url, never the text in the audit line', async () => {
    const { deps, commentCompassSection, logs } = enabled();
    const r = await call(deps, 'hypha_comment_compass_section', {
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      text: 'Secret words',
    });
    expect(commentCompassSection).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', sectionKey: 'mission', text: 'Secret words' },
      caller,
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      url: 'https://app.example/en/dho/alpha/compass?section=mission',
      messageId: '$sent',
      duplicate: false,
      joined: false,
      started: false,
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      action: 'comment',
      personId: 1,
      spaceId: 5,
      sectionId: 42,
      duplicate: false,
      discussionStarted: false,
    });
    expect(JSON.stringify(line)).not.toMatch(/Secret|\$sent/);
  });

  it('reports when this call started the discussion', async () => {
    const { deps, logs } = enabled({
      commentCompassSection: vi.fn(async () => ({
        ok: true as const,
        data: comment({ started: true, joined: true }),
      })),
    });
    const r = await call(deps, 'hypha_comment_compass_section', {
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      text: 'First',
    });
    expect(r.structuredContent).toMatchObject({ started: true, joined: true });
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      discussionStarted: true,
    });
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.compassWriteNotAllowed],
    [
      { code: 'discussion_unavailable', field: 'not_started' },
      ERRORS.compassDiscussion.not_started,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'no_account',
      },
      ERRORS.compassNotLinked.no_account,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'session_failed',
      },
      ERRORS.compassNotLinked.session_failed,
    ],
    [
      {
        code: 'discussion_unavailable',
        field: 'not_linked',
        reason: 'environment_unknown',
      },
      ERRORS.compassNotLinked.unmatched,
    ],
    [
      { code: 'rate_limited', retryAfterSeconds: 9 },
      `${ERRORS.commentRateLimited} Try again in 9 seconds.`,
    ],
  ])('maps a refusal (%o) to Compass wording', async (refusal, text) => {
    const { deps } = enabled({
      commentCompassSection: vi.fn(async () => ({ ok: false, ...refusal })),
    });
    const r = await call(deps, 'hypha_comment_compass_section', {
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      text: 'Hello',
    });
    expect(r.content[0]!.text).toBe(text);
    expect(r.content[0]!.text).not.toMatch(/signal/i);
  });
});
