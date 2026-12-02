import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const post = vi.fn();
vi.mock('../../space-quests/server/mutations', () => ({
  postSpaceQuestUpdate: (...a: unknown[]) => post(...a),
}));
/** A transaction like the driver's: commits when the callback returns, rolls back when it throws. */
const state = vi.hoisted(() => ({ committed: 0, rolledBack: 0 }));
vi.mock('../connection', () => ({
  connectionFor: () => ({
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      try {
        const value = await fn({ tx: true });
        state.committed += 1;
        return value;
      } catch (error) {
        state.rolledBack += 1;
        throw error;
      }
    },
  }),
}));

import { storeQuestUpdate } from '../quests';

const ctx = { origin: { kind: 'mcp' } } as never;
const args = { spaceSlug: 's', questSlug: 'q' } as never;

describe('storeQuestUpdate', () => {
  beforeEach(() => {
    post.mockReset();
    state.committed = 0;
    state.rolledBack = 0;
  });

  it('commits a posted update, run on the transaction with the origin', async () => {
    post.mockResolvedValue({ ok: true, quest: { id: 1 } });
    expect(await storeQuestUpdate(ctx, args)).toEqual({
      ok: true,
      quest: { id: 1 },
    });
    expect(post).toHaveBeenCalledWith(args, {
      db: { tx: true },
      origin: { kind: 'mcp' },
    });
    expect(state).toEqual({ committed: 1, rolledBack: 0 });
  });

  it('rolls back when the reload after the insert misses, and still answers not_found', async () => {
    post.mockResolvedValue({ ok: false, error: 'not_found' });
    expect(await storeQuestUpdate(ctx, args)).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(state).toEqual({ committed: 0, rolledBack: 1 });
  });

  it('rolls back and rethrows a thrown error', async () => {
    post.mockRejectedValue(new Error('db down'));
    await expect(storeQuestUpdate(ctx, args)).rejects.toThrow('db down');
    expect(state).toEqual({ committed: 0, rolledBack: 1 });
  });
});
