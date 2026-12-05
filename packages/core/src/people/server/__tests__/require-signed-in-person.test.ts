import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));

import {
  requireSignedInPerson,
  SignedInPersonRequiredError,
  SIGNED_IN_PERSON_REQUIRED_MESSAGE,
} from '../require-signed-in-person';

const db = { name: 'write-db' } as never;

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SignedInPersonRequiredError);
  return error as SignedInPersonRequiredError;
}

describe('requireSignedInPerson', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([undefined, null, '', '   '])(
    'rejects a caller without a session token (%j)',
    async (token) => {
      const error = await rejection(requireSignedInPerson(token, { db }));
      expect(error.reason).toBe('no_session');
      expect(mocks.verifyPrivyAuthToken).not.toHaveBeenCalled();
      expect(mocks.findPersonBySub).not.toHaveBeenCalled();
    },
  );

  it('rejects a token that fails verification, without looking anyone up', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: false,
      reason: 'expired',
    });
    const error = await rejection(requireSignedInPerson('token', { db }));
    expect(error.reason).toBe('no_session');
    expect(mocks.findPersonBySub).not.toHaveBeenCalled();
  });

  it('rejects a verified session that has no profile', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: 'did:privy:abc',
    });
    mocks.findPersonBySub.mockResolvedValue(null);
    const error = await rejection(requireSignedInPerson('token', { db }));
    expect(error.reason).toBe('no_profile');
  });

  it('uses the same message for every rejection', async () => {
    const noSession = await rejection(requireSignedInPerson('', { db }));
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: 'did:privy:abc',
    });
    mocks.findPersonBySub.mockResolvedValue(null);
    const noProfile = await rejection(requireSignedInPerson('token', { db }));
    expect(noSession.message).toBe(SIGNED_IN_PERSON_REQUIRED_MESSAGE);
    expect(noProfile.message).toBe(SIGNED_IN_PERSON_REQUIRED_MESSAGE);
  });

  it('returns the person for the verified subject, looked up on the given database', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: 'did:privy:abc',
    });
    const person = { id: 7, slug: 'ada', sub: 'did:privy:abc' };
    mocks.findPersonBySub.mockResolvedValue(person);

    await expect(requireSignedInPerson(' token ', { db })).resolves.toBe(
      person,
    );
    expect(mocks.verifyPrivyAuthToken).toHaveBeenCalledWith('token');
    expect(mocks.findPersonBySub).toHaveBeenCalledWith(
      { sub: 'did:privy:abc' },
      { db },
    );
  });

  it('lets a database failure surface as itself, not as a sign-in error', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: 'did:privy:abc',
    });
    mocks.findPersonBySub.mockRejectedValue(new Error('connection lost'));
    await expect(requireSignedInPerson('token', { db })).rejects.toThrow(
      'connection lost',
    );
  });
});
