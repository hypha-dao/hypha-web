import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const ISSUER = 'https://auth.example.org';
const OP = 'op_01jfz5k2m3n4p5q6r7s8t9v0wx';
const SUB = 'did:privy:alice';

const state = vi.hoisted(() => ({
  apiConfigured: true,
  enabled: true,
  session: null as null | { user: { id: string; name: string } },
  allowed: true,
}));
const features = vi.hoisted(() => ({
  approveOperation: vi.fn(),
  cancelOperation: vi.fn(),
  loadApproval: vi.fn(),
  reportTransaction: vi.fn(),
  reportUserOperation: vi.fn(),
  reportWalletError: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', () => features);
vi.mock('@hypha-platform/auth-server/server', () => ({
  blockUnlessAuthServerHost: (request: Request) =>
    new URL(request.url).host === 'auth.example.org'
      ? null
      : new Response('Not Found', { status: 404 }),
  isPersonAllowed: () => state.allowed,
}));
vi.mock('../../_lib/server', () => ({
  getAuthServerConfig: () => ({ enabled: state.enabled, issuer: ISSUER }),
  getAuthServer: () => ({
    auth: { api: { getSession: async () => state.session } },
  }),
}));
vi.mock('../../../../../lib/api-v2/wiring', () => ({
  isApiV2Configured: () => state.apiConfigured,
  operationApprovalDeps: { sentinel: 'deps' },
}));

import { POST } from '../[channel]/[operationId]/steps/route';
import { parseStepBody, REFUSAL_STATUS } from '../_lib/steps';
import {
  approvalPagePath,
  isApprovalPagePath,
  switchAccountPath,
} from '../_lib/paths';

const post = (
  body: unknown,
  {
    origin = ISSUER,
    host = 'auth.example.org',
    type = 'application/json',
  }: { origin?: string | null; host?: string; type?: string } = {},
) =>
  POST(
    new Request(`https://${host}/auth/approve/argonauts/${OP}/steps`, {
      method: 'POST',
      headers: {
        'content-type': type,
        ...(origin ? { origin } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ channel: 'argonauts', operationId: OP }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.apiConfigured = true;
  state.enabled = true;
  state.allowed = true;
  state.session = { user: { id: SUB, name: 'Alice' } };
  features.cancelOperation.mockResolvedValue({ ok: true, status: 'rejected' });
  features.approveOperation.mockResolvedValue({
    ok: true,
    call: { chainId: 8453, to: '0x1', data: '0x', value: '0' },
    signer: 'privy-smart-wallet',
  });
});

describe('the approval steps route', () => {
  it('runs a step for the signed-in person, with the channel and id of the URL', async () => {
    const r = await post({ step: 'cancel' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: 'rejected' });
    expect(features.cancelOperation).toHaveBeenCalledWith(
      { channelSlug: 'argonauts', operationId: OP, sub: SUB },
      { sentinel: 'deps' },
    );
    expect(r.headers.get('cache-control')).toBe('private, no-store');
  });

  it('approve passes the wallet credential and returns the call', async () => {
    const r = await post({ step: 'approve', signerProof: 'privy-token' });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({
      call: { chainId: 8453 },
      signer: 'privy-smart-wallet',
    });
    expect(features.approveOperation).toHaveBeenCalledWith(
      expect.objectContaining({ signerProof: 'privy-token', sub: SUB }),
      { sentinel: 'deps' },
    );
  });

  it('status reads the operation again for the signed-in person', async () => {
    features.loadApproval.mockResolvedValue({
      ok: true,
      view: { status: 'confirmed' },
    });
    const r = await post({ step: 'status' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ view: { status: 'confirmed' } });
    expect(features.loadApproval).toHaveBeenCalledWith(
      { channelSlug: 'argonauts', operationId: OP, sub: SUB },
      { sentinel: 'deps' },
    );
  });

  it('the switch-account link returns to the approval page', () => {
    const url = new URL(switchAccountPath('argonauts', OP, 'es'), ISSUER);
    expect(url.pathname).toBe('/auth/login');
    expect(url.searchParams.get('switch')).toBe('1');
    expect(url.searchParams.get('lang')).toBe('es');
    expect(isApprovalPagePath(url.searchParams.get('next')!)).toBe(true);
  });

  it('maps refusals to their status', async () => {
    features.cancelOperation.mockResolvedValue({
      ok: false,
      code: 'other_person',
    });
    const r = await post({ step: 'cancel' });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ code: 'other_person' });
    expect(REFUSAL_STATUS.not_pending).toBe(409);
    expect(REFUSAL_STATUS.not_found).toBe(404);
  });

  it('404 while the API is not configured, the server is off, or on another host', async () => {
    state.apiConfigured = false;
    expect((await post({ step: 'cancel' })).status).toBe(404);
    state.apiConfigured = true;
    state.enabled = false;
    expect((await post({ step: 'cancel' })).status).toBe(404);
    state.enabled = true;
    expect(
      (await post({ step: 'cancel' }, { host: 'app.example.org' })).status,
    ).toBe(404);
    expect(features.cancelOperation).not.toHaveBeenCalled();
  });

  it('only from the page itself: its own origin, JSON', async () => {
    expect((await post({ step: 'cancel' }, { origin: null })).status).toBe(403);
    expect(
      (await post({ step: 'cancel' }, { origin: 'https://app.example.com' }))
        .status,
    ).toBe(403);
    expect(
      (await post({ step: 'cancel' }, { type: 'text/plain' })).status,
    ).toBe(415);
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ step: 'cancel', extra: 1 })).status).toBe(400);
    expect((await post('x'.repeat(13_000))).status).toBe(413);
    // Counted in bytes: 5,000 three-byte characters are over the cap.
    expect((await post(`"${'€'.repeat(5_000)}"`)).status).toBe(413);
    expect(features.cancelOperation).not.toHaveBeenCalled();
  });

  it('401 without a session, 403 for a person not enabled', async () => {
    state.session = null;
    expect((await post({ step: 'cancel' })).status).toBe(401);
    state.session = { user: { id: SUB, name: 'Alice' } };
    state.allowed = false;
    expect((await post({ step: 'cancel' })).status).toBe(403);
    expect(features.cancelOperation).not.toHaveBeenCalled();
  });
});

describe('parseStepBody', () => {
  it('accepts each step with exactly its fields', () => {
    expect(parseStepBody({ step: 'approve', signerProof: 't' })).toEqual({
      step: 'approve',
      signerProof: 't',
    });
    expect(
      parseStepBody({ step: 'user_operation', userOpHash: '0xab' }),
    ).toEqual({
      step: 'user_operation',
      userOpHash: '0xab',
    });
    expect(parseStepBody({ step: 'transaction', txHash: '0xab' })).toEqual({
      step: 'transaction',
      txHash: '0xab',
    });
    expect(parseStepBody({ step: 'wallet_error' })).toEqual({
      step: 'wallet_error',
    });
  });

  it('refuses unknown steps, missing or extra fields, and oversized values', () => {
    for (const body of [
      null,
      [],
      'cancel',
      { step: 'confirm' },
      { step: 'approve' },
      { step: 'approve', signerProof: 1 },
      { step: 'approve', signerProof: 'x'.repeat(9_000) },
      { step: 'transaction', txHash: '0x', extra: true },
      { step: 'user_operation', userOpHash: 'x'.repeat(81) },
      { step: 'cancel', reason: 'no' },
    ])
      expect(parseStepBody(body)).toBeNull();
  });
});

describe('approval page paths', () => {
  it('builds the page path only from well-formed parts', () => {
    expect(approvalPagePath('argonauts', OP)).toBe(
      `/auth/approve/argonauts/${OP}`,
    );
    expect(approvalPagePath('Argonauts', OP)).toBeNull();
    expect(approvalPagePath('argonauts', 'op_x')).toBeNull();
    expect(approvalPagePath('../x', OP)).toBeNull();
  });

  it('accepts an approval page as the login next, nothing else', () => {
    expect(isApprovalPagePath(`/auth/approve/argonauts/${OP}`)).toBe(true);
    expect(isApprovalPagePath(`/auth/approve/argonauts/${OP}/steps`)).toBe(
      false,
    );
    expect(
      isApprovalPagePath(`//evil.example/auth/approve/argonauts/${OP}`),
    ).toBe(false);
    expect(
      isApprovalPagePath(`https://evil.example/auth/approve/argonauts/${OP}`),
    ).toBe(false);
    expect(isApprovalPagePath('/auth/apps')).toBe(false);
  });
});
