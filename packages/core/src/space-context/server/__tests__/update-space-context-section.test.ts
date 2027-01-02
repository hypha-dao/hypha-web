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

import { updateSpaceContextSection } from '../mutations';

function sectionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 4,
    spaceId: 95,
    sectionKey: 'custom-abc123',
    title: 'Shared source',
    markdown: 'Original.',
    status: 'draft',
    version: 4,
    proposalDocumentId: null,
    ratifiedDocumentId: null,
    ratifiedAt: null,
    ratifiedMarkdown: null,
    pendingChange: 'add',
    removedAt: null,
    chatRoomId: null,
    updatedByPersonId: 7,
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

describe('updateSpaceContextSection atomic patch', () => {
  beforeEach(() => {
    findSpaceShellBySlug.mockReset();
    findSpaceShellBySlug.mockResolvedValue({ id: 95, slug: 'alpha' });
    listSpaceContextSections.mockReset();
    listSpaceContextSections.mockResolvedValue({ sections: [] });
  });

  it('rolls back the draft when suggesting removal of an add-pending section is refused', async () => {
    const row = sectionRow();
    const db = {
      select: () => query([row]),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          if (typeof values.markdown === 'string') {
            row.markdown = values.markdown;
            row.version = Number(row.version) + 1;
          }
          return {
            where: () => ({
              returning: () => [{ ...row }],
            }),
          };
        },
      }),
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const snapshot = {
          markdown: row.markdown,
          version: row.version,
          pendingChange: row.pendingChange,
        };
        try {
          return await fn(db);
        } catch (error) {
          row.markdown = snapshot.markdown;
          row.version = snapshot.version;
          row.pendingChange = snapshot.pendingChange;
          throw error;
        }
      },
    } as never;

    const result = await updateSpaceContextSection(
      {
        spaceSlug: 'alpha',
        sectionKey: 'custom-abc123',
        markdown: 'Changed.',
        pendingChange: 'remove',
        personId: 7,
      },
      { db },
    );

    expect(result).toEqual({ ok: false, error: 'not_allowed' });
    expect(row.markdown).toBe('Original.');
    expect(row.version).toBe(4);
    expect(row.pendingChange).toBe('add');
  });
});
