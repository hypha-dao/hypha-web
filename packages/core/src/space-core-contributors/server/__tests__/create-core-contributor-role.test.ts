import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  findPersonByWeb3Address: vi.fn(),
  findSpaceById: vi.fn(),
  getSpaceCoreContributorByDocumentId: vi.fn(),
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn(),
  and: vi.fn(),
  inArray: vi.fn(),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: {
    id: 'id',
    spaceId: 'spaceId',
    label: 'label',
    web3ProposalId: 'web3ProposalId',
  },
  spaceCoreContributors: {
    id: 'id',
  },
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonByWeb3Address: mocks.findPersonByWeb3Address,
}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceById: mocks.findSpaceById,
}));
vi.mock('../queries', () => ({
  getSpaceCoreContributorByDocumentId:
    mocks.getSpaceCoreContributorByDocumentId,
  listSpaceCoreContributors: vi.fn(),
}));

import { appOrigin } from '../../../origin';
import { createCoreContributorRole } from '../mutations';

const RECIPIENT = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';

const input = {
  recipient: RECIPIENT,
  roleTitle: 'Lead',
  durationValue: 6,
  durationUnit: 'months' as const,
  timeCommitmentPercent: 60,
  frequency: 'monthly' as const,
  compensationPeriod: 'month' as const,
  payouts: [{ amount: '1', token: OTHER }],
  responsibilities: [{ text: 'Ship the work' }],
  spaceId: 8,
  documentId: 10,
};

const record = {
  id: 1,
  spaceId: 8,
  documentId: 10,
  person: { id: 3, address: RECIPIENT },
};

function createDb() {
  let inserted = false;
  let insertedValues: Record<string, unknown> | undefined;
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [
            {
              id: 10,
              spaceId: 8,
              label: 'Core Contributor',
              web3ProposalId: null,
            },
          ],
        }),
      }),
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        returning: async () => {
          inserted = true;
          insertedValues = values;
          return [{ documentId: 10 }];
        },
      }),
    }),
    get inserted() {
      return inserted;
    },
    get insertedValues() {
      return insertedValues;
    },
  };
}

describe('createCoreContributorRole on-chain membership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findPersonByWeb3Address.mockResolvedValue({
      id: 3,
      address: RECIPIENT,
    });
    mocks.findSpaceById.mockResolvedValue({ id: 8, web3SpaceId: 3128 });
    mocks.getSpaceCoreContributorByDocumentId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(record);
  });

  it('creates the role for an on-chain member with no memberships row', async () => {
    const db = createDb();
    const result = await createCoreContributorRole(input, {
      db: db as never,
      origin: appOrigin(),
      readOnChainMemberAddresses: async (web3SpaceId) => {
        expect(web3SpaceId).toBe(3128);
        return [RECIPIENT.toUpperCase()];
      },
    });

    expect(result).toEqual({ ok: true, contributor: record });
    expect(db.inserted).toBe(true);
  });

  it('rejects a nominee who is not on the on-chain members list', async () => {
    const db = createDb();
    const result = await createCoreContributorRole(input, {
      db: db as never,
      origin: appOrigin(),
      readOnChainMemberAddresses: async () => [OTHER],
    });

    expect(result).toEqual({ ok: false, error: 'not_a_member' });
    expect(db.inserted).toBe(false);
  });

  it('fails closed with membership_unverified when the chain roster cannot be read', async () => {
    const db = createDb();
    const result = await createCoreContributorRole(input, {
      db: db as never,
      origin: appOrigin(),
      readOnChainMemberAddresses: async () => {
        throw new Error('rpc timeout');
      },
    });

    expect(result).toEqual({ ok: false, error: 'membership_unverified' });
    expect(db.inserted).toBe(false);
  });
});

describe('createCoreContributorRole time commitment', () => {
  const member = { readOnChainMemberAddresses: async () => [RECIPIENT] };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findPersonByWeb3Address.mockResolvedValue({
      id: 3,
      address: RECIPIENT,
    });
    mocks.findSpaceById.mockResolvedValue({ id: 8, web3SpaceId: 3128 });
    mocks.getSpaceCoreContributorByDocumentId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(record);
  });

  it.each([1, 60, 100])(
    'stores the time commitment of %s%% with the role',
    async (timeCommitmentPercent) => {
      const db = createDb();
      const result = await createCoreContributorRole(
        { ...input, timeCommitmentPercent },
        { db: db as never, origin: appOrigin(), ...member },
      );

      expect(result).toEqual({ ok: true, contributor: record });
      expect(db.insertedValues?.timeCommitmentPercent).toBe(
        timeCommitmentPercent,
      );
    },
  );

  it.each([[0], [101], [-10], [50.5], ['abc'], [undefined], [null]])(
    'refuses the time commitment %j and writes nothing',
    async (timeCommitmentPercent) => {
      const db = createDb();
      const result = await createCoreContributorRole(
        { ...input, timeCommitmentPercent } as never,
        { db: db as never, origin: appOrigin(), ...member },
      );

      expect(result).toEqual({ ok: false, error: 'invalid_input' });
      expect(db.inserted).toBe(false);
    },
  );
});
