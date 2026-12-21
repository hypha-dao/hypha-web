import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  createAccountProfile: vi.fn(),
  verifyPrivyAuthToken: vi.fn(),
}));

// The real limiter pieces, without the whole server barrel.
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import(
    '../../../../../../../../../../packages/core/src/features/write-guards'
  )),
  ...mocks,
  connectionFor: () => 'db-sentinel',
}));
vi.mock('@web/lib/bank-customers/authenticate-bank-customer-request', () => ({
  extractBearerToken: (request: Request) =>
    request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? null,
}));

import { POST } from '../route';

/** The token stands for the account, so each test can use an account of its own. */
const post = (account: string | null, body = '{"firstName":"Ada"}') =>
  POST(
    new NextRequest('http://localhost/api/v1/people/me/profile', {
      method: 'POST',
      headers: account ? { Authorization: `Bearer ${account}` } : {},
      body,
    }),
  );
const profile = { id: 7, slug: 'ada', nickname: 'Ada', name: 'Ada' };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verifyPrivyAuthToken.mockImplementation(async (token: string) =>
    token === 'expired'
      ? { ok: false, reason: 'expired' }
      : { ok: true, userId: `did:privy:${token}` },
  );
  mocks.createAccountProfile.mockResolvedValue({
    ok: true,
    value: { created: true, profile },
  });
});

describe('POST /api/v1/people/me/profile', () => {
  it.each([null, 'expired'])('refuses the token %j', async (token) => {
    expect((await post(token)).status).toBe(401);
    expect(mocks.createAccountProfile).not.toHaveBeenCalled();
  });

  it('acts for the account of the token only', async () => {
    const res = await post('a', '{"firstName":"Ada","sub":"did:privy:other"}');
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ created: true, profile });
    expect(mocks.createAccountProfile).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'did:privy:a' }),
      { db: 'db-sentinel' },
    );
  });

  it('answers 200 for a profile that was already there', async () => {
    mocks.createAccountProfile.mockResolvedValue({
      ok: true,
      value: { created: false, profile },
    });
    expect((await post('b')).status).toBe(200);
  });

  it.each([
    ['invalid_profile', 400],
    ['email_required', 422],
    ['email_taken', 409],
    ['wallet_not_ready', 409],
    ['account_lookup_failed', 503],
  ])('answers %s with %i', async (error, status) => {
    mocks.createAccountProfile.mockResolvedValue({ ok: false, error });
    const res = await post('c');
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });

  it('refuses a body that is not JSON', async () => {
    const res = await post('d', 'nope');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_json' });
  });

  it('limits the attempts of one account, not of others', async () => {
    for (let n = 0; n < 20; n += 1) {
      expect((await post('loop')).status).toBe(201);
    }
    const refused = await post('loop');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(mocks.createAccountProfile).toHaveBeenCalledTimes(20);
    expect((await post('calm')).status).toBe(201);
  });

  it('does not put the query parameters of a failure in the answer or the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.createAccountProfile.mockRejectedValue(
      new Error('Failed query: params: personal-data-sentinel', {
        cause: new Error('connection lost'),
      }),
    );
    const res = await post('e');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      'personal-data-sentinel',
    );
  });
});
