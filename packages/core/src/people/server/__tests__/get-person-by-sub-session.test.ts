import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  findPersonById: vi.fn(),
  findPeopleBySubs: vi.fn(),
  listPayablePeople: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../queries', () => ({
  findPersonById: mocks.findPersonById,
  findPersonBySub: mocks.findPersonBySub,
  findPeopleBySubs: mocks.findPeopleBySubs,
  listPayablePeople: mocks.listPayablePeople,
}));

import { getPersonBySub } from '../actions';
import { SignedInPersonRequiredError } from '../require-signed-in-person';

const CALLER = { id: 7, slug: 'caller', sub: 'did:privy:caller' };
const ADA = {
  id: 11,
  slug: 'ada',
  sub: 'did:privy:ada',
  name: 'Ada',
  email: 'ada-email-sentinel@example.test',
};

describe('getPersonBySub session', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findPersonBySub.mockImplementation(
      async ({ sub }: { sub: string }) => {
        if (sub === CALLER.sub) return CALLER;
        if (sub === ADA.sub) return ADA;
        return null;
      },
    );
  });

  it('rejects a caller without a session token before looking anyone up', async () => {
    await expect(
      getPersonBySub({ sub: ADA.sub }, { authToken: undefined }),
    ).rejects.toBeInstanceOf(SignedInPersonRequiredError);
    expect(mocks.verifyPrivyAuthToken).not.toHaveBeenCalled();
    expect(mocks.findPersonBySub).not.toHaveBeenCalled();
  });

  it('looks up the requested person after verifying the caller', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: CALLER.sub,
    });
    await expect(
      getPersonBySub({ sub: ADA.sub }, { authToken: 'token' }),
    ).resolves.toBe(ADA);
    expect(mocks.findPersonBySub).toHaveBeenCalledWith(
      { sub: CALLER.sub },
      { db: { name: 'db' } },
    );
    expect(mocks.findPersonBySub).toHaveBeenCalledWith(
      { sub: ADA.sub },
      { db: { name: 'db' } },
    );
  });

  it('still verifies the caller when the requested sub is empty', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: CALLER.sub,
    });
    await expect(
      getPersonBySub({ sub: '' }, { authToken: 'token' }),
    ).resolves.toBeNull();
    expect(mocks.findPersonBySub).toHaveBeenCalledTimes(1);
    expect(mocks.findPersonBySub).toHaveBeenCalledWith(
      { sub: CALLER.sub },
      { db: { name: 'db' } },
    );
  });
});

describe('usePersonBySub still authenticates', () => {
  it('passes the session jwt through to getPersonBySub', () => {
    const source = readFileSync(
      path.resolve(__dirname, '../../client/hooks/usePersonBySub.ts'),
      'utf8',
    );
    expect(source).toMatch(
      /getPersonBySub\(\{ sub \}, \{ authToken: jwt \?\? undefined \}\)/,
    );
  });
});
