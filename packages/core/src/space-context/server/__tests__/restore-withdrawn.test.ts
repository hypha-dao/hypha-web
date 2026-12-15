import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { restoreOrphanProposedSpaceContextSections } from '../mutations';

describe('restoreOrphanProposedSpaceContextSections', () => {
  it('restores proposed cards whose proposal row is already gone', async () => {
    const updates: unknown[] = [];
    const db = {
      update: () => ({
        set: (values: unknown) => {
          updates.push(values);
          return {
            where: () => ({
              returning: () => [{ id: 4, status: 'draft' }],
            }),
          };
        },
      }),
    } as unknown as Parameters<
      typeof restoreOrphanProposedSpaceContextSections
    >[1]['db'];

    const count = await restoreOrphanProposedSpaceContextSections(
      { spaceId: 95 },
      { db },
    );

    expect(count).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ proposalDocumentId: null });
  });
});
