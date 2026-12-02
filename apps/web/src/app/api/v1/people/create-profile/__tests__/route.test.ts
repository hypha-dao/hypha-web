import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPrivySmartWalletAddress: vi.fn(),
  saveSignupProfile: vi.fn(),
}));

// The barrels pull in the whole core package; load only the real modules the
// route needs: the sign-up schema and the wallet rule.
const { CORE } = vi.hoisted(() => ({
  CORE: '../../../../../../../../../packages/core/src',
}));
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await vi.importActual<object>(`${CORE}/people/server/signup-wallet`)),
  ...mocks,
}));
// The real sign-up schema loads the client barrel and its server-only
// imports; the route only needs it to pass the body through.
vi.mock('@hypha-platform/core/client', async () => {
  const { z } = await import('zod');
  return {
    schemaSignupPerson: z
      .object({ address: z.string().optional() })
      .passthrough(),
  };
});
vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));

import { POST } from '../route';

const LINKED = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const OTHER = '0x1111111111111111111111111111111111111111';

const body = (address?: string) => ({
  name: 'Ada',
  surname: 'Lovelace',
  nickname: 'ada',
  primaryOrientation: 'member',
  ...(address === undefined ? {} : { address }),
});

const post = (payload: unknown) =>
  POST(
    new NextRequest('http://localhost/api/v1/people/create-profile', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.verifyPrivyAuthToken.mockResolvedValue({
    ok: true,
    userId: 'did:privy:ada',
  });
  mocks.findPrivySmartWalletAddress.mockResolvedValue({
    ok: true,
    address: LINKED,
  });
  mocks.saveSignupProfile.mockImplementation(async (person) => person);
});

describe('POST /api/v1/people/create-profile wallet address', () => {
  it('stores the wallet linked to the signed-in account', async () => {
    const res = await post(body(LINKED.toLowerCase()));
    expect(res.status).toBe(201);
    expect(mocks.findPrivySmartWalletAddress).toHaveBeenCalledWith(
      'did:privy:ada',
    );
    expect(mocks.saveSignupProfile).toHaveBeenCalledWith(
      expect.objectContaining({ address: LINKED, sub: 'did:privy:ada' }),
      expect.anything(),
    );
  });

  it('stores the linked wallet when the browser sends none', async () => {
    const res = await post(body());
    expect(res.status).toBe(201);
    expect(mocks.saveSignupProfile).toHaveBeenCalledWith(
      expect.objectContaining({ address: LINKED }),
      expect.anything(),
    );
  });

  it('refuses an address that is not the linked wallet, saving nothing', async () => {
    const res = await post(body(OTHER));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'wallet_mismatch' });
    expect(mocks.saveSignupProfile).not.toHaveBeenCalled();
  });

  it('refuses when the account has no wallet yet', async () => {
    mocks.findPrivySmartWalletAddress.mockResolvedValue({
      ok: true,
      address: null,
    });
    const res = await post(body());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'wallet_not_ready' });
    expect(mocks.saveSignupProfile).not.toHaveBeenCalled();
  });

  it('refuses when the wallet lookup fails, instead of saving without one', async () => {
    mocks.findPrivySmartWalletAddress.mockResolvedValue({
      ok: false,
      reason: 'timeout',
    });
    const res = await post(body(LINKED));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'wallet_lookup_failed' });
    expect(mocks.saveSignupProfile).not.toHaveBeenCalled();
  });

  it('does not look up a wallet for an unverified token', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({ ok: false, reason: 'bad' });
    const res = await post(body(LINKED));
    expect(res.status).toBe(401);
    expect(mocks.findPrivySmartWalletAddress).not.toHaveBeenCalled();
  });

  it('reports a re-submit that would change the wallet as a mismatch', async () => {
    mocks.saveSignupProfile.mockRejectedValue(
      new Error('wallet_address_change'),
    );
    const res = await post(body(LINKED));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('wallet_mismatch');
  });

  it('reports a wallet already held by another profile', async () => {
    mocks.saveSignupProfile.mockRejectedValue(
      new Error('duplicate key value violates unique constraint', {
        cause: new Error('people_web3_address_lower_unique'),
      }),
    );
    const res = await post(body(LINKED));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('wallet_taken');
  });
});
