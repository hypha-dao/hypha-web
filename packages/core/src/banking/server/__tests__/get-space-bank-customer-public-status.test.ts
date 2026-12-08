import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const loadBankingProviderState = vi.fn();

vi.mock(
  '../providers/bridge/banking-provider-state',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('../providers/bridge/banking-provider-state')
    >()),
    loadBankingProviderState: (...args: unknown[]) =>
      loadBankingProviderState(...args),
    resolveCustomerApproved: async () => false,
  }),
);

import { buildPublicStatusFromCustomer } from '../get-space-bank-customer-public-status';

const customer = {
  id: 1,
  providerKycLinkId: 'kyc_1',
  providerCustomerId: 'cust_1',
  requestedRails: ['usd'],
} as never;

function stateWith(status: string, missing: unknown[]) {
  return {
    kycLink: {
      id: 'kyc_1',
      customer_id: 'cust_1',
      kyc_link:
        'https://bridge.withpersona.com/verify?fields%5Bdeveloper_id%5D=dev&reference-id=ref',
      kyc_status: 'incomplete',
      tos_status: 'approved',
    },
    customer: {
      status,
      endorsements: [
        {
          name: 'base',
          status: 'incomplete',
          requirements: { missing: { all_of: missing } },
        },
      ],
    },
    virtualAccountKeys: new Set(),
    virtualAccountPairs: new Set(),
    liquidationAddressPairs: new Set(),
  };
}

describe('buildPublicStatusFromCustomer — source of funds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('only signals that SoF is required, with no link', async () => {
    loadBankingProviderState.mockResolvedValue(
      stateWith('active', ['source_of_funds_questionnaire']),
    );

    const status = await buildPublicStatusFromCustomer(customer, {
      db: {} as never,
    });

    expect(status.pendingRequirements?.sofQuestionnaire).toEqual({
      required: true,
    });
    expect(JSON.stringify(status.pendingRequirements)).not.toContain('http');
  });

  it('is null when SoF is not missing or the customer has not started', async () => {
    loadBankingProviderState.mockResolvedValue(
      stateWith('active', ['kyb_review']),
    );
    expect(
      (await buildPublicStatusFromCustomer(customer, { db: {} as never }))
        .pendingRequirements?.sofQuestionnaire,
    ).toBeNull();

    loadBankingProviderState.mockResolvedValue(
      stateWith('not_started', ['source_of_funds_questionnaire']),
    );
    expect(
      (await buildPublicStatusFromCustomer(customer, { db: {} as never }))
        .pendingRequirements?.sofQuestionnaire,
    ).toBeNull();
  });
});
