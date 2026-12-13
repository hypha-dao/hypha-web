import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const bridgeGetCustomerKycLink = vi.fn();
const updateBankCustomer = vi.fn();

vi.mock('../../../common/server/bridge-client', () => ({
  bridgeGetCustomerKycLink: (...args: unknown[]) =>
    bridgeGetCustomerKycLink(...args),
}));
vi.mock('../mutations', () => ({
  updateBankCustomer: (...args: unknown[]) => updateBankCustomer(...args),
}));

import { requestBridgeEndorsementKycLink } from '../request-bridge-endorsement-kyc-link';

const customer = {
  id: 1,
  providerCustomerId: 'cust_1',
  providerKycLinkId: null,
  requestedRails: ['usd'],
} as never;
const db = {} as never;
const redirectUri = 'https://app.example/en/dho/acme/treasury?banking=return';

describe('requestBridgeEndorsementKycLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateBankCustomer.mockImplementation(async (input) => ({
      ...(customer as object),
      ...input,
    }));
  });

  it('requests an endorsement link without dedicated, with the return url, and records the rail', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({
      url: 'https://bridge.example/verify?a=b',
    });

    const result = await requestBridgeEndorsementKycLink(customer, 'sepa', {
      db,
      redirectUri,
    });

    expect(bridgeGetCustomerKycLink).toHaveBeenCalledWith('cust_1', {
      endorsement: 'sepa',
      dedicated: false,
      redirectUri,
    });
    expect(updateBankCustomer).toHaveBeenCalledTimes(1);
    // Only the requested rails change; no kyc link id is written any more.
    expect(updateBankCustomer.mock.calls[0][0]).toEqual({
      id: 1,
      requestedRails: ['usd', 'eur'],
    });
    expect(result.kycLinkUrl).toBe('https://bridge.example/verify?a=b');
  });

  it('rejects an unsupported endorsement with a 400, not a 500', async () => {
    await expect(
      requestBridgeEndorsementKycLink(customer, 'ach', { db, redirectUri }),
    ).rejects.toMatchObject({ name: 'BankOnboardingError', status: 400 });
    expect(bridgeGetCustomerKycLink).not.toHaveBeenCalled();
  });

  it('does not send an email param', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({
      url: 'https://bridge.example/verify',
    });
    await requestBridgeEndorsementKycLink(customer, 'sepa', {
      db,
      redirectUri,
    });
    expect(bridgeGetCustomerKycLink.mock.calls[0][1]).not.toHaveProperty(
      'email',
    );
  });

  it('source_of_funds uses dedicated=true, returns the url as-is and writes nothing', async () => {
    const url = 'https://api.sandbox.bridge.xyz/hosted/link/Tok_en-1';
    bridgeGetCustomerKycLink.mockResolvedValue({ url });

    const result = await requestBridgeEndorsementKycLink(customer, 'base', {
      db,
      redirectUri,
      purpose: 'source_of_funds',
    });

    expect(bridgeGetCustomerKycLink.mock.calls[0][1]).toMatchObject({
      endorsement: 'base',
      dedicated: true,
      redirectUri,
    });
    expect(updateBankCustomer).not.toHaveBeenCalled();
    expect(result.kycLinkUrl).toBe(url);
  });

  it('passes an empty url (nothing outstanding) through unchanged', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({ url: '' });

    const result = await requestBridgeEndorsementKycLink(customer, 'base', {
      db,
      redirectUri,
      purpose: 'source_of_funds',
    });

    expect(result.kycLinkUrl).toBe('');
  });

  it('requires a Bridge customer id', async () => {
    await expect(
      requestBridgeEndorsementKycLink(
        { ...(customer as object), providerCustomerId: null } as never,
        'base',
        { db, redirectUri, purpose: 'source_of_funds' },
      ),
    ).rejects.toThrow(/not ready/);
  });
});
