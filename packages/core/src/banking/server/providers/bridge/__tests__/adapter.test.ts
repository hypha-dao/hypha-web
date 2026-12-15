import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createBridgeKycProvider } from '../adapter';

const bridgeCreateCustomer = vi.fn();
const bridgeCreateTosLink = vi.fn();
const bridgeFindCustomerByEmail = vi.fn();
const bridgeCreateVirtualAccount = vi.fn();
const bridgeCreateTransfer = vi.fn();
const bridgeCreateExternalAccount = vi.fn();
const bridgeCreateLiquidationAddress = vi.fn();

vi.mock('../../../../../common/server/bridge-client', () => ({
  bridgeCreateCustomer: (...args: unknown[]) => bridgeCreateCustomer(...args),
  bridgeCreateTosLink: (...args: unknown[]) => bridgeCreateTosLink(...args),
  bridgeFindCustomerByEmail: (...args: unknown[]) =>
    bridgeFindCustomerByEmail(...args),
  bridgeCreateVirtualAccount: (...args: unknown[]) =>
    bridgeCreateVirtualAccount(...args),
  bridgeCreateTransfer: (...args: unknown[]) => bridgeCreateTransfer(...args),
  bridgeCreateExternalAccount: (...args: unknown[]) =>
    bridgeCreateExternalAccount(...args),
  bridgeCreateLiquidationAddress: (...args: unknown[]) =>
    bridgeCreateLiquidationAddress(...args),
}));

describe('createBridgeKycProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bridgeCreateCustomer.mockResolvedValue({
      kind: 'created',
      customer: { id: 'cust_1', type: 'business' },
    });
  });

  const KEY = '550e8400-e29b-41d4-a716-446655440000';

  describe('createTosLink', () => {
    it('requests a terms link with the redirect uri', async () => {
      bridgeCreateTosLink.mockResolvedValue({
        url: 'https://bridge.example/t',
      });
      const provider = createBridgeKycProvider();
      const link = await provider.createTosLink({
        redirectUri: 'https://app.example/en/verify/banking?token=abc',
      });
      expect(link.url).toBe('https://bridge.example/t');
      expect(bridgeCreateTosLink).toHaveBeenCalledWith({
        redirectUri: 'https://app.example/en/verify/banking?token=abc',
      });
    });
  });

  describe('createCustomer', () => {
    it('maps a business with the agreement id, name, email and endorsements', async () => {
      const provider = createBridgeKycProvider();
      const result = await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme Foundation Ltd.',
        contactEmail: 'compliance@acme.org',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
        endorsements: ['base', 'sepa'],
      });

      expect(result).toEqual({ kind: 'created', providerCustomerId: 'cust_1' });
      expect(bridgeCreateCustomer).toHaveBeenCalledWith(
        {
          type: 'business',
          signed_agreement_id: 'agreement-1',
          email: 'compliance@acme.org',
          business_legal_name: 'Acme Foundation Ltd.',
          endorsements: ['base', 'sepa'],
        },
        KEY,
      );
    });

    it('sends default deposit-corridor endorsements when none provided', async () => {
      const provider = createBridgeKycProvider();
      await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme',
        contactEmail: 'a@acme.org',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      expect(bridgeCreateCustomer.mock.calls[0][0].endorsements).toEqual([
        'base',
        'sepa',
      ]);
    });

    it('sends first and last name for an individual with a two-word legal name', async () => {
      const provider = createBridgeKycProvider();
      await provider.createCustomer({
        entityType: 'individual',
        legalName: 'Jane Doe',
        contactEmail: 'jane@example.com',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      const body = bridgeCreateCustomer.mock.calls[0][0];
      expect(body).toMatchObject({
        type: 'individual',
        first_name: 'Jane',
        last_name: 'Doe',
      });
      expect(body).not.toHaveProperty('business_legal_name');
    });

    it('sends Latin-1 accented names as they are', async () => {
      const provider = createBridgeKycProvider();
      await provider.createCustomer({
        entityType: 'individual',
        legalName: 'José Müller',
        contactEmail: 'jose@example.com',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      expect(bridgeCreateCustomer.mock.calls[0][0]).toMatchObject({
        first_name: 'José',
        last_name: 'Müller',
      });
    });

    it.each([
      'Jane',
      'Maria de la Cruz',
      'J D',
      'A. B.',
      'Иван Иванов',
      '王 小明',
    ])(
      'leaves the name to the Bridge form when %s cannot be split safely',
      async (legalName) => {
        const provider = createBridgeKycProvider();
        await provider.createCustomer({
          entityType: 'individual',
          legalName,
          contactEmail: 'jane@example.com',
          signedAgreementId: 'agreement-1',
          idempotencyKey: KEY,
        });
        const body = bridgeCreateCustomer.mock.calls[0][0];
        expect(body).not.toHaveProperty('first_name');
        expect(body).not.toHaveProperty('last_name');
        expect(body.email).toBe('jane@example.com');
      },
    );

    it('rejects endorsements that are not valid Bridge rails', async () => {
      const provider = createBridgeKycProvider();
      await expect(
        provider.createCustomer({
          entityType: 'business',
          legalName: 'Acme',
          contactEmail: 'a@acme.org',
          signedAgreementId: 'agreement-1',
          idempotencyKey: KEY,
          endorsements: ['not_a_bridge_rail'],
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect(bridgeCreateCustomer).not.toHaveBeenCalled();
    });

    it('links the existing customer when the email is already used', async () => {
      bridgeCreateCustomer.mockResolvedValue({ kind: 'duplicate_email' });
      bridgeFindCustomerByEmail.mockResolvedValue({
        id: 'cust_existing',
        type: 'business',
      });
      const provider = createBridgeKycProvider();
      const result = await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme',
        contactEmail: 'a@acme.org',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      expect(result).toEqual({
        kind: 'linked_existing',
        providerCustomerId: 'cust_existing',
      });
      expect(bridgeFindCustomerByEmail).toHaveBeenCalledWith('a@acme.org');
    });

    it('retries the lookup lowercased before giving up', async () => {
      bridgeCreateCustomer.mockResolvedValue({ kind: 'duplicate_email' });
      bridgeFindCustomerByEmail
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'cust_existing', type: 'business' });
      const provider = createBridgeKycProvider();
      const result = await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme',
        contactEmail: ' A@Acme.org ',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      expect(bridgeFindCustomerByEmail.mock.calls).toEqual([
        ['A@Acme.org'],
        ['a@acme.org'],
      ]);
      expect(result).toEqual({
        kind: 'linked_existing',
        providerCustomerId: 'cust_existing',
      });
    });

    it('reports the email as in use when Bridge finds no customer for it', async () => {
      bridgeCreateCustomer.mockResolvedValue({ kind: 'duplicate_email' });
      bridgeFindCustomerByEmail.mockResolvedValue(null);
      const provider = createBridgeKycProvider();
      const result = await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme',
        contactEmail: 'a@acme.org',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      expect(result).toEqual({ kind: 'email_in_use' });
    });

    it('does not link a customer of the other type', async () => {
      bridgeCreateCustomer.mockResolvedValue({ kind: 'duplicate_email' });
      bridgeFindCustomerByEmail.mockResolvedValue({
        id: 'cust_personal',
        type: 'individual',
      });
      const provider = createBridgeKycProvider();
      const result = await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme',
        contactEmail: 'a@acme.org',
        signedAgreementId: 'agreement-1',
        idempotencyKey: KEY,
      });
      expect(result).toEqual({ kind: 'email_in_use' });
    });

    it('reports an unusable agreement id', async () => {
      bridgeCreateCustomer.mockResolvedValue({ kind: 'invalid_agreement' });
      const provider = createBridgeKycProvider();
      const result = await provider.createCustomer({
        entityType: 'business',
        legalName: 'Acme',
        contactEmail: 'a@acme.org',
        signedAgreementId: 'used',
        idempotencyKey: KEY,
      });
      expect(result).toEqual({ kind: 'invalid_agreement' });
    });
  });

  describe('provisionVirtualAccount', () => {
    beforeEach(() => {
      bridgeCreateVirtualAccount.mockResolvedValue({
        id: 'va_1',
        status: 'activated',
        source: { currency: 'eur', payment_rail: 'sepa' },
        source_deposit_instructions: {
          iban: 'DE89370400440532013000',
          bic: 'COBADEFFXXX',
          bank_name: 'Bridge Bank',
        },
      });
    });

    it('calls Bridge with source currency and Base USDC destination', async () => {
      const provider = createBridgeKycProvider();
      await provider.provisionVirtualAccount({
        customerId: 'cust_1',
        currency: 'eur',
        destinationAddress: '0xtreasury',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440001',
      });

      expect(bridgeCreateVirtualAccount).toHaveBeenCalledWith(
        'cust_1',
        {
          source: { currency: 'eur' },
          destination: {
            payment_rail: 'base',
            currency: 'usdc',
            address: '0xtreasury',
          },
        },
        '550e8400-e29b-41d4-a716-446655440001',
      );
    });

    it('passes destinationCurrency when provided', async () => {
      const provider = createBridgeKycProvider();
      await provider.provisionVirtualAccount({
        customerId: 'cust_1',
        currency: 'eur',
        destinationAddress: '0xtreasury',
        destinationCurrency: 'eurc',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440005',
      });

      expect(bridgeCreateVirtualAccount).toHaveBeenCalledWith(
        'cust_1',
        expect.objectContaining({
          destination: expect.objectContaining({ currency: 'eurc' }),
        }),
        '550e8400-e29b-41d4-a716-446655440005',
      );
    });

    it('maps response to provider-agnostic result', async () => {
      const provider = createBridgeKycProvider();
      const result = await provider.provisionVirtualAccount({
        customerId: 'cust_1',
        currency: 'eur',
        destinationAddress: '0xtreasury',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440001',
      });

      expect(result).toEqual({
        providerVirtualAccountId: 'va_1',
        currency: 'eur',
        paymentRail: 'sepa',
        depositInstructions: {
          iban: 'DE89370400440532013000',
          bic: 'COBADEFFXXX',
          bank_name: 'Bridge Bank',
        },
        destination: {
          currency: 'usdc',
          paymentRail: 'base',
          address: '0xtreasury',
        },
        developerFeePercent: null,
        status: 'activated',
      });
    });

    it('maps sandbox response with currency on source_deposit_instructions only', async () => {
      bridgeCreateVirtualAccount.mockResolvedValueOnce({
        id: '5132d8b5-02c3-4436-8290-835b8157d180',
        status: 'activated',
        customer_id: 'cust_1',
        source_deposit_instructions: {
          currency: 'eur',
          iban: 'LU204080000025759864',
          bic: 'BCIRLULL',
          bank_name: 'Banking Circle S.A.',
          payment_rails: ['sepa'],
        },
        destination: {
          currency: 'usdc',
          payment_rail: 'base',
          address: '0xtreasury',
        },
      });

      const provider = createBridgeKycProvider();
      const result = await provider.provisionVirtualAccount({
        customerId: 'cust_1',
        currency: 'eur',
        destinationAddress: '0xtreasury',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440004',
      });

      expect(result).toEqual({
        providerVirtualAccountId: '5132d8b5-02c3-4436-8290-835b8157d180',
        currency: 'eur',
        paymentRail: 'sepa',
        depositInstructions: expect.objectContaining({
          iban: 'LU204080000025759864',
          payment_rails: ['sepa'],
        }),
        destination: {
          currency: 'usdc',
          paymentRail: 'base',
          address: '0xtreasury',
        },
        developerFeePercent: null,
        status: 'activated',
      });
    });

    it('falls back to currency map when payment_rail is absent on response', async () => {
      bridgeCreateVirtualAccount.mockResolvedValueOnce({
        id: 'va_2',
        status: 'activated',
        source: { currency: 'usd' },
        source_deposit_instructions: {
          bank_routing_number: '021000021',
          bank_account_number: '123456789',
        },
      });

      const provider = createBridgeKycProvider();
      const result = await provider.provisionVirtualAccount({
        customerId: 'cust_1',
        currency: 'usd',
        destinationAddress: '0xtreasury',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440002',
      });

      expect(result.paymentRail).toBe('ach');
    });

    it('rejects unsupported currency before calling Bridge', async () => {
      const provider = createBridgeKycProvider();

      await expect(
        provider.provisionVirtualAccount({
          customerId: 'cust_1',
          currency: 'kes',
          destinationAddress: '0xtreasury',
          idempotencyKey: '550e8400-e29b-41d4-a716-446655440003',
        }),
      ).rejects.toThrow(/Unsupported virtual account currency/);

      expect(bridgeCreateVirtualAccount).not.toHaveBeenCalled();
    });
  });

  describe('createTransfer', () => {
    beforeEach(() => {
      bridgeCreateTransfer.mockResolvedValue({
        id: 'transfer_1',
        state: 'awaiting_funds',
        on_behalf_of: 'cust_1',
        amount: null,
        source: { payment_rail: 'ach_push', currency: 'usd' },
        destination: {
          payment_rail: 'base',
          currency: 'usdc',
          to_address: '0xtreasury',
        },
        source_deposit_instructions: {
          bank_account_number: '123456789',
          bank_routing_number: '101019644',
          currency: 'usd',
          deposit_message: 'BRG7depositmessage',
        },
      });
    });

    it('calls Bridge with flexible_amount when amount is omitted', async () => {
      const provider = createBridgeKycProvider();
      await provider.createTransfer({
        customerId: 'cust_1',
        currency: 'usd',
        paymentRail: 'ach_push',
        destinationAddress: '0xtreasury',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440010',
      });

      expect(bridgeCreateTransfer).toHaveBeenCalledWith(
        {
          on_behalf_of: 'cust_1',
          source: { payment_rail: 'ach_push', currency: 'usd' },
          destination: {
            payment_rail: 'base',
            currency: 'usdc',
            to_address: '0xtreasury',
          },
          features: { flexible_amount: true },
          developer_fee_percent: '0.0',
        },
        '550e8400-e29b-41d4-a716-446655440010',
      );
    });

    it('sends fixed amount when amount is provided', async () => {
      const provider = createBridgeKycProvider();
      await provider.createTransfer({
        customerId: 'cust_1',
        currency: 'eur',
        paymentRail: 'sepa',
        destinationAddress: '0xtreasury',
        amount: '500.00',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440011',
      });

      const [body] = bridgeCreateTransfer.mock.calls[0] as [
        Record<string, unknown>,
        string,
      ];
      expect(body.amount).toBe('500.00');
      expect(body.developer_fee).toBe('0.0');
      expect(body).not.toHaveProperty('features');
    });

    it('maps response including deposit_message', async () => {
      const provider = createBridgeKycProvider();
      const result = await provider.createTransfer({
        customerId: 'cust_1',
        currency: 'usd',
        paymentRail: 'ach_push',
        destinationAddress: '0xtreasury',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440012',
      });

      expect(result).toEqual({
        providerTransferId: 'transfer_1',
        currency: 'usd',
        paymentRail: 'ach_push',
        amount: null,
        depositMessage: 'BRG7depositmessage',
        depositInstructions: expect.objectContaining({
          deposit_message: 'BRG7depositmessage',
        }),
        destination: {
          currency: 'usdc',
          paymentRail: 'base',
          address: '0xtreasury',
        },
        developerFeePercent: null,
        status: 'awaiting_funds',
      });
    });
  });

  describe('registerExternalAccount', () => {
    beforeEach(() => {
      bridgeCreateExternalAccount.mockResolvedValue({
        id: 'ext_1',
        currency: 'usd',
        active: true,
        bank_name: 'Lead Bank',
        account_owner_name: 'Acme DAO',
        last_4: '9123',
      });
    });

    it('maps USD ACH external account request', async () => {
      const provider = createBridgeKycProvider();
      const result = await provider.registerExternalAccount({
        customerId: 'cust_1',
        railKey: 'usd_ach',
        bankName: 'Lead Bank',
        accountName: 'Operating',
        accountOwnerName: 'Acme DAO',
        accountOwnerType: 'business',
        businessName: 'Acme DAO',
        routingNumber: '101019644',
        accountNumber: '215268129123',
        checkingOrSavings: 'checking',
        address: {
          street_line_1: '923 Folsom Street',
          city: 'San Francisco',
          subdivision: 'CA',
          postal_code: '94107',
          country: 'USA',
        },
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440020',
      });

      expect(bridgeCreateExternalAccount).toHaveBeenCalledWith(
        'cust_1',
        expect.objectContaining({
          currency: 'usd',
          account_type: 'us',
          account: {
            routing_number: '101019644',
            account_number: '215268129123',
            checking_or_savings: 'checking',
          },
        }),
        '550e8400-e29b-41d4-a716-446655440020',
      );
      expect(result.providerExternalAccountId).toBe('ext_1');
      expect(result.accountLast4).toBe('9123');
    });

    it('strips hyphens from sort_code before sending to Bridge (GBP)', async () => {
      bridgeCreateExternalAccount.mockResolvedValueOnce({
        id: 'ext_gbp_1',
        currency: 'gbp',
        active: true,
        bank_name: 'Barclays',
        account_owner_name: 'Acme DAO',
        last_4: '5678',
      });

      const provider = createBridgeKycProvider();
      await provider.registerExternalAccount({
        customerId: 'cust_1',
        railKey: 'gbp',
        bankName: 'Barclays',
        accountName: 'Operating',
        accountOwnerName: 'Acme DAO',
        sortCode: '20-00-00',
        accountNumber: '12345678',
        address: {
          street_line_1: '10 Downing Street',
          city: 'London',
          postal_code: 'SW1A 2AA',
          country: 'GBR',
        },
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440030',
      });

      expect(bridgeCreateExternalAccount).toHaveBeenCalledWith(
        'cust_1',
        expect.objectContaining({
          currency: 'gbp',
          account_type: 'gb',
          account: { sort_code: '200000', account_number: '12345678' },
        }),
        '550e8400-e29b-41d4-a716-446655440030',
      );
    });

    it('maps EUR SEPA business external account with iban and businessName', async () => {
      bridgeCreateExternalAccount.mockResolvedValueOnce({
        id: 'ext_eur_1',
        currency: 'eur',
        active: true,
        bank_name: 'ING',
        account_owner_name: 'Acme Foundation',
        last_4: null,
      });

      const provider = createBridgeKycProvider();
      await provider.registerExternalAccount({
        customerId: 'cust_1',
        railKey: 'eur_sepa',
        bankName: 'ING',
        accountName: 'Operating',
        accountOwnerName: 'Acme Foundation',
        accountOwnerType: 'business',
        businessName: 'Acme Foundation GmbH',
        iban: 'DE89370400440532013000',
        address: {
          street_line_1: 'Hauptstraße 1',
          city: 'Berlin',
          postal_code: '10115',
          country: 'DEU',
        },
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440031',
      });

      expect(bridgeCreateExternalAccount).toHaveBeenCalledWith(
        'cust_1',
        expect.objectContaining({
          currency: 'eur',
          account_type: 'iban',
          account_owner_type: 'business',
          business_name: 'Acme Foundation GmbH',
          iban: expect.objectContaining({
            account_number: 'DE89370400440532013000',
            country: 'DEU',
          }),
        }),
        '550e8400-e29b-41d4-a716-446655440031',
      );
    });

    it('maps EUR SEPA individual account with first_name and last_name', async () => {
      bridgeCreateExternalAccount.mockResolvedValueOnce({
        id: 'ext_eur_2',
        currency: 'eur',
        active: true,
        bank_name: 'BNP Paribas',
        account_owner_name: 'Jane Doe',
        last_4: null,
      });

      const provider = createBridgeKycProvider();
      await provider.registerExternalAccount({
        customerId: 'cust_1',
        railKey: 'eur_sepa',
        bankName: 'BNP Paribas',
        accountName: 'Personal',
        accountOwnerName: 'Jane Doe',
        accountOwnerType: 'individual',
        firstName: 'Jane',
        lastName: 'Doe',
        iban: 'FR7630006000011234567890189',
        address: {
          street_line_1: '1 Rue de la Paix',
          city: 'Paris',
          postal_code: '75001',
          country: 'FRA',
        },
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440032',
      });

      expect(bridgeCreateExternalAccount).toHaveBeenCalledWith(
        'cust_1',
        expect.objectContaining({
          account_type: 'iban',
          account_owner_type: 'individual',
          first_name: 'Jane',
          last_name: 'Doe',
        }),
        '550e8400-e29b-41d4-a716-446655440032',
      );
    });
  });

  describe('createLiquidationAddress', () => {
    beforeEach(() => {
      bridgeCreateLiquidationAddress.mockResolvedValue({
        id: 'la_1',
        chain: 'base',
        currency: 'usdc',
        address: '0xliquidation',
        external_account_id: 'ext_1',
        destination_payment_rail: 'ach',
        destination_currency: 'usd',
        state: 'active',
      });
    });

    it('creates liquidation address linked to external account', async () => {
      const provider = createBridgeKycProvider();
      const result = await provider.createLiquidationAddress({
        customerId: 'cust_1',
        externalAccountId: 'ext_1',
        sourceCurrency: 'usdc',
        destinationPaymentRail: 'ach',
        destinationCurrency: 'usd',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440021',
      });

      expect(bridgeCreateLiquidationAddress).toHaveBeenCalledWith(
        'cust_1',
        {
          chain: 'base',
          currency: 'usdc',
          external_account_id: 'ext_1',
          destination_payment_rail: 'ach',
          destination_currency: 'usd',
        },
        '550e8400-e29b-41d4-a716-446655440021',
      );
      expect(result.evmAddress).toBe('0xliquidation');
      expect(result.state).toBe('active');
    });
  });
});
