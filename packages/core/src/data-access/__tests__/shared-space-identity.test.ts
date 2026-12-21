import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const rows = vi.hoisted(() => ({
  read: vi.fn(),
}));
vi.mock('../connection', () => ({ connectionFor: () => ({}) }));
vi.mock('../../space/server/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../space/server/queries')>()),
  findSpaceHostFieldsBySlug: rows.read,
  findSpaceWithSubspacesBySlug: rows.read,
}));

import { getMyMembership } from '../../features/get-my-membership';
import { createSharedReadCtx, createSharedSourceCtx } from '../shared-context';
import {
  findSpaceHostFieldsBySlug,
  findSpaceWithSubspacesBySlug,
} from '../spaces';

const shared = createSharedReadCtx({
  channelId: 'sharing-channel',
  actor: { kind: 'visitor', address: '0x1' },
  web3SpaceId: 7,
});
const own = {
  channelId: 'own-channel',
  actor: { kind: 'user', channelId: 'own-channel' },
} as never;

describe('a slug in a shared read', () => {
  beforeEach(() => {
    rows.read.mockReset();
  });

  it.each([
    ['host fields', findSpaceHostFieldsBySlug],
    ['whole Space', findSpaceWithSubspacesBySlug],
  ])('%s: answers only with the Space that was checked', async (_n, find) => {
    for (const [web3SpaceId, found] of [
      [7, true],
      [8, false],
      [null, false],
    ] as const) {
      rows.read.mockResolvedValue({ id: 1, web3SpaceId });
      expect((await find(shared, { slug: 's' })) !== null).toBe(found);
      // The own channel has no such limit.
      expect(await find(own, { slug: 's' })).not.toBeNull();
    }
  });

  it('the context of a list finds no space by slug', async () => {
    const source = createSharedSourceCtx({
      channelId: 'sharing-channel',
      actor: { kind: 'visitor', address: '0x1' },
    });
    for (const web3SpaceId of [7, null]) {
      rows.read.mockResolvedValue({ id: 1, web3SpaceId });
      expect(
        await findSpaceHostFieldsBySlug(source as never, { slug: 's' }),
      ).toBeNull();
    }
  });

  it('a failed lookup is "try later" for my membership, and its message is not logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rows.read.mockImplementation(async () => {
      throw new Error('select from host.example');
    });
    expect(await getMyMembership({ spaceSlug: 's' }, shared)).toMatchObject({
      ok: false,
      code: 'access_check_failed',
    });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]![1]).toEqual({ name: 'Error', code: undefined });
    log.mockRestore();
  });
});
