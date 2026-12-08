import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class SignedInPersonRequiredError extends Error {
    constructor(readonly reason: 'no_session' | 'no_profile') {
      super('Sign in to continue.');
    }
  }
  return {
    SignedInPersonRequiredError,
    requireSignedInPerson: vi.fn(),
    createVerifiedSpace: vi.fn(),
    isSpaceIdentityConflictError: (e: unknown) =>
      (e as { code?: string })?.code === 'SPACE_IDENTITY_CONFLICT',
    isSpaceIdentityRefusedError: (e: unknown) =>
      (e as { code?: string })?.code === 'SPACE_IDENTITY_REFUSED',
    isSpaceIdentityUnavailableError: (e: unknown) =>
      (e as { code?: string })?.code === 'SPACE_IDENTITY_UNAVAILABLE',
  };
});

vi.mock('@hypha-platform/core/server', () => ({ ...mocks }));
vi.mock('@hypha-platform/core/client', async () => {
  const { z } = await import('zod');
  return {
    schemaCreateSpaceInput: z
      .object({
        title: z.string(),
        slug: z.string().optional(),
        web3SpaceId: z.number().int().positive(),
        address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
      })
      .passthrough(),
  };
});
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));

const { SignedInPersonRequiredError } = mocks;
import { POST } from '../route';

const identity = {
  web3SpaceId: 12,
  address: '0xAbCdEf0123456789aBcDeF0123456789ABcdef01',
};

const post = (
  headers: Record<string, string> = {},
  body: Record<string, unknown> = identity,
) =>
  POST(
    new Request('http://localhost/api/v1/spaces/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ title: 'Garden', slug: 'garden', ...body }),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.createVerifiedSpace.mockResolvedValue({ id: 1, slug: 'garden' });
});

describe('POST /api/v1/spaces/create', () => {
  it('rejects a caller without a valid session', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(
      new SignedInPersonRequiredError('no_session'),
    );
    const response = await post();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(mocks.createVerifiedSpace).not.toHaveBeenCalled();
  });

  it('rejects a token that fails verification and writes nothing', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(
      new SignedInPersonRequiredError('no_session'),
    );
    const response = await post({ Authorization: 'Bearer bad' });
    expect(response.status).toBe(401);
    expect(mocks.requireSignedInPerson).toHaveBeenCalledWith('bad', {
      db: { name: 'db' },
    });
    expect(mocks.createVerifiedSpace).not.toHaveBeenCalled();
  });

  it('does not report an unexpected failure as a sign-in problem', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(new Error('db down'));
    const response = await post({ Authorization: 'Bearer token' });
    expect(response.status).toBe(500);
    expect(mocks.createVerifiedSpace).not.toHaveBeenCalled();
  });

  it('creates the space for a signed-in person', async () => {
    mocks.requireSignedInPerson.mockResolvedValue({ id: 7 });
    const response = await post({ Authorization: 'Bearer token' });
    expect(response.status).toBe(200);
    expect(mocks.createVerifiedSpace).toHaveBeenCalledTimes(1);
    expect(mocks.createVerifiedSpace).toHaveBeenCalledWith(
      expect.objectContaining(identity),
      { db: { name: 'db' }, authToken: 'token' },
    );
  });

  it.each([
    ['no id', { web3SpaceId: undefined }],
    ['no address', { address: undefined }],
    ['a malformed address', { address: '0x12' }],
    ['a zero id', { web3SpaceId: 0 }],
  ])('refuses %s with 400 and writes nothing', async (_name, change) => {
    mocks.requireSignedInPerson.mockResolvedValue({ id: 7 });
    const response = await post(
      { Authorization: 'Bearer token' },
      { ...identity, ...change },
    );
    expect(response.status).toBe(400);
    expect(mocks.createVerifiedSpace).not.toHaveBeenCalled();
  });

  it('maps a session problem found during verification to 401', async () => {
    mocks.requireSignedInPerson.mockResolvedValue({ id: 7 });
    mocks.createVerifiedSpace.mockRejectedValue(
      new SignedInPersonRequiredError('no_session'),
    );
    const response = await post({ Authorization: 'Bearer token' });
    expect(response.status).toBe(401);
  });

  it.each([
    ['SPACE_IDENTITY_CONFLICT', 409],
    ['SPACE_IDENTITY_REFUSED', 422],
    ['SPACE_IDENTITY_UNAVAILABLE', 503],
  ])('maps %s to %i', async (code, status) => {
    mocks.requireSignedInPerson.mockResolvedValue({ id: 7 });
    mocks.createVerifiedSpace.mockRejectedValue(
      Object.assign(new Error('x'), { code }),
    );
    const response = await post({ Authorization: 'Bearer token' });
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ code });
  });
});
