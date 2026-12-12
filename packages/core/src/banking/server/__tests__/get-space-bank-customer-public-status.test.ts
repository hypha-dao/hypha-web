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
  providerCustomerId: 'cust_1',
  requestedRails: ['usd'],
} as never;

function stateWith(status: string, missing: unknown[]) {
  return {
    customer: {
      id: 'cust_1',
      type: 'business',
      status,
      has_accepted_terms_of_service: true,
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
