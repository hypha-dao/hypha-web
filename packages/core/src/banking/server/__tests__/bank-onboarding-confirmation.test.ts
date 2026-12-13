import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

// The registry hands out the test provider, so a customer creation the request path must not
// make is seen even though no provider is injected.
vi.mock('../providers', async () => ({
  ...(await vi.importActual<typeof import('../providers')>('../providers')),
  getBankKycProvider: () => mockProvider,
}));

process.env.INTERNAL_JWT_SECRET = 'test-secret-at-least-32-bytes-long!!';
process.env.NEXT_PUBLIC_APP_URL = 'https://app.example';

import {
  completeBankOnboarding,
  createBankTermsLink,
  requestBankOnboardingWithConfirmation,
  validateBankConfirmationToken,
  type BankOnboardingOwnerRef,
} from '../bank-onboarding-confirmation';
import type { BankKycProvider } from '../providers/types';
import { signBankConfirmationJwt } from '../../../common/server/sign-bank-confirmation-jwt';

const findBankCustomerBySpaceAndProvider = vi.fn();
const findBankCustomerByPersonAndProvider = vi.fn();
const insertBankCustomer = vi.fn();
const updateBankCustomer = vi.fn();
const claimBankCustomerForConfirmation = vi.fn();
const finalizeClaimedBankCustomer = vi.fn();
const releaseBankCustomerClaim = vi.fn();
const bridgeGetCustomer = vi.fn();

vi.mock('../queries', () => ({
  findBankCustomerBySpaceAndProvider: (...args: unknown[]) =>
    findBankCustomerBySpaceAndProvider(...args),
  findBankCustomerByPersonAndProvider: (...args: unknown[]) =>
    findBankCustomerByPersonAndProvider(...args),
}));

vi.mock('../mutations', () => ({
  insertBankCustomer: (...args: unknown[]) => insertBankCustomer(...args),
  updateBankCustomer: (...args: unknown[]) => updateBankCustomer(...args),
  claimBankCustomerForConfirmation: (...args: unknown[]) =>
    claimBankCustomerForConfirmation(...args),
  finalizeClaimedBankCustomer: (...args: unknown[]) =>
    finalizeClaimedBankCustomer(...args),
  releaseBankCustomerClaim: (...args: unknown[]) =>
    releaseBankCustomerClaim(...args),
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

const createCustomer = vi.fn();
const createTosLink = vi.fn();
const mockProvider: BankKycProvider = {
  provider: 'bridge',
  provisionVirtualAccount: vi.fn(),
  createTransfer: vi.fn(),
  registerExternalAccount: vi.fn(),
  createLiquidationAddress: vi.fn(),
  createTosLink: (...args: Parameters<BankKycProvider['createTosLink']>) =>
    createTosLink(...args),
  createCustomer: (...args: Parameters<BankKycProvider['createCustomer']>) =>
    createCustomer(...args),
};

const spaceOwner: BankOnboardingOwnerRef = {
  type: 'space',
  id: 1,
  slug: 'acme',
  label: 'Acme',
};

const sendConfirmationEmail = vi.fn().mockResolvedValue(undefined);

const baseInput = {
  ownerRef: spaceOwner,
  entityType: 'business' as const,
  legalName: 'Acme Foundation Ltd.',
  contactEmail: 'compliance@acme.org',
  submitterPersonId: 10,
  sendConfirmationEmail,
};

describe('requestBankOnboardingWithConfirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(null);
    insertBankCustomer.mockResolvedValue({ id: 1 });
    sendConfirmationEmail.mockClear();
  });

  it('signs a token and emails it, even when the submitter email matches the contact', async () => {
    const result = await requestBankOnboardingWithConfirmation(
      {
        ...baseInput,
        contactEmail: 'me@example.com',
        requestedRails: ['eur'],
      },
      { db: mockDb },
    );

    expect(result.kind).toBe('pendingConfirmation');
    expect(createCustomer).not.toHaveBeenCalled();
    expect(sendConfirmationEmail).toHaveBeenCalledTimes(1);
    const sentArg = sendConfirmationEmail.mock.calls[0][0];
    expect(sentArg.ownerLabel).toBe('Acme');
    expect(sentArg.contactEmail).toBe('me@example.com');
    expect(typeof sentArg.token).toBe('string');
    expect(insertBankCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: 1,
        providerKycLinkId: null,
        providerCustomerId: null,
        jwtNonce: expect.any(String),
      }),
      expect.any(Object),
    );
  });

  it('never includes the confirmation token in the returned result', async () => {
    const result = await requestBankOnboardingWithConfirmation(baseInput, {
      db: mockDb,
    });

    expect(result).toEqual({ kind: 'pendingConfirmation' });
  });

  it('returns existing status from the Bridge customer when already created (idempotent)', async () => {
    findBankCustomerBySpaceAndProvider.mockResolvedValue({
      id: 1,
      providerKycLinkId: null,
      providerCustomerId: 'cust_1',
      requestedRails: ['eur'],
      jwtNonce: null,
    });
    bridgeGetCustomer.mockResolvedValue({
      id: 'cust_1',
      type: 'business',
      status: 'under_review',
      has_accepted_terms_of_service: true,
    });

    const result = await requestBankOnboardingWithConfirmation(baseInput, {
      db: mockDb,
    });

    expect(result.kind).toBe('existing');
    expect(bridgeGetCustomer).toHaveBeenCalledWith('cust_1');
    expect(sendConfirmationEmail).not.toHaveBeenCalled();
    expect(insertBankCustomer).not.toHaveBeenCalled();
  });

  it('rotates the nonce and clears any in-flight claim on resend instead of inserting a duplicate', async () => {
    findBankCustomerBySpaceAndProvider.mockResolvedValue({
      id: 1,
      providerKycLinkId: null,
      providerCustomerId: null,
      jwtNonce: 'old-nonce',
      requestedRails: ['eur'],
    });

    const result = await requestBankOnboardingWithConfirmation(baseInput, {
      db: mockDb,
    });

    expect(result.kind).toBe('pendingConfirmation');
    expect(insertBankCustomer).not.toHaveBeenCalled();
    expect(updateBankCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, jwtNonce: expect.any(String) }),
      expect.any(Object),
    );
    expect(updateBankCustomer.mock.calls[0][0].jwtNonce).not.toBe('old-nonce');
  });

  it('updates (not inserts) on resend even while a completion has the row claimed', async () => {
    findBankCustomerBySpaceAndProvider.mockResolvedValue({
      id: 1,
      providerKycLinkId: null,
      providerCustomerId: null,
      jwtNonce: null,
      requestedRails: ['eur'],
    });

    const result = await requestBankOnboardingWithConfirmation(baseInput, {
      db: mockDb,
    });

    expect(result.kind).toBe('pendingConfirmation');
    expect(insertBankCustomer).not.toHaveBeenCalled();
    expect(updateBankCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, jwtNonce: expect.any(String) }),
      expect.any(Object),
    );
  });
});

async function signToken(
  overrides: Partial<Parameters<typeof signBankConfirmationJwt>[0]> = {},
) {
  return signBankConfirmationJwt({
    ownerType: 'space',
    ownerId: 1,
    ownerSlug: 'acme',
    ownerLabel: 'Acme',
    entityType: 'business',
    legalName: 'Acme Foundation Ltd.',
    contactEmail: 'compliance@acme.org',
    requestedRails: ['eur'],
    submitterPersonId: 10,
    ...overrides,
  });
}

function rowWith(overrides: Record<string, unknown>) {
  return {
    id: 1,
    providerCustomerId: null,
    providerKycLinkId: null,
    jwtNonce: null,
    ...overrides,
  };
}

describe('validateBankConfirmationToken', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('needs terms while the nonce is live, without claiming or calling Bridge', async () => {
    const { token, nonce } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ jwtNonce: nonce }),
    );

    const result = await validateBankConfirmationToken(token, { db: mockDb });

    expect(result).toEqual({
      ok: true,
      state: 'needs_terms',
      ownerType: 'space',
      ownerLabel: 'Acme',
    });
    expect(claimBankCustomerForConfirmation).not.toHaveBeenCalled();
    expect(createCustomer).not.toHaveBeenCalled();
    expect(createTosLink).not.toHaveBeenCalled();
  });

  it('is already done when the token owner has a customer id (nonce is cleared by then)', async () => {
    const { token } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ providerCustomerId: 'cust_1', jwtNonce: null }),
    );

    const result = await validateBankConfirmationToken(token, { db: mockDb });

    expect(result).toMatchObject({ ok: true, state: 'already_done' });
  });

  it('reads a person-owned token from the person row', async () => {
    const { token } = await signToken({ ownerType: 'person', ownerId: 7 });
    findBankCustomerByPersonAndProvider.mockResolvedValue(
      rowWith({ providerCustomerId: 'cust_p' }),
    );

    const result = await validateBankConfirmationToken(token, { db: mockDb });

    expect(findBankCustomerByPersonAndProvider).toHaveBeenCalledWith(
      expect.objectContaining({ personId: 7 }),
      expect.anything(),
    );
    expect(result).toMatchObject({ ok: true, state: 'already_done' });
  });

  it('rejects an invalid token', async () => {
    const result = await validateBankConfirmationToken('not-a-token', {
      db: mockDb,
    });
    expect(result).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects when a resend rotated the nonce (D3)', async () => {
    const { token } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ jwtNonce: 'rotated' }),
    );
    const result = await validateBankConfirmationToken(token, { db: mockDb });
    expect(result).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects when the owner has no row', async () => {
    const { token } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(null);
    const result = await validateBankConfirmationToken(token, { db: mockDb });
    expect(result).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('createBankTermsLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createTosLink.mockResolvedValue({ url: 'https://bridge.example/tos?s=1' });
  });

  it('requests a fresh terms page whose redirect_uri is the verify page with the token', async () => {
    const { token, nonce } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ jwtNonce: nonce }),
    );

    const result = await createBankTermsLink(
      token,
      { lang: 'de' },
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toEqual({ ok: true, url: 'https://bridge.example/tos?s=1' });
    const { redirectUri } = createTosLink.mock.calls[0][0];
    const url = new URL(redirectUri);
    expect(url.origin + url.pathname).toBe(
      'https://app.example/de/verify/banking',
    );
    expect(url.searchParams.get('token')).toBe(token);
  });

  it('falls back to en for an unusable locale', async () => {
    const { token, nonce } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ jwtNonce: nonce }),
    );
    await createBankTermsLink(
      token,
      { lang: '../evil' },
      { db: mockDb },
      { kycProvider: mockProvider },
    );
    expect(new URL(createTosLink.mock.calls[0][0].redirectUri).pathname).toBe(
      '/en/verify/banking',
    );
  });

  it('does not request a link for a finished onboarding', async () => {
    const { token } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ providerCustomerId: 'cust_1' }),
    );
    const result = await createBankTermsLink(
      token,
      {},
      { db: mockDb },
      { kycProvider: mockProvider },
    );
    expect(result).toEqual({ ok: false, reason: 'already_done' });
    expect(createTosLink).not.toHaveBeenCalled();
  });
});

describe('completeBankOnboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    claimBankCustomerForConfirmation.mockImplementation(
      async ({ id }: { id: number }) => ({ id, jwtNonce: null }),
    );
    finalizeClaimedBankCustomer.mockImplementation(
      async (input: Record<string, unknown>) => ({ ...input }),
    );
    createCustomer.mockResolvedValue({
      kind: 'created',
      providerCustomerId: 'cust_new',
    });
  });

  /** The claim id this request wrote: a fresh one, never the link's own nonce. */
  function ownClaimId(): string {
    const [{ claimId, expectedNonce }] =
      claimBankCustomerForConfirmation.mock.calls[0];
    expect(claimId).toMatch(/^[0-9a-f-]{36}$/);
    expect(claimId).not.toBe(expectedNonce);
    return claimId;
  }

  async function pending() {
    const signed = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ jwtNonce: signed.nonce }),
    );
    return signed;
  }

  it('creates the customer after the terms and records only the customer id', async () => {
    const { token } = await pending();

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toMatchObject({
      ok: true,
      ownerType: 'space',
      ownerLabel: 'Acme',
      linkedExisting: false,
    });
    expect(createCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: 'business',
        legalName: 'Acme Foundation Ltd.',
        contactEmail: 'compliance@acme.org',
        signedAgreementId: 'agreement-1',
        endorsements: ['sepa'],
      }),
    );
    const written = finalizeClaimedBankCustomer.mock.calls[0][0];
    expect(written).toEqual({
      id: 1,
      claimId: ownClaimId(),
      providerCustomerId: 'cust_new',
      requestedRails: ['eur'],
    });
    expect(written).not.toHaveProperty('providerKycLinkId');
  });

  it('keys the idempotency on both the token and the agreement id', async () => {
    const { token, nonce } = await pending();

    await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );
    expect(createCustomer.mock.calls[0][0].idempotencyKey).toBe(
      `bank-customer:${nonce}:agreement-1`,
    );

    await completeBankOnboarding(
      token,
      'agreement-2',
      { db: mockDb },
      { kycProvider: mockProvider },
    );
    expect(createCustomer.mock.calls[1][0].idempotencyKey).toBe(
      `bank-customer:${nonce}:agreement-2`,
    );
  });

  it('links the existing Bridge customer when the email was already used', async () => {
    const { token } = await pending();
    createCustomer.mockResolvedValue({
      kind: 'linked_existing',
      providerCustomerId: 'cust_old',
    });

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toMatchObject({ ok: true, linkedExisting: true });
    expect(
      finalizeClaimedBankCustomer.mock.calls[0][0].providerCustomerId,
    ).toBe('cust_old');
  });

  it('reports success without touching Bridge when the onboarding is already done', async () => {
    const { token } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ providerCustomerId: 'cust_1' }),
    );

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toMatchObject({ ok: true });
    expect(claimBankCustomerForConfirmation).not.toHaveBeenCalled();
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it('rejects an invalid token', async () => {
    const result = await completeBankOnboarding(
      'nope',
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );
    expect(result).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects when the nonce no longer matches (rotated by a resend, D3)', async () => {
    const { token } = await signToken();
    findBankCustomerBySpaceAndProvider.mockResolvedValue(
      rowWith({ jwtNonce: 'rotated' }),
    );
    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );
    expect(result).toEqual({ ok: false, reason: 'invalid' });
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it('rejects a concurrent completion that loses the compare-and-swap claim', async () => {
    const { token } = await pending();
    claimBankCustomerForConfirmation.mockResolvedValue(null);

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toEqual({ ok: false, reason: 'invalid' });
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it('rejects (without throwing) when a resend revokes the claim while Bridge is called', async () => {
    const { token } = await pending();
    finalizeClaimedBankCustomer.mockResolvedValue(null);

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toEqual({ ok: false, reason: 'invalid' });
  });

  it('releases the claim and asks for the terms again when Bridge rejects the agreement id', async () => {
    const { token, nonce } = await pending();
    createCustomer.mockResolvedValue({ kind: 'invalid_agreement' });

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toEqual({ ok: false, reason: 'terms_invalid' });
    expect(finalizeClaimedBankCustomer).not.toHaveBeenCalled();
    expect(releaseBankCustomerClaim).toHaveBeenCalledWith(
      { id: 1, claimId: ownClaimId(), restoreNonce: nonce },
      expect.anything(),
    );
  });

  it('releases the claim and reports the email in use when Bridge has it on an unusable customer', async () => {
    const { token, nonce } = await pending();
    createCustomer.mockResolvedValue({ kind: 'email_in_use' });

    const result = await completeBankOnboarding(
      token,
      'agreement-1',
      { db: mockDb },
      { kycProvider: mockProvider },
    );

    expect(result).toEqual({ ok: false, reason: 'email_in_use' });
    expect(finalizeClaimedBankCustomer).not.toHaveBeenCalled();
    expect(releaseBankCustomerClaim).toHaveBeenCalledWith(
      { id: 1, claimId: ownClaimId(), restoreNonce: nonce },
      expect.anything(),
    );
  });

  it('releases the claim if the provider call fails, so a retry or resend can proceed', async () => {
    const { token, nonce } = await pending();
    createCustomer.mockRejectedValue(new Error('bridge down'));

    await expect(
      completeBankOnboarding(
        token,
        'agreement-1',
        { db: mockDb },
        { kycProvider: mockProvider },
      ),
    ).rejects.toThrow('bridge down');

    expect(releaseBankCustomerClaim).toHaveBeenCalledWith(
      { id: 1, claimId: ownClaimId(), restoreNonce: nonce },
      expect.anything(),
    );
  });

  it('releases the claim if recording the customer fails', async () => {
    const { token, nonce } = await pending();
    finalizeClaimedBankCustomer.mockRejectedValue(new Error('db down'));

    await expect(
      completeBankOnboarding(
        token,
        'agreement-1',
        { db: mockDb },
        { kycProvider: mockProvider },
      ),
    ).rejects.toThrow('db down');

    expect(releaseBankCustomerClaim).toHaveBeenCalledWith(
      { id: 1, claimId: ownClaimId(), restoreNonce: nonce },
      expect.anything(),
    );
  });
});
