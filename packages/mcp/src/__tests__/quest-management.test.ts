import { describe, expect, it, vi, type Mock } from 'vitest';
import type { DeletedQuest, UpdatedQuest } from '@hypha-platform/core/server';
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

const updated = (over: Partial<UpdatedQuest> = {}): UpdatedQuest => ({
  spaceId: 5,
  questId: 77,
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  status: 'active',
  updatedAt: '2026-12-11T12:00:00.000Z',
  changed: ['title'],
  ...over,
});

const deleted = (over: Partial<DeletedQuest> = {}): DeletedQuest => ({
  spaceId: 5,
  questId: 77,
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  ...over,
});

const enabled = (
  updateQuest: Mock = vi.fn(async () => ({
    ok: true as const,
    data: updated(),
  })),
  deleteQuest: Mock = vi.fn(async () => ({
    ok: true as const,
    data: deleted(),
  })),
) => {
  const made = makeDeps({ writesEnabled: true }, { updateQuest, deleteQuest });
  return { ...made, updateQuest, deleteQuest };
};

describe('hypha_update_quest', () => {
  it('passes the fields on and returns slug, url, status and changed', async () => {
    const { deps, updateQuest } = enabled();
    const r = await call(deps, 'hypha_update_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      title: 'Clean water',
      status: 'paused',
      milestones: [{ order: 2, name: 'Dig', status: 'done' }, { name: 'Pump' }],
    });
    expect(r.isError).toBeFalsy();
    expect(updateQuest).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        title: 'Clean water',
        status: 'paused',
        milestones: [
          { order: 2, name: 'Dig', status: 'done' },
          { name: 'Pump' },
        ],
      }),
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      url: 'https://app.example/en/dho/alpha/quests/quest/clean-water',
      status: 'active',
      updatedAt: '2026-12-11T12:00:00.000Z',
      changed: ['title'],
    });
  });

  it('passes the settings flags on', async () => {
    const { deps, updateQuest } = enabled();
    const r = await call(deps, 'hypha_update_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      stewardHealthSummaries: false,
      deliverablesEnabled: true,
    });
    expect(r.isError).toBeFalsy();
    expect(updateQuest).toHaveBeenCalledWith(
      expect.objectContaining({
        stewardHealthSummaries: false,
        deliverablesEnabled: true,
      }),
      expect.anything(),
    );
  });

  it('the audit line has ids and field names only', async () => {
    const { deps, logs } = enabled(
      vi.fn(async () => ({
        ok: true as const,
        data: updated({ changed: ['title', 'milestones'] }),
      })),
    );
    await call(deps, 'hypha_update_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      title: 'Secret title',
      milestones: [{ order: 1, name: 'Secret milestone' }],
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_update_quest',
      action: 'update',
      fields: 'title,milestones',
    });
    expect(JSON.stringify(line)).not.toMatch(/Secret/);
  });

  it('maps a lead-only refusal', async () => {
    const { deps } = enabled(
      vi.fn(async () => ({
        ok: false as const,
        code: 'forbidden' as const,
        field: 'lead',
      })),
    );
    const r = await call(deps, 'hypha_update_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      status: 'paused',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questLeadOnly);
  });

  it('maps a still-proposed quest', async () => {
    const { deps } = enabled(
      vi.fn(async () => ({
        ok: false as const,
        code: 'not_active' as const,
      })),
    );
    const r = await call(deps, 'hypha_update_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      title: 'Wait',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questEditNotActive);
  });

  it('maps an unknown milestone', async () => {
    const { deps } = enabled(
      vi.fn(async () => ({
        ok: false as const,
        code: 'invalid_input' as const,
        field: 'milestone',
      })),
    );
    const r = await call(deps, 'hypha_update_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      milestones: [{ order: 9, name: 'Ghost' }],
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.invalidMilestone);
  });
});

describe('hypha_delete_quest', () => {
  it('is listed last of the quest writes, as a destructive write', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const questWrites = tools.filter(
      (t) => t.annotations?.readOnlyHint === false && t.name.includes('_quest'),
    );
    expect(questWrites.at(-1)?.name).toBe('hypha_delete_quest');
    expect(questWrites.at(-1)?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    });
  });

  it('passes the slugs on and returns deleted', async () => {
    const { deps, deleteQuest } = enabled();
    const r = await call(deps, 'hypha_delete_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
    });
    expect(r.isError).toBeFalsy();
    expect(deleteQuest).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', questSlug: 'clean-water' },
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      deleted: true,
    });
  });

  it('maps a lead-only refusal and a ratified block', async () => {
    const lead = enabled(
      undefined,
      vi.fn(async () => ({
        ok: false as const,
        code: 'forbidden' as const,
        field: 'lead',
      })),
    );
    const leadResult = await call(lead.deps, 'hypha_delete_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
    });
    expect(leadResult.content[0]!.text).toBe(ERRORS.questLeadOnly);

    const blocked = enabled(
      undefined,
      vi.fn(async () => ({
        ok: false as const,
        code: 'conflict' as const,
        field: 'ratified',
      })),
    );
    const blockedResult = await call(blocked.deps, 'hypha_delete_quest', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
    });
    expect(blockedResult.content[0]!.text).toBe(ERRORS.questDeleteBlocked);
  });

  it('maps not found', async () => {
    const { deps } = enabled(
      undefined,
      vi.fn(async () => ({
        ok: false as const,
        code: 'not_found' as const,
      })),
    );
    const r = await call(deps, 'hypha_delete_quest', {
      spaceSlug: 'alpha',
      questSlug: 'missing',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.notFound);
  });
});
