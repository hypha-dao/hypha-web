import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  bridgeCreateKycLink,
  bridgeGetCustomerKycLink,
  buildCustomerKycLinkQuery,
  normalizeBridgeCustomerKycLinkResponse,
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

  it('normalizes endorsement KYC link responses with only url', () => {
    const normalized = normalizeBridgeCustomerKycLinkResponse(
      {
        url: 'https://bridge.withpersona.com/verify?reference-id=abc',
      },
      { customerId: 'cust_1', existingKycLinkId: 'link_1' },
    );

    expect(normalized.kyc_link).toBe(
      'https://bridge.withpersona.com/verify?reference-id=abc',
    );
    expect(normalized.id).toBe('link_1');
    expect(normalized.customer_id).toBe('cust_1');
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
    expect(link.kyc_link).toBe(url);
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

  it('prefers a non-empty kyc_link over an empty url', () => {
    const normalized = normalizeBridgeCustomerKycLinkResponse(
      { url: '', kyc_link: 'https://bridge.example/verify?a=1' },
      { customerId: 'cust_1', existingKycLinkId: 'link_1' },
    );
    expect(normalized.kyc_link).toBe('https://bridge.example/verify?a=1');
  });

  it('keeps an empty url (nothing outstanding) instead of throwing', () => {
    const normalized = normalizeBridgeCustomerKycLinkResponse(
      { url: '' },
      { customerId: 'cust_1', existingKycLinkId: 'link_1' },
    );
    expect(normalized.kyc_link).toBe('');
  });
});
