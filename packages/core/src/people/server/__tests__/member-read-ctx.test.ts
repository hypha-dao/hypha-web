import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: vi.fn(),
}));
vi.mock('../../../common/server/get-db', () => ({ getDb: vi.fn() }));
vi.mock('../queries', () => ({ findPersonBySub: vi.fn(), findSelf: vi.fn() }));

import { HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';

import { isGrantAwareCaller, isSpaceChosen } from '../../../access/policy';
import { memberReadCtx } from '../resolve-person-from-auth-token';

const WALLET = '0x00000000000000000000000000000000000000aa';

describe('memberReadCtx', () => {
  it("is the member themselves in Hypha's own channel, with no app in between", () => {
    const person = { id: 7, address: ` ${WALLET} ` } as never;
    const ctx = memberReadCtx(person);

    expect(ctx.channelId).toBe(HYPHA_CHANNEL_ID);
    expect(ctx.actor).toEqual({
      kind: 'user',
      person,
      address: WALLET,
      channelId: HYPHA_CHANNEL_ID,
    });
    // No connected app: no grant narrows what the member may see.
    expect(isGrantAwareCaller(ctx.actor)).toBe(false);
    expect(isSpaceChosen(ctx.actor, 123)).toBe(true);
  });

  it('has no address for a member without a wallet', () => {
    for (const address of [null, undefined, '', '  ']) {
      const ctx = memberReadCtx({ id: 7, address } as never);
      expect(ctx.actor.kind === 'user' && ctx.actor.address).toBeNull();
    }
  });
});
