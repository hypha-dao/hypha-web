import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readContract: vi.fn(),
  verifyPrivyAuthToken: vi.fn(),
  findPrivySmartWalletAddress: vi.fn(),
  createSpace: vi.fn(),
  rows: [] as unknown[],
  sqlValues: [] as unknown[][],
}));

vi.mock('server-only', () => ({}));
vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: { readContract: mocks.readContract },
}));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../common/server/privy-smart-wallet', () => ({
  findPrivySmartWalletAddress: mocks.findPrivySmartWalletAddress,
}));
vi.mock('../mutations', () => ({ createSpace: mocks.createSpace }));
vi.mock('@hypha-platform/storage-postgres', () => ({
  spaces: { id: 'id', web3SpaceId: 'web3SpaceId', address: 'address' },
}));
vi.mock('drizzle-orm', () => ({
  eq: vi.fn(() => 'eq'),
  or: vi.fn(() => 'or'),
  sql: (_strings: TemplateStringsArray, ...values: unknown[]) => {
    mocks.sqlValues.push(values);
    return 'sql';
  },
}));

import { createVerifiedSpace } from '../create-verified-space';
import { SignedInPersonRequiredError } from '../../../people/server/require-signed-in-person';
import {
  SpaceIdentityConflictError,
  SpaceIdentityRefusedError,
  SpaceIdentityUnavailableError,
} from '../space-identity-errors';

const EXECUTOR = '0xAbCdEf0123456789aBcDeF0123456789ABcdef01';
const WALLET = '0x1111111111111111111111111111111111111111';
const ZERO = '0x0000000000000000000000000000000000000000';

const db = {
  select: () => ({
    from: () => ({ where: () => ({ limit: async () => mocks.rows }) }),
  }),
} as never;

const input = {
  title: 'Garden',
  description: 'A garden',
  parentId: null,
  web3SpaceId: 12,
  address: EXECUTOR,
} as never;

const run = (overrides: Record<string, unknown> = {}) =>
  createVerifiedSpace({ ...(input as object), ...overrides } as never, {
    db,
    authToken: 'token',
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.rows = [];
  mocks.sqlValues = [];
  mocks.verifyPrivyAuthToken.mockResolvedValue({ ok: true, userId: 'did:1' });
  mocks.findPrivySmartWalletAddress.mockResolvedValue({
    ok: true,
    address: WALLET,
  });
  mocks.readContract.mockImplementation(async ({ functionName }) =>
    functionName === 'getSpaceExecutor' ? EXECUTOR : true,
  );
  mocks.createSpace.mockResolvedValue({ id: 1 });
});

describe('createVerifiedSpace', () => {
  it('accepts a valid id and address and writes the Space', async () => {
    await expect(run()).resolves.toEqual({ id: 1 });
    expect(mocks.createSpace).toHaveBeenCalledTimes(1);
    // The account whose form hold is given up as the Space is written.
    expect(mocks.createSpace).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ formHoldOf: 'did:1' }),
    );
  });

  it('accepts the address in another letter case', async () => {
    await run({ address: EXECUTOR.toLowerCase() });
    expect(mocks.createSpace).toHaveBeenCalledTimes(1);
  });

  it('reports an id the chain does not show as retryable and writes nothing', async () => {
    mocks.readContract.mockResolvedValue(ZERO);
    await expect(run({ web3SpaceId: 99999 })).rejects.toBeInstanceOf(
      SpaceIdentityUnavailableError,
    );
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('rejects a failed second token check as a session problem and writes nothing', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({ ok: false, reason: 'x' });
    await expect(run()).rejects.toBeInstanceOf(SignedInPersonRequiredError);
    expect(mocks.findPrivySmartWalletAddress).not.toHaveBeenCalled();
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('verifies the token without surrounding whitespace', async () => {
    await createVerifiedSpace(input as never, { db, authToken: ' token\n' });
    expect(mocks.verifyPrivyAuthToken).toHaveBeenCalledWith('token');
  });

  it('refuses an address that is not the executor of the id', async () => {
    await expect(run({ address: WALLET })).rejects.toMatchObject({
      reason: 'executor_mismatch',
    });
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('refuses a caller that is not the creator', async () => {
    mocks.readContract.mockImplementation(async ({ functionName }) =>
      functionName === 'getSpaceExecutor' ? EXECUTOR : false,
    );
    await expect(run()).rejects.toMatchObject({ reason: 'not_creator' });
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('checks the creator against the account smart wallet', async () => {
    await run();
    expect(mocks.readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'isSpaceCreator',
        args: [12n, WALLET],
      }),
    );
  });

  it('refuses an account without a smart wallet', async () => {
    mocks.findPrivySmartWalletAddress.mockResolvedValue({
      ok: true,
      address: null,
    });
    await expect(run()).rejects.toMatchObject({ reason: 'no_caller_wallet' });
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('refuses an id or address already used, comparing the address in lower case', async () => {
    mocks.rows = [{ id: 3 }];
    await expect(run()).rejects.toBeInstanceOf(SpaceIdentityConflictError);
    expect(mocks.sqlValues.flat()).toContain(EXECUTOR.toLowerCase());
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('reports a chain failure as retryable and writes nothing', async () => {
    mocks.readContract.mockRejectedValue(new Error('rpc down'));
    const error = await run().catch((e) => e);
    expect(error).toBeInstanceOf(SpaceIdentityUnavailableError);
    expect(error).not.toBeInstanceOf(SpaceIdentityRefusedError);
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('reports a failed wallet lookup as retryable and writes nothing', async () => {
    mocks.findPrivySmartWalletAddress.mockResolvedValue({
      ok: false,
      reason: 'timeout',
    });
    await expect(run()).rejects.toBeInstanceOf(SpaceIdentityUnavailableError);
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });

  it('maps a duplicate-key error on the id to the same conflict', async () => {
    mocks.createSpace.mockRejectedValue({
      code: '23505',
      constraint: 'spaces_web3_space_id_unique',
    });
    await expect(run()).rejects.toBeInstanceOf(SpaceIdentityConflictError);
  });

  it('leaves a duplicate slug as it is', async () => {
    const slugError = { code: '23505', constraint: 'spaces_slug_unique' };
    mocks.createSpace.mockRejectedValue(slugError);
    await expect(run()).rejects.toBe(slugError);
  });
});
