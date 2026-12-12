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
  providerKycLinkId: 'kyc_1',
  requestedRails: ['usd'],
} as never;
const db = {} as never;

describe('requestBridgeEndorsementKycLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateBankCustomer.mockImplementation(async (input) => ({
      ...(customer as object),
      ...input,
    }));
  });

  it('requests an endorsement link without dedicated and records the rail', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({
      id: 'kyc_1',
      customer_id: 'cust_1',
      kyc_link: 'https://bridge.example/verify?a=b',
      kyc_status: 'not_started',
    });

    const result = await requestBridgeEndorsementKycLink(customer, 'sepa', {
      db,
    });

    expect(bridgeGetCustomerKycLink.mock.calls[0][1]).toMatchObject({
      endorsement: 'sepa',
      dedicated: false,
    });
    expect(updateBankCustomer).toHaveBeenCalledTimes(1);
    expect(result.kycLinkUrl).toBe('https://bridge.example/verify?a=b');
  });

  it('rejects an unsupported endorsement with a 400, not a 500', async () => {
    await expect(
      requestBridgeEndorsementKycLink(customer, 'ach', { db }),
    ).rejects.toMatchObject({ name: 'BankOnboardingError', status: 400 });
    expect(bridgeGetCustomerKycLink).not.toHaveBeenCalled();
  });

  it('does not send an email query param', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({
      id: 'kyc_1',
      customer_id: 'cust_1',
      kyc_link: 'https://bridge.example/verify',
      kyc_status: 'not_started',
    });
    await requestBridgeEndorsementKycLink(customer, 'sepa', { db });
    expect(bridgeGetCustomerKycLink.mock.calls[0][1]).not.toHaveProperty(
      'email',
    );
  });

  it('source_of_funds uses dedicated=true, returns the url as-is and writes nothing', async () => {
    const url = 'https://api.sandbox.bridge.xyz/hosted/link/Tok_en-1';
    bridgeGetCustomerKycLink.mockResolvedValue({
      id: 'kyc_1',
      kyc_link: url,
      kyc_status: 'not_started',
    });

    const result = await requestBridgeEndorsementKycLink(customer, 'base', {
      db,
      purpose: 'source_of_funds',
    });

    expect(bridgeGetCustomerKycLink.mock.calls[0][1]).toMatchObject({
      endorsement: 'base',
      dedicated: true,
    });
    expect(updateBankCustomer).not.toHaveBeenCalled();
    expect(result.kycLinkUrl).toBe(url);
  });

  it('passes an empty url (nothing outstanding) through unchanged', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({
      id: 'kyc_1',
      kyc_link: '',
      kyc_status: 'approved',
    });

    const result = await requestBridgeEndorsementKycLink(customer, 'base', {
      db,
      purpose: 'source_of_funds',
    });

    expect(result.kycLinkUrl).toBe('');
  });

  it('requires a Bridge customer id', async () => {
    await expect(
      requestBridgeEndorsementKycLink(
        { ...(customer as object), providerCustomerId: null } as never,
        'base',
        { db, purpose: 'source_of_funds' },
      ),
    ).rejects.toThrow(/not ready/);
  });
});
