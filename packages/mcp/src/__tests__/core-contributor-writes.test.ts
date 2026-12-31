import { describe, expect, it, vi, type Mock } from 'vitest';
import type { PostedCoreContributorUpdate } from '@hypha-platform/core/server';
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

const posted = (
  over: Partial<PostedCoreContributorUpdate> = {},
): PostedCoreContributorUpdate => ({
  spaceId: 5,
  personId: 7,
  spaceSlug: 'alpha',
  handle: 'ada',
  duplicate: false,
  ...over,
});

const updateArgs = {
  spaceSlug: 'alpha',
  text: 'Secret progress',
  links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
};

const enabled = (
  postCoreContributorUpdate: Mock = vi.fn(async () => ({
    ok: true as const,
    data: posted(),
  })),
) => {
  const made = makeDeps({ writesEnabled: true }, { postCoreContributorUpdate });
  return { ...made, postCoreContributorUpdate };
};

describe('core contributor writes: listing', () => {
  it('are not listed while writes are off', async () => {
    for (const over of [{}, { writesEnabled: false }]) {
      const { deps } = makeDeps(over);
      const { client, close } = await connect(deps);
      const names = (await client.listTools()).tools.map((t) => t.name);
      await close();
      expect(names).not.toContain('hypha_post_core_contributor_update');
    }
  });

  it('come after the Pipeline writes, closed-world, not idempotent', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const writes = tools.filter((t) => t.annotations?.readOnlyHint === false);
    // After the Pipeline writes; the proposal draft writes were added after it.
    const names = writes.map((t) => t.name);
    expect(names.indexOf('hypha_post_core_contributor_update')).toBe(
      names.indexOf('hypha_delete_deal') + 1,
    );
    const tool = writes.find(
      (t) => t.name === 'hypha_post_core_contributor_update',
    );
    expect(tool?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });
  });
});

describe('hypha_post_core_contributor_update', () => {
  it('posts to the signed-in person only and returns the page url, never the text', async () => {
    const { deps, postCoreContributorUpdate } = enabled();
    const r = await call(
      deps,
      'hypha_post_core_contributor_update',
      updateArgs,
    );
    expect(r.isError).toBeFalsy();
    expect(postCoreContributorUpdate).toHaveBeenCalledWith(
      updateArgs,
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      handle: 'ada',
      url: 'https://app.example/en/dho/alpha/core-contributors/person/ada',
    });
    expect(JSON.stringify(r)).not.toContain('Secret');
  });

  it('does not accept a handle: nobody can post on someone else', async () => {
    const { deps, postCoreContributorUpdate } = enabled();
    const r = await call(deps, 'hypha_post_core_contributor_update', {
      ...updateArgs,
      handle: 'bob',
    });
    expect(r.isError).toBe(true);
    expect(postCoreContributorUpdate).not.toHaveBeenCalled();
  });

  it('writes one audit line with ids only, never the text', async () => {
    const { deps, logs } = enabled();
    await call(deps, 'hypha_post_core_contributor_update', updateArgs);
    expect(logs).toHaveLength(1);
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_post_core_contributor_update',
      outcome: 'ok',
      personId: 1,
      spaceId: 5,
      duplicate: false,
      action: 'post',
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
    expect(JSON.stringify(line)).not.toContain('github');
  });

  it('records duplicate on the audit line of a reused post', async () => {
    const post = vi.fn(async () => ({
      ok: true as const,
      data: posted({ duplicate: true }),
    }));
    const { deps, logs } = enabled(post);
    await call(deps, 'hypha_post_core_contributor_update', updateArgs);
    expect(buildToolLogLine(logs[0]!)).toMatchObject({ duplicate: true });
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
  ])('refuses invalid input before the feature: %s', async (_, over) => {
    const { deps, postCoreContributorUpdate } = enabled();
    const r = await call(deps, 'hypha_post_core_contributor_update', {
      ...updateArgs,
      ...over,
    });
    expect(r.isError).toBe(true);
    expect(postCoreContributorUpdate).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'forbidden', field: 'role' }, ERRORS.coreContributorRoleOnly],
    [{ code: 'forbidden' }, ERRORS.coreContributorWriteNotAllowed],
    [{ code: 'not_found' }, ERRORS.notFound],
    [
      { code: 'rate_limited', retryAfterSeconds: 5 },
      `${ERRORS.coreContributorUpdateRateLimited} Try again in 5 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled(
      vi.fn(async () => ({ ok: false as const, ...refusal } as never)),
    );
    const r = await call(
      deps,
      'hypha_post_core_contributor_update',
      updateArgs,
    );
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('says a timed-out update may have been posted and cannot be removed', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        postCoreContributorUpdate: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(
      deps,
      'hypha_post_core_contributor_update',
      updateArgs,
    );
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.coreContributorUpdateTimeout);
  });
});
