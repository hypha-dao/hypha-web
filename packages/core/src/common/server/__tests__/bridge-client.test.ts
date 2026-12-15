import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  bridgeCreateCustomer,
  bridgeCreateTosLink,
  bridgeGetCustomerKycLink,
  bridgeGetCustomerTosAcceptanceLink,
  buildCustomerKycLinkQuery,
  readBridgeHostedLink,
} from '../bridge-client';

const fetchMock = vi.fn();

vi.stubGlobal('fetch', fetchMock);

function bridgeError(status: number, body: unknown) {
  return {
    ok: false,
    status,
    text: async () => JSON.stringify(body),
  };
}

describe('Customers API creation', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    process.env.BRIDGE_API_KEY = 'test-key';
    process.env.BRIDGE_API_BASE_URL = 'https://api.sandbox.bridge.xyz';
  });

  describe('bridgeCreateTosLink', () => {
    it('posts to /v0/customers/tos_links and adds redirect_uri to the returned url', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            url: 'https://dashboard.bridge.xyz/accept-terms?x=1',
          }),
      });

      const link = await bridgeCreateTosLink({
        redirectUri: 'https://app.example/en/verify/banking?token=abc.def',
      });

      expect(String(fetchMock.mock.calls[0][0])).toBe(
        'https://api.sandbox.bridge.xyz/v0/customers/tos_links',
      );
      expect(fetchMock.mock.calls[0][1].method).toBe('POST');
      const url = new URL(link.url);
      expect(url.searchParams.get('x')).toBe('1');
      expect(url.searchParams.get('redirect_uri')).toBe(
        'https://app.example/en/verify/banking?token=abc.def',
      );
    });
  });

  describe('bridgeCreateCustomer', () => {
    const body = {
      type: 'business' as const,
      signed_agreement_id: 'agr-1',
      email: 'compliance@acme.org',
      business_legal_name: 'Acme',
    };

    it('posts the body with the idempotency key and returns the customer', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            id: 'cust_1',
            type: 'business',
            status: 'not_started',
          }),
      });

      const result = await bridgeCreateCustomer(body, 'key-1');

      expect(result).toMatchObject({
        kind: 'created',
        customer: { id: 'cust_1' },
      });
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe('https://api.sandbox.bridge.xyz/v0/customers');
      expect(init.headers['Idempotency-Key']).toBe('key-1');
      expect(JSON.parse(init.body)).toEqual(body);
    });

    it('reports a duplicate email as a result, not an error', async () => {
      fetchMock.mockResolvedValue(
        bridgeError(400, {
          code: 'invalid_parameters',
          source: {
            location: 'body',
            key: { email: 'A customer with this email already exists' },
          },
        }),
      );
      await expect(bridgeCreateCustomer(body, 'key-1')).resolves.toEqual({
        kind: 'duplicate_email',
      });
    });

    it('reports an invalid or used agreement id as a result', async () => {
      fetchMock.mockResolvedValue(
        bridgeError(400, {
          code: 'invalid_parameters',
          source: {
            location: 'body',
            key: { signed_agreement_id: 'Invalid or used signed_agreement_id' },
          },
        }),
      );
      await expect(bridgeCreateCustomer(body, 'key-1')).resolves.toEqual({
        kind: 'invalid_agreement',
      });
    });

    it('still throws on other 400s and on a Bad Idempotency Key 422', async () => {
      fetchMock.mockResolvedValueOnce(
        bridgeError(400, {
          code: 'invalid_parameters',
          source: {
            location: 'body',
            key: { endorsements: 'x is not a valid value' },
          },
        }),
      );
      await expect(bridgeCreateCustomer(body, 'key-1')).rejects.toMatchObject({
        status: 400,
      });

      fetchMock.mockResolvedValueOnce(
        bridgeError(422, {
          code: 'bad_idempotency_key',
          message: 'Bad Idempotency Key',
        }),
      );
      await expect(bridgeCreateCustomer(body, 'key-1')).rejects.toMatchObject({
        status: 422,
      });
    });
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
