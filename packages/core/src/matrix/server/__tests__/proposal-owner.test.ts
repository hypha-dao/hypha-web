import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: {},
}));

import { findProposalOwner } from '../room-records';

const dbWith = (rows: object[]) =>
  ({
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => rows }) }),
    }),
  } as never);

const owner = (title: string | null, label = 'Invite') =>
  findProposalOwner(
    { documentSlug: 'p' },
    { db: dbWith([{ spaceId: 3, creatorId: 42, title, label }]) },
  );

describe('findProposalOwner', () => {
  it('names the person who created the proposal', async () => {
    expect(await owner('Invite Member')).toEqual({
      spaceId: 3,
      creatorId: 42,
      joinRequest: true,
    });
    expect((await owner('Plan', 'Funding'))!.joinRequest).toBe(false);
  });

  it('names no person for a request a space made', async () => {
    expect(await owner('Invite Space')).toEqual({
      spaceId: 3,
      creatorId: null,
      joinRequest: true,
    });
  });

  it('keeps the person when only the title matches', async () => {
    expect((await owner('Invite Space', 'Funding'))!.creatorId).toBe(42);
  });

  it('answers null for a proposal that is not there', async () => {
    expect(
      await findProposalOwner({ documentId: 1 }, { db: dbWith([]) }),
    ).toBeNull();
  });
});
