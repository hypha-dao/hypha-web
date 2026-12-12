import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const bridgeGetCustomerKycLink = vi.fn();
const bridgeGetCustomerTosAcceptanceLink = vi.fn();

vi.mock('../../../common/server/bridge-client', () => ({
  bridgeGetCustomerKycLink: (...args: unknown[]) =>
    bridgeGetCustomerKycLink(...args),
  bridgeGetCustomerTosAcceptanceLink: (...args: unknown[]) =>
    bridgeGetCustomerTosAcceptanceLink(...args),
}));

import { requestBridgeVerificationLink } from '../request-bridge-verification-link';

const redirectUri = 'https://app.example/en/my-wallet/banking?banking=return';
const customer = { providerCustomerId: 'cust_1' };

describe('requestBridgeVerificationLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('kyc: requests the customer kyc_link with the return url', async () => {
    bridgeGetCustomerKycLink.mockResolvedValue({ url: 'https://b/kyc' });
    const link = await requestBridgeVerificationLink(customer, 'kyc', {
      redirectUri,
    });
    expect(link).toEqual({ url: 'https://b/kyc' });
    expect(bridgeGetCustomerKycLink).toHaveBeenCalledWith('cust_1', {
      redirectUri,
    });
  });

  it('tos: requests the tos_acceptance_link with the return url', async () => {
    bridgeGetCustomerTosAcceptanceLink.mockResolvedValue({
      url: 'https://b/tos',
    });
    const link = await requestBridgeVerificationLink(customer, 'tos', {
      redirectUri,
    });
    expect(link).toEqual({ url: 'https://b/tos' });
    expect(bridgeGetCustomerTosAcceptanceLink).toHaveBeenCalledWith('cust_1', {
      redirectUri,
    });
    expect(bridgeGetCustomerKycLink).not.toHaveBeenCalled();
  });

  it('refuses a row without a Bridge customer (still waiting for email and terms)', async () => {
    await expect(
      requestBridgeVerificationLink({ providerCustomerId: null }, 'kyc', {
        redirectUri,
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('maps a Bridge 404 to a user-facing error', async () => {
    bridgeGetCustomerKycLink.mockRejectedValue(
      Object.assign(new Error('nope'), { status: 404, body: {} }),
    );
    await expect(
      requestBridgeVerificationLink(customer, 'kyc', { redirectUri }),
    ).rejects.toMatchObject({ name: 'BankOnboardingError', status: 404 });
  });
});
