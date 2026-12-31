import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const dialect = new PgDialect();

/** Stored `web3SpaceId` by Space database id. A missing key means no Space row. */
const storedSpaces = new Map<number, number | null>();
/** Rows returned when an update reads the agreement without writing. */
const storedDocuments: Record<string, unknown>[] = [];

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  inserted: [] as Record<string, unknown>[],
  updated: [] as Record<string, unknown>[],
  spaceLookups: [] as unknown[],
}));

const fakeDb = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  db: fakeDb,
}));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));
// Who may edit a proposal is checked in its own test.
vi.mock('../assert-can-edit-proposal', () => ({
  assertCanEditProposal: vi.fn(async () => undefined),
}));
vi.mock('../../../space-core-contributors/server/document-guards', () => ({
  stripCoreContributorWeb3ProposalRewrite: vi.fn(
    async ({ fields }: { fields: unknown }) => fields,
  ),
  assertCoreContributorDocumentDeletable: vi.fn(async () => undefined),
}));
vi.mock(
  '../../../space-core-contributors/server/read-proposal-core-for-link',
  () => ({
    readCreationReceiptForLink: vi.fn(async () => null),
  }),
);

import {
  createAgreementAction,
  createChangeEntryMethodAction,
  updateAgreementBySlugAction,
} from '../actions';
import { SpaceNotOnChainError } from '../../client/space-not-on-chain';
import { SignedInPersonRequiredError } from '../../../people/server/require-signed-in-person';

const SIGNED_IN = { id: 7, slug: 'ada', sub: 'did:privy:ada' };
const input = (value: object) => value as never;
const agreement = (spaceId: unknown, extra: object = {}) =>
  input({
    title: 'Proposal',
    description: 'Text',
    slug: 'proposal',
    creatorId: SIGNED_IN.id,
    spaceId,
    ...extra,
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.inserted.length = 0;
  mocks.updated.length = 0;
  mocks.spaceLookups.length = 0;
  storedSpaces.clear();
  storedDocuments.length = 0;

  mocks.verifyPrivyAuthToken.mockResolvedValue({
    ok: true,
    userId: SIGNED_IN.sub,
  });
  mocks.findPersonBySub.mockResolvedValue(SIGNED_IN);

  fakeDb.select.mockImplementation((columns?: object) => ({
    from: () => ({
      where: (condition: SQL) => ({
        limit: async () => {
          if (!columns) return storedDocuments;
          const { params } = dialect.sqlToQuery(condition);
          const spaceId = params[0] as number;
          mocks.spaceLookups.push(spaceId);
          return storedSpaces.has(spaceId)
            ? [{ web3SpaceId: storedSpaces.get(spaceId) }]
            : [];
        },
      }),
    }),
  }));
  fakeDb.insert.mockImplementation(() => ({
    values: (values: Record<string, unknown>) => {
      mocks.inserted.push(values);
      return { returning: async () => [{ id: 1, ...values }] };
    },
  }));
  fakeDb.update.mockImplementation(() => ({
    set: (values: Record<string, unknown>) => {
      mocks.updated.push(values);
      return {
        where: () => ({ returning: async () => [{ id: 1, ...values }] }),
      };
    },
  }));
});

describe.each([
  { name: 'createAgreementAction', action: createAgreementAction },
  {
    name: 'createChangeEntryMethodAction',
    action: createChangeEntryMethodAction,
  },
])('$name', ({ action }) => {
  it('refuses a Space with no on-chain id and writes nothing', async () => {
    storedSpaces.set(3, null);

    await expect(
      action(agreement(3), { authToken: 'token' }),
    ).rejects.toBeInstanceOf(SpaceNotOnChainError);
    expect(mocks.spaceLookups).toEqual([3]);
    expect(fakeDb.insert).not.toHaveBeenCalled();
  });

  it('refuses a Space that does not exist and writes nothing', async () => {
    await expect(
      action(agreement(404), { authToken: 'token' }),
    ).rejects.toBeInstanceOf(SpaceNotOnChainError);
    expect(fakeDb.insert).not.toHaveBeenCalled();
  });

  it('refuses a request without a Space id and writes nothing', async () => {
    await expect(
      action(agreement(undefined), { authToken: 'token' }),
    ).rejects.toBeInstanceOf(SpaceNotOnChainError);
    expect(fakeDb.select).not.toHaveBeenCalled();
    expect(fakeDb.insert).not.toHaveBeenCalled();
  });

  it('accepts a Space with an on-chain id and writes the agreement', async () => {
    storedSpaces.set(3, 42);

    const created = await action(agreement(3), { authToken: 'token' });

    expect(mocks.spaceLookups).toEqual([3]);
    expect(mocks.inserted).toEqual([
      expect.objectContaining({ slug: 'proposal', spaceId: 3 }),
    ]);
    expect(created).toEqual(expect.objectContaining({ slug: 'proposal' }));
  });

  it('reads the stored on-chain id, not one sent with the request', async () => {
    storedSpaces.set(3, null);

    await expect(
      action(agreement(3, { web3SpaceId: 42 }), { authToken: 'token' }),
    ).rejects.toBeInstanceOf(SpaceNotOnChainError);
    expect(fakeDb.insert).not.toHaveBeenCalled();
  });

  it('refuses a request without a session and writes nothing', async () => {
    storedSpaces.set(3, 42);

    await expect(action(agreement(3), {})).rejects.toThrow();
    expect(fakeDb.select).not.toHaveBeenCalled();
    expect(fakeDb.insert).not.toHaveBeenCalled();
  });
});

describe('createAgreementAction session', () => {
  it('refuses a token without a signed-in person before reading the Space', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: false,
      reason: 'invalid',
    });
    storedSpaces.set(3, 42);

    await expect(
      createAgreementAction(agreement(3), { authToken: 'token' }),
    ).rejects.toBeInstanceOf(SignedInPersonRequiredError);
    expect(fakeDb.select).not.toHaveBeenCalled();
    expect(fakeDb.insert).not.toHaveBeenCalled();
  });
});

describe('updateAgreementBySlugAction', () => {
  it('keeps the agreement in its Space when the request sends a Space id', async () => {
    await updateAgreementBySlugAction(
      input({ slug: 'proposal', spaceId: 9, web3ProposalId: 5 }),
      { authToken: 'token' },
    );

    expect(mocks.updated).toEqual([{ web3ProposalId: 5 }]);
  });

  it('writes nothing when a Space id is the only field sent', async () => {
    storedDocuments.push({ id: 1, slug: 'proposal' });

    await updateAgreementBySlugAction(input({ slug: 'proposal', spaceId: 9 }), {
      authToken: 'token',
    });

    expect(fakeDb.update).not.toHaveBeenCalled();
  });

  it('writes the sent fields as before', async () => {
    await updateAgreementBySlugAction(
      input({ slug: 'proposal', leadImage: 'https://x.test/a.png' }),
      { authToken: 'token' },
    );

    expect(mocks.updated).toEqual([{ leadImage: 'https://x.test/a.png' }]);
  });
});
