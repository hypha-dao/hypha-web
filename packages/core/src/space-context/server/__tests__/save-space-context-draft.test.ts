import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const findSpaceShellBySlug = vi.hoisted(() => vi.fn());
const listSpaceContextSections = vi.hoisted(() => vi.fn());

vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug,
}));
vi.mock('../queries', () => ({
  listSpaceContextSections,
}));

import { saveSpaceContextSectionDraft } from '../mutations';

function sectionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 4,
    spaceId: 95,
    sectionKey: 'mission',
    title: null,
    markdown: 'A',
    status: 'proposed',
    version: 1,
    proposalDocumentId: null,
    ratifiedDocumentId: null,
    ratifiedAt: null,
    ratifiedMarkdown: null,
    pendingChange: null,
    removedAt: null,
    chatRoomId: null,
    updatedByPersonId: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function query(rows: unknown[]) {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    then: (
      resolve: (value: unknown[]) => unknown,
      reject?: (error: unknown) => unknown,
    ) => Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
}

describe('saveSpaceContextSectionDraft orphan heal', () => {
  beforeEach(() => {
    findSpaceShellBySlug.mockReset();
    findSpaceShellBySlug.mockResolvedValue({ id: 95, slug: 'hypha-platform' });
    listSpaceContextSections.mockReset();
    listSpaceContextSections.mockResolvedValue({ sections: [] });
  });

  it('heals a stored proposed row with a null proposal id before saving', async () => {
    const row = sectionRow({ markdown: 'A' });
    const db = {
      select: () => query([row]),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          if (values.proposalDocumentId === null) {
            row.status = (row.markdown ?? '').trim() ? 'draft' : 'not_started';
            row.proposalDocumentId = null;
          }
          if (typeof values.markdown === 'string') {
            row.markdown = values.markdown;
            row.status = 'draft';
          }
          return {
            where: () => ({
              returning: () => [{ ...row }],
            }),
          };
        },
      }),
    } as never;

    const result = await saveSpaceContextSectionDraft(
      {
        spaceSlug: 'hypha-platform',
        sectionKey: 'mission',
        markdown: 'A new idea from chat.',
      },
      { db },
    );

    expect(result).toMatchObject({
      ok: true,
      section: { markdown: 'A new idea from chat.', status: 'draft' },
    });
  });

  it('still refuses a proposed row whose proposal is linked', async () => {
    const row = sectionRow({ proposalDocumentId: 6120 });
    const updates: unknown[] = [];
    const db = {
      select: () => query([row]),
      update: () => ({
        set: (values: unknown) => {
          updates.push(values);
          return {
            where: () => ({
              returning: () => [],
            }),
          };
        },
      }),
    } as never;

    const result = await saveSpaceContextSectionDraft(
      {
        spaceSlug: 'hypha-platform',
        sectionKey: 'mission',
        markdown: 'A new idea from chat.',
      },
      { db },
    );

    expect(result).toEqual({ ok: false, error: 'on_voting' });
    expect(updates).toEqual([]);
  });
});
