import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  bridgeCreateKycLink,
  bridgeGetCustomerKycLink,
  bridgeGetCustomerTosAcceptanceLink,
  buildCustomerKycLinkQuery,
  readBridgeHostedLink,
} from '../bridge-client';

const fetchMock = vi.fn();

vi.stubGlobal('fetch', fetchMock);

describe('bridgeCreateKycLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    process.env.BRIDGE_API_KEY = 'test-key';
    process.env.BRIDGE_API_BASE_URL = 'https://api.sandbox.bridge.xyz';
  });

  it('returns existing_kyc_link from 400 as a successful response', async () => {
    const existing = {
      id: 'kyc_existing_1',
      customer_id: 'cust_existing',
      kyc_link: 'https://bridge.example/kyc/existing',
      tos_link: 'https://bridge.example/tos/existing',
      kyc_status: 'under_review',
      tos_status: 'approved',
      created_at: '2026-05-18T00:00:00Z',
    };

    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          code: 'duplicate',
          existing_kyc_link: existing,
        }),
    });

    const result = await bridgeCreateKycLink(
      {
        full_name: 'Acme Foundation Ltd.',
        email: 'compliance@acme.org',
        type: 'business',
      },
      '550e8400-e29b-41d4-a716-446655440000',
    );

    expect(result).toEqual(existing);
  });

  it('still throws on 400 without existing_kyc_link', async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ message: 'Invalid email' }),
    });

    await expect(
      bridgeCreateKycLink(
        {
          full_name: 'Acme',
          email: 'bad@example.com',
          type: 'business',
        },
        '550e8400-e29b-41d4-a716-446655440000',
      ),
    ).rejects.toThrow(/Bridge API error \(400\)/);
  });
});

describe('buildCustomerKycLinkQuery', () => {
  it('returns an empty query without options', () => {
    expect(buildCustomerKycLinkQuery()).toBe('');
    expect(buildCustomerKycLinkQuery({})).toBe('');
  });

  it('adds dedicated=true only when requested', () => {
    expect(
      buildCustomerKycLinkQuery({ endorsement: 'base', dedicated: true }),
    ).toBe('?endorsement=base&dedicated=true');
    expect(
      buildCustomerKycLinkQuery({ endorsement: 'base', dedicated: false }),
    ).toBe('?endorsement=base');
  });

  it('never sends an email param (Bridge ignores it)', () => {
    expect(
      buildCustomerKycLinkQuery({
        endorsement: 'base',
        email: 'a@b.co',
      } as never),
    ).toBe('?endorsement=base');
  });
});

describe('bridgeGetCustomerKycLink — dedicated links', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    process.env.BRIDGE_API_KEY = 'test-key';
    process.env.BRIDGE_API_BASE_URL = 'https://api.sandbox.bridge.xyz';
  });

  it('sends dedicated=true and returns the url exactly as received', async () => {
    const url = 'https://api.sandbox.bridge.xyz/hosted/link/AbC_123?x=1&y=%2F';
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ url }),
    });

    const link = await bridgeGetCustomerKycLink('cust_1', {
      endorsement: 'base',
      dedicated: true,
    });

    expect(String(fetchMock.mock.calls[0][0])).toContain(
      '/v0/customers/cust_1/kyc_link?endorsement=base&dedicated=true',
    );
    expect(link.url).toBe(url);
  });

  it('rejects an empty url when the link is not dedicated', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ url: '' }),
    });

    await expect(
      bridgeGetCustomerKycLink('cust_1', { endorsement: 'sepa' }),
    ).rejects.toThrow(/empty customer KYC link/);
  });

  it('sends redirect_uri on the request', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ url: 'https://bridge.example/l/1' }),
    });
    await bridgeGetCustomerKycLink('cust_1', {
      endorsement: 'base',
      redirectUri: 'https://app.example/en/dho/a/treasury?tab=x&banking=return',
    });
    const requested = String(fetchMock.mock.calls[0][0]);
    const params = new URL(requested).searchParams;
    expect(params.get('redirect_uri')).toBe(
      'https://app.example/en/dho/a/treasury?tab=x&banking=return',
    );
  });

  it('prefers a non-empty kyc_link over an empty url', () => {
    expect(
      readBridgeHostedLink({
        url: '',
        kyc_link: 'https://bridge.example/v?a=1',
      }).url,
    ).toBe('https://bridge.example/v?a=1');
  });

  it('keeps an empty url (nothing outstanding) instead of throwing', () => {
    expect(readBridgeHostedLink({ url: '' }).url).toBe('');
  });

  it('rejects a response with no link at all', () => {
    expect(() => readBridgeHostedLink({ nope: true })).toThrow(/unexpected/);
  });
});

describe('bridgeGetCustomerTosAcceptanceLink', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    process.env.BRIDGE_API_KEY = 'test-key';
    process.env.BRIDGE_API_BASE_URL = 'https://api.sandbox.bridge.xyz';
  });

  it('requests the link by customer id and adds redirect_uri', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          url: 'https://dashboard.bridge.xyz/accept-terms?session=s1',
        }),
    });
    const link = await bridgeGetCustomerTosAcceptanceLink('cust_1', {
      redirectUri: 'https://app.example/back',
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      '/v0/customers/cust_1/tos_acceptance_link',
    );
    const url = new URL(link.url);
    expect(url.searchParams.get('session')).toBe('s1');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://app.example/back',
    );
  });
});
