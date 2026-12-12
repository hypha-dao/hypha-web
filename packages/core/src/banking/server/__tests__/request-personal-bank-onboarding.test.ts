import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { requestPersonalBankOnboarding } from '../request-personal-bank-onboarding';
import type { BankKycProvider } from '../providers/types';

const findPersonBySlug = vi.fn();
const findPersonById = vi.fn();
const authorizePersonalBankOnboarding = vi.fn();
const findBankCustomerByPersonAndProvider = vi.fn();
const insertBankCustomer = vi.fn();
const bridgeGetCustomer = vi.fn();

vi.mock('../../../people/server/queries', () => ({
  findPersonBySlug: (...args: unknown[]) => findPersonBySlug(...args),
  findPersonById: (...args: unknown[]) => findPersonById(...args),
}));

vi.mock('../authorize-personal-bank-onboarding', () => ({
  authorizePersonalBankOnboarding: (...args: unknown[]) =>
    authorizePersonalBankOnboarding(...args),
}));

vi.mock('../queries', () => ({
  findBankCustomerByPersonAndProvider: (...args: unknown[]) =>
    findBankCustomerByPersonAndProvider(...args),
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
  personSlug: 'alice',
  authToken: 'token',
  legalName: 'Alice Doe',
  contactEmail: 'alice@example.org',
  requestedRails: ['eur', 'usd'] as const,
};

const mockProvider: BankKycProvider = {
  provider: 'bridge',
  provisionVirtualAccount: vi.fn(),
  createTransfer: vi.fn(),
  registerExternalAccount: vi.fn(),
  createLiquidationAddress: vi.fn(),
  createKycLink: vi.fn().mockResolvedValue({
    providerCustomerId: 'cust_1',
    providerKycLinkId: 'link_1',
    kycStatus: 'not_started',
    isApproved: false,
    tosStatus: 'pending',
    kycLink: 'https://bridge.example/kyc',
    tosLink: 'https://bridge.example/tos',
  }),
};

const sendConfirmationEmail = vi.fn().mockResolvedValue(undefined);

describe('requestPersonalBankOnboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findPersonBySlug.mockResolvedValue({
      id: 10,
      slug: 'alice',
      name: 'Alice',
      email: 'alice@example.org',
    });
    authorizePersonalBankOnboarding.mockResolvedValue({
      authorized: true,
      person: { id: 10, slug: 'alice' },
    });
    // Submitter's own email matches contactEmail below — bypass-eligible (D5), so these tests
    // exercise the direct-create path (no confirmation email round-trip).
    findPersonById.mockResolvedValue({
      id: 10,
      slug: 'alice',
      email: 'alice@example.org',
    });
    findBankCustomerByPersonAndProvider.mockResolvedValue(null);
    insertBankCustomer.mockResolvedValue({
      id: 1,
      providerKycLinkId: 'link_1',
      requestedRails: ['eur', 'usd'],
    });
  });

  it('throws BankOnboardingError 404 when the person is not found', async () => {
    findPersonBySlug.mockResolvedValue(null);

    await expect(
      requestPersonalBankOnboarding(
        {
          ...onboardingInput,
          requestedRails: [...onboardingInput.requestedRails],
        },
        { db: mockDb },
        { kycProvider: mockProvider, sendConfirmationEmail },
      ),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Person not found',
    });
  });

  it('throws when the caller is not the profile owner', async () => {
    authorizePersonalBankOnboarding.mockResolvedValue({
      authorized: false,
      message: 'You can only manage banking for your own profile.',
      httpStatus: 403,
    });

    await expect(
      requestPersonalBankOnboarding(
        {
          ...onboardingInput,
          requestedRails: [...onboardingInput.requestedRails],
        },
        { db: mockDb },
        { kycProvider: mockProvider, sendConfirmationEmail },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(mockProvider.createKycLink).not.toHaveBeenCalled();
  });

  it('returns existing customer without calling provider (idempotent)', async () => {
    const existingCustomer = {
      id: 1,
      providerKycLinkId: 'link_1',
      providerCustomerId: 'cust_1',
      requestedRails: ['eur'],
    };
    findBankCustomerByPersonAndProvider.mockResolvedValue(existingCustomer);
    bridgeGetCustomer.mockResolvedValue({
      id: 'cust_1',
      type: 'business',
      status: 'under_review',
      has_accepted_terms_of_service: true,
    });

    const result = await requestPersonalBankOnboarding(
      {
        ...onboardingInput,
        requestedRails: [...onboardingInput.requestedRails],
      },
      { db: mockDb },
      { kycProvider: mockProvider, sendConfirmationEmail },
    );

    expect(result.created).toBe(false);
    expect(mockProvider.createKycLink).not.toHaveBeenCalled();
    expect(insertBankCustomer).not.toHaveBeenCalled();
    expect(bridgeGetCustomer).toHaveBeenCalledWith('cust_1');
    // Links are requested on click, never carried by the onboarding result.
    expect(result.kycLink).toBeNull();
    expect(result.tosLink).toBeNull();
    expect(result.procedures.tos.isComplete).toBe(true);
    expect(result.procedures.kyc.status).toBe('under_review');
  });

  it('creates an individual customer with personId set', async () => {
    const result = await requestPersonalBankOnboarding(
      {
        ...onboardingInput,
        requestedRails: [...onboardingInput.requestedRails],
      },
      { db: mockDb },
      { kycProvider: mockProvider, sendConfirmationEmail },
    );

    expect(mockProvider.createKycLink).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: 'individual',
        legalName: 'Alice Doe',
        contactEmail: 'alice@example.org',
        endorsements: ['sepa', 'base'],
        idempotencyKey: expect.any(String),
      }),
    );
    expect(insertBankCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        personId: 10,
        entityType: 'individual',
        providerKycLinkId: 'link_1',
        requestedRails: ['eur', 'usd'],
      }),
      expect.any(Object),
    );
    expect(insertBankCustomer).toHaveBeenCalledWith(
      expect.not.objectContaining({ spaceId: expect.anything() }),
      expect.any(Object),
    );
    expect(result.created).toBe(true);
    expect(result.ownerName).toBe('Alice Doe');
    expect(result.kycLink).toBe('https://bridge.example/kyc');
  });
});
