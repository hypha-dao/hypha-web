const IBAN_ALPHA2_TO_ALPHA3: Record<string, string> = {
  AD: 'AND',
  AT: 'AUT',
  BE: 'BEL',
  BG: 'BGR',
  CH: 'CHE',
  CY: 'CYP',
  CZ: 'CZE',
  DE: 'DEU',
  DK: 'DNK',
  EE: 'EST',
  ES: 'ESP',
  FI: 'FIN',
  FR: 'FRA',
  GB: 'GBR',
  GI: 'GIB',
  GR: 'GRC',
  HR: 'HRV',
  HU: 'HUN',
  IE: 'IRL',
  IS: 'ISL',
  IT: 'ITA',
  LI: 'LIE',
  LT: 'LTU',
  LU: 'LUX',
  LV: 'LVA',
  MC: 'MCO',
  MT: 'MLT',
  NL: 'NLD',
  NO: 'NOR',
  PL: 'POL',
  PT: 'PRT',
  RO: 'ROU',
  SE: 'SWE',
  SI: 'SVN',
  SK: 'SVK',
  SM: 'SMR',
  VA: 'VAT',
};

import {
  bridgeCreateCustomer,
  bridgeCreateExternalAccount,
  bridgeCreateLiquidationAddress,
  bridgeCreateTosLink,
  bridgeCreateTransfer,
  bridgeCreateVirtualAccount,
  bridgeFindCustomerByEmail,
  type BridgeCreateCustomerRequest,
  type BridgeCreateExternalAccountRequest,
  type BridgeCreateLiquidationAddressRequest,
  type BridgeCreateTransferRequest,
} from '../../../../common/server/bridge-client';
import {
  BRIDGE_LIQUIDATION_SOURCE_CHAIN,
  getPaymentRailForCurrency,
  resolveBankPayoutRail,
} from '../../../constants';
import { BRIDGE_DEFAULT_DESTINATION_CURRENCY } from '../../../bridge-destination-currencies';
import type {
  BankKycProvider,
  CreateCustomerInput,
  CreateCustomerResult,
  CreateLiquidationAddressInput,
  CreateLiquidationAddressResult,
  CreateTransferInput,
  CreateTransferResult,
  ProvisionVirtualAccountInput,
  ProvisionVirtualAccountResult,
  RegisterExternalAccountInput,
  RegisterExternalAccountResult,
} from '../types';
import { resolveBridgeKycEndorsements } from './endorsements';

// Latin-1 letters only: Bridge requires transliterated_first_name / transliterated_last_name for
// any other script, so such names are left to Bridge's hosted form instead.
const NAME_PART =
  /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF'.-]*$/;

/**
 * An individual's name is sent only when the legal name is exactly two plain words (first, last).
 * Anything else (three words, initials, a single word) could be split wrongly, so Bridge's own form
 * collects it instead.
 */
export function splitIndividualName(
  legalName: string,
): { first_name: string; last_name: string } | null {
  const parts = legalName.trim().split(/\s+/);
  if (parts.length !== 2) {
    return null;
  }
  const [first, last] = parts as [string, string];
  const letters = (value: string) => value.replace(/[^\p{L}]/gu, '').length;
  if (
    !NAME_PART.test(first) ||
    !NAME_PART.test(last) ||
    letters(first) < 2 ||
    letters(last) < 2
  ) {
    return null;
  }
  return { first_name: first, last_name: last };
}

function toBridgeCreateCustomerBody(
  input: CreateCustomerInput,
): BridgeCreateCustomerRequest {
  const body: BridgeCreateCustomerRequest = {
    type: input.entityType,
    signed_agreement_id: input.signedAgreementId,
    email: input.contactEmail,
    endorsements: resolveBridgeKycEndorsements(input.endorsements),
  };

  if (input.entityType === 'business') {
    body.business_legal_name = input.legalName;
  } else {
    Object.assign(body, splitIndividualName(input.legalName) ?? {});
  }

  return body;
}

function readExternalAccountLast4(
  response: Awaited<ReturnType<typeof bridgeCreateExternalAccount>>,
): string | null {
  if (typeof response.last_4 === 'string') {
    return response.last_4;
  }
  const nested = response.account?.last_4;
  return typeof nested === 'string' ? nested : null;
}

function toBridgeExternalAccountBody(
  input: RegisterExternalAccountInput,
): BridgeCreateExternalAccountRequest {
  const rail = resolveBankPayoutRail(input.railKey);
  if (!rail) {
    throw new Error(`Unsupported payout rail: ${input.railKey}`);
  }

  const destinationCurrency =
    input.destinationCurrency?.toLowerCase() ?? rail.destinationCurrency;

  const { subdivision, ...restAddress } = input.address;
  const body: BridgeCreateExternalAccountRequest = {
    currency: destinationCurrency,
    account_type: rail.externalAccountType,
    bank_name: input.bankName,
    account_name: input.accountName,
    account_owner_name: input.accountOwnerName,
    address: {
      ...restAddress,
      ...(subdivision ? { state: subdivision } : {}),
    },
  };

  // US ACH/Wire only accepts account_owner_name — no owner-type fields in the schema
  if (rail.externalAccountType !== 'us') {
    if (input.accountOwnerType) {
      body.account_owner_type = input.accountOwnerType;
    }
    if (input.accountOwnerType === 'business' && input.businessName) {
      body.business_name = input.businessName;
    }
    if (input.accountOwnerType === 'individual') {
      if (input.firstName) body.first_name = input.firstName;
      if (input.lastName) body.last_name = input.lastName;
    }
  }

  if (rail.externalAccountType === 'us') {
    body.account = {
      routing_number: input.routingNumber,
      account_number: input.accountNumber,
      checking_or_savings: input.checkingOrSavings ?? 'checking',
    };
  } else if (rail.externalAccountType === 'iban') {
    const ibanAlpha2 = input.iban!.replace(/\s/g, '').toUpperCase().slice(0, 2);
    const ibanAlpha3 = IBAN_ALPHA2_TO_ALPHA3[ibanAlpha2];
    if (!ibanAlpha3) {
      throw new Error(`Unsupported IBAN country prefix: ${ibanAlpha2}`);
    }
    body.iban = {
      account_number: input.iban!,
      ...(input.bic ? { bic: input.bic } : {}),
      country: ibanAlpha3,
    };
  } else if (rail.externalAccountType === 'gb') {
    body.account = {
      sort_code: (input.sortCode ?? '').replace(/\D/g, ''),
      account_number: input.accountNumber,
    };
  } else if (rail.externalAccountType === 'swift') {
    const isIban = input.swiftAccountFormat !== 'other';

    let swiftAccount:
      | { account_number: string; bic?: string; country: string }
      | { account_number: string; bic: string };
    if (isIban) {
      if (!input.swiftIbanCountry) {
        throw new Error('Missing SWIFT IBAN account country');
      }
      swiftAccount = {
        account_number: input.iban!.replace(/\s/g, '').toUpperCase(),
        ...(input.bic ? { bic: input.bic.toUpperCase() } : {}),
        country: input.swiftIbanCountry,
      };
    } else {
      swiftAccount = {
        account_number: input.accountNumber!,
        bic: input.bic!.toUpperCase(),
      };
    }

    body.swift = {
      account: swiftAccount,
      address: {
        street_line_1: input.swiftBankAddress!.street_line_1,
        city: input.swiftBankAddress!.city,
        country: input.swiftBankAddress!.country,
        ...(input.swiftBankAddress!.postal_code
          ? { postal_code: input.swiftBankAddress!.postal_code }
          : {}),
        ...(input.swiftBankAddress!.state
          ? { state: input.swiftBankAddress!.state }
          : {}),
      },
      category: input.swiftCategory!,
      purpose_of_funds: input.swiftPurposeOfFunds!,
      short_business_description: input.swiftBusinessDescription!,
    };
  }

  return body;
}

export function createBridgeKycProvider(): BankKycProvider {
  return {
    provider: 'bridge',
    async createTosLink({ redirectUri }) {
      return bridgeCreateTosLink({ redirectUri });
    },
    async createCustomer(
      input: CreateCustomerInput,
    ): Promise<CreateCustomerResult> {
      const result = await bridgeCreateCustomer(
        toBridgeCreateCustomerBody(input),
        input.idempotencyKey,
      );

      if (result.kind === 'invalid_agreement') {
        return { kind: 'invalid_agreement' };
      }

      if (result.kind === 'created') {
        return { kind: 'created', providerCustomerId: result.customer.id };
      }

      // The email already belongs to a Bridge customer. Ownership of the email is already proven
      // (the contact clicked the confirmation link), so link that customer instead of failing.
      // The lookup may match the email exactly as stored, so retry lowercased if needed.
      const email = input.contactEmail.trim();
      const lowered = email.toLowerCase();
      const existing =
        (await bridgeFindCustomerByEmail(email)) ??
        (lowered !== email ? await bridgeFindCustomerByEmail(lowered) : null);
      // A space (business) must never be tied to a person's individual customer, or the reverse.
      if (!existing || existing.type !== input.entityType) {
        return { kind: 'email_in_use' };
      }
      return { kind: 'linked_existing', providerCustomerId: existing.id };
    },
    async provisionVirtualAccount(
      input: ProvisionVirtualAccountInput,
    ): Promise<ProvisionVirtualAccountResult> {
      const paymentRail = getPaymentRailForCurrency(input.currency);
      if (!paymentRail) {
        throw new Error(
          `Unsupported virtual account currency: ${input.currency}`,
        );
      }

      const destinationCurrency =
        input.destinationCurrency ?? BRIDGE_DEFAULT_DESTINATION_CURRENCY;

      const response = await bridgeCreateVirtualAccount(
        input.customerId,
        {
          source: { currency: input.currency },
          destination: {
            payment_rail: 'base',
            currency: destinationCurrency,
            address: input.destinationAddress,
          },
        },
        input.idempotencyKey,
      );

      const instructions = response.source_deposit_instructions;
      const currency =
        response.source?.currency ??
        (typeof instructions.currency === 'string'
          ? instructions.currency
          : input.currency);

      const paymentRails = instructions.payment_rails;
      const responseRail =
        response.source?.payment_rail ??
        (Array.isArray(paymentRails) && typeof paymentRails[0] === 'string'
          ? paymentRails[0]
          : paymentRail);

      const destinationAddress =
        typeof response.destination?.address === 'string'
          ? response.destination.address
          : input.destinationAddress;

      return {
        providerVirtualAccountId: response.id,
        currency,
        paymentRail: responseRail,
        depositInstructions: instructions,
        status: response.status,
        developerFeePercent: response.developer_fee_percent ?? null,
        destination: {
          currency: response.destination?.currency ?? 'usdc',
          paymentRail: response.destination?.payment_rail ?? 'base',
          address: destinationAddress,
        },
      };
    },
    async createTransfer(
      input: CreateTransferInput,
    ): Promise<CreateTransferResult> {
      const destinationCurrency =
        input.destinationCurrency ?? BRIDGE_DEFAULT_DESTINATION_CURRENCY;

      const body: BridgeCreateTransferRequest = {
        on_behalf_of: input.customerId,
        source: {
          payment_rail: input.paymentRail,
          currency: input.currency,
        },
        destination: {
          payment_rail: 'base',
          currency: destinationCurrency,
          to_address: input.destinationAddress,
        },
      };

      if (input.amount) {
        body.amount = input.amount;
        body.developer_fee = '0.0';
      } else {
        body.features = { flexible_amount: true };
        body.developer_fee_percent = '0.0';
      }

      const response = await bridgeCreateTransfer(body, input.idempotencyKey);
      const instructions = response.source_deposit_instructions;
      const depositMessage =
        typeof instructions.deposit_message === 'string'
          ? instructions.deposit_message
          : '';

      if (!depositMessage) {
        throw new Error(
          'Bridge transfer response missing deposit_message in source_deposit_instructions',
        );
      }

      const currency =
        response.source?.currency ??
        (typeof instructions.currency === 'string'
          ? instructions.currency
          : input.currency);

      const paymentRail =
        response.source?.payment_rail ??
        (typeof instructions.payment_rail === 'string'
          ? instructions.payment_rail
          : input.paymentRail);

      const amount =
        response.amount ??
        (typeof instructions.amount === 'string' ? instructions.amount : null);

      const destinationAddress =
        response.destination?.to_address ?? input.destinationAddress;

      return {
        providerTransferId: response.id,
        currency,
        paymentRail,
        amount: amount ?? input.amount ?? null,
        depositMessage,
        depositInstructions: instructions,
        status: response.state,
        developerFeePercent:
          typeof response.developer_fee_percent === 'string'
            ? response.developer_fee_percent
            : typeof response.developer_fee === 'string'
            ? response.developer_fee
            : null,
        destination: {
          currency: response.destination?.currency ?? 'usdc',
          paymentRail: response.destination?.payment_rail ?? 'base',
          address: destinationAddress,
        },
      };
    },
    async registerExternalAccount(
      input: RegisterExternalAccountInput,
    ): Promise<RegisterExternalAccountResult> {
      const rail = resolveBankPayoutRail(input.railKey);
      if (!rail) {
        throw new Error(`Unsupported payout rail: ${input.railKey}`);
      }

      const body = toBridgeExternalAccountBody(input);
      const response = await bridgeCreateExternalAccount(
        input.customerId,
        body,
        input.idempotencyKey,
      );

      const destinationCurrency =
        input.destinationCurrency?.toLowerCase() ?? rail.destinationCurrency;

      return {
        providerExternalAccountId: response.id,
        currency: response.currency?.toLowerCase() ?? destinationCurrency,
        paymentRail: rail.destinationPaymentRail,
        active: response.active ?? true,
        accountLast4:
          readExternalAccountLast4(response) ??
          (input.iban ? input.iban.replace(/\s/g, '').slice(-4) : null),
        checkingOrSavings: response.account?.checking_or_savings ?? null,
        accountName: response.account_name ?? input.accountName,
        bankName: response.bank_name ?? input.bankName,
        accountOwnerName: response.account_owner_name ?? input.accountOwnerName,
      };
    },
    async createLiquidationAddress(
      input: CreateLiquidationAddressInput,
    ): Promise<CreateLiquidationAddressResult> {
      const body: BridgeCreateLiquidationAddressRequest = {
        chain: BRIDGE_LIQUIDATION_SOURCE_CHAIN,
        currency: input.sourceCurrency.toLowerCase(),
        external_account_id: input.externalAccountId,
        destination_payment_rail: input.destinationPaymentRail,
        destination_currency: input.destinationCurrency.toLowerCase(),
      };

      if (input.wireMessage) {
        body.destination_wire_message = input.wireMessage;
      }

      const response = await bridgeCreateLiquidationAddress(
        input.customerId,
        body,
        input.idempotencyKey,
      );

      return {
        providerLiquidationAddressId: response.id,
        evmAddress: response.address,
        sourceCurrency: response.currency.toLowerCase(),
        sourceChain: response.chain,
        destinationPaymentRail:
          response.destination_payment_rail ?? input.destinationPaymentRail,
        destinationCurrency:
          response.destination_currency?.toLowerCase() ??
          input.destinationCurrency.toLowerCase(),
        state: response.state ?? 'active',
      };
    },
  };
}
