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
    createSpace: vi.fn(),
  };
});

vi.mock('@hypha-platform/core/server', () => ({ ...mocks }));
vi.mock('@hypha-platform/core/client', async () => {
  const { z } = await import('zod');
  return {
    schemaCreateSpaceWeb2: z
      .object({ title: z.string(), slug: z.string().optional() })
      .passthrough(),
  };
});
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));

const { SignedInPersonRequiredError } = mocks;
import { POST } from '../route';

const post = (headers: Record<string, string> = {}) =>
  POST(
    new Request('http://localhost/api/v1/spaces/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ title: 'Garden', slug: 'garden' }),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.createSpace.mockResolvedValue({ id: 1, slug: 'garden' });
});

describe('POST /api/v1/spaces/create', () => {
  it('rejects a caller without a valid session', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(
      new SignedInPersonRequiredError('no_session'),
    );
    const response = await post();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(mocks.createSpace).not.toHaveBeenCalled();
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
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('does not report an unexpected failure as a sign-in problem', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(new Error('db down'));
    const response = await post({ Authorization: 'Bearer token' });
    expect(response.status).toBe(500);
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('creates the space for a signed-in person', async () => {
    mocks.requireSignedInPerson.mockResolvedValue({ id: 7 });
    const response = await post({ Authorization: 'Bearer token' });
    expect(response.status).toBe(200);
    expect(mocks.createSpace).toHaveBeenCalledTimes(1);
  });
});
