import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

// The registry hands out the test provider, so a customer creation the request path must not
// make is seen even though no provider is injected.
vi.mock('../providers', async () => ({
  ...(await vi.importActual<typeof import('../providers')>('../providers')),
  getBankKycProvider: () => mockProvider,
}));

process.env.INTERNAL_JWT_SECRET = 'test-secret-at-least-32-bytes-long!!';

import { requestSpaceBankOnboarding } from '../request-space-bank-onboarding';
import type { BankKycProvider } from '../providers/types';

const findSpaceShellBySlug = vi.fn();
const authorizeSpaceBankOnboarding = vi.fn();
const findBankCustomerBySpaceAndProvider = vi.fn();
const insertBankCustomer = vi.fn();
const bridgeGetCustomer = vi.fn();

vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug: (...args: unknown[]) => findSpaceShellBySlug(...args),
}));

vi.mock('../../../people/server/queries', () => ({}));

vi.mock('../authorize-space-bank-onboarding', () => ({
  authorizeSpaceBankOnboarding: (...args: unknown[]) =>
    authorizeSpaceBankOnboarding(...args),
}));

vi.mock('../queries', () => ({
  findBankCustomerBySpaceAndProvider: (...args: unknown[]) =>
    findBankCustomerBySpaceAndProvider(...args),
}));

vi.mock('../mutations', () => ({
  insertBankCustomer: (...args: unknown[]) => insertBankCustomer(...args),
}));

vi.mock('../../../common/server/bridge-client', async () => {
  const actual = await vi.importActual<
    typeof import('../../../common/server/bridge-client')
  >('../../../common/server/bridge-client');
  return {
    ...actual,
    bridgeGetCustomer: (...args: unknown[]) => bridgeGetCustomer(...args),
  };
});

const mockDb = {} as never;

const onboardingInput = {
  spaceSlug: 'acme',
  authToken: 'token',
  legalName: 'Acme Foundation Ltd.',
  contactEmail: 'compliance@acme.org',
  requestedRails: ['eur', 'usd'] as const,
};

const mockProvider: BankKycProvider = {
  provider: 'bridge',
  provisionVirtualAccount: vi.fn(),
  createTransfer: vi.fn(),
  registerExternalAccount: vi.fn(),
  createLiquidationAddress: vi.fn(),
  createTosLink: vi.fn(),
  createCustomer: vi.fn(),
};

const sendConfirmationEmail = vi.fn().mockResolvedValue(undefined);

describe('requestSpaceBankOnboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findSpaceShellBySlug.mockResolvedValue({
      id: 1,
      title: 'Acme',
      slug: 'acme',
      web3SpaceId: 42,
      address: '0xtreasury',
    });
    authorizeSpaceBankOnboarding.mockResolvedValue({
      authorized: true,
      person: { id: 10, slug: 'alice' },
    });
    // Submitter's own email matches contactEmail below — bypass-eligible (D5), so these tests
    // exercise the direct-create path (no confirmation email round-trip).
    findBankCustomerBySpaceAndProvider.mockResolvedValue(null);
    insertBankCustomer.mockResolvedValue({
      id: 1,
      providerKycLinkId: 'link_1',
      requestedRails: ['eur', 'usd'],
    });
  });

  it('throws BankOnboardingError 404 when space is not found', async () => {
    findSpaceShellBySlug.mockResolvedValue(null);

    await expect(
      requestSpaceBankOnboarding(
        {
          ...onboardingInput,
          requestedRails: [...onboardingInput.requestedRails],
        },
        { db: mockDb },
        { sendConfirmationEmail },
      ),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Space not found',
    });
  });

  it('returns existing customer without calling provider (idempotent)', async () => {
    const existingCustomer = {
      id: 1,
      providerKycLinkId: 'link_1',
      providerCustomerId: 'cust_1',
      requestedRails: ['eur'],
    };
    findBankCustomerBySpaceAndProvider.mockResolvedValue(existingCustomer);
    bridgeGetCustomer.mockResolvedValue({
      id: 'cust_1',
      type: 'business',
      status: 'under_review',
      has_accepted_terms_of_service: true,
    });

    const result = await requestSpaceBankOnboarding(
      {
        ...onboardingInput,
        requestedRails: [...onboardingInput.requestedRails],
      },
      { db: mockDb },
      { sendConfirmationEmail },
    );

    expect(mockProvider.createCustomer).not.toHaveBeenCalled();
    expect(insertBankCustomer).not.toHaveBeenCalled();
    expect(bridgeGetCustomer).toHaveBeenCalledWith('cust_1');
    expect(result.procedures.tos.isComplete).toBe(true);
    expect(result.procedures.kyc.status).toBe('under_review');
  });

  it('emails the contact a confirmation link and stores a pending row; no Bridge call yet', async () => {
    const result = await requestSpaceBankOnboarding(
      {
        ...onboardingInput,
        requestedRails: [...onboardingInput.requestedRails],
      },
      { db: mockDb },
      { sendConfirmationEmail },
    );

    expect(result.pendingEmailConfirmation).toBe(true);
    expect(mockProvider.createCustomer).not.toHaveBeenCalled();
    expect(sendConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ contactEmail: 'compliance@acme.org' }),
    );
    expect(insertBankCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: expect.any(Number),
        providerCustomerId: null,
        providerKycLinkId: null,
        requestedRails: ['eur', 'usd'],
        jwtNonce: expect.any(String),
      }),
      expect.any(Object),
    );
    expect(insertBankCustomer).toHaveBeenCalledWith(
      expect.not.objectContaining({ contactEmail: expect.anything() }),
      expect.any(Object),
    );
  });
});
