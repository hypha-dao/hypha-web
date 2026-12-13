import type { BankEntityType, BankProvider } from '../../types';

export type CreateCustomerInput = {
  entityType: BankEntityType;
  legalName: string;
  contactEmail: string;
  /** Single use: the id Bridge hands back after the contact accepts the terms. */
  signedAgreementId: string;
  /** Must change whenever `signedAgreementId` does (a different body under one key is rejected). */
  idempotencyKey: string;
  endorsements?: string[];
};

export type CreateCustomerResult =
  | { kind: 'created'; providerCustomerId: string }
  /** The email already belonged to a Bridge customer; that customer is linked. */
  | { kind: 'linked_existing'; providerCustomerId: string }
  | { kind: 'invalid_agreement' }
  /**
   * Bridge already has a customer with this email that cannot be linked: it is the other type
   * (individual vs business), or Bridge's email lookup did not find it.
   */
  | { kind: 'email_in_use' };

export type ProvisionVirtualAccountInput = {
  customerId: string;
  currency: string;
  destinationAddress: string;
  destinationCurrency?: string;
  idempotencyKey: string;
};

export type ProvisionVirtualAccountResult = {
  providerVirtualAccountId: string;
  currency: string;
  paymentRail: string;
  depositInstructions: Record<string, unknown>;
  status: string;
  developerFeePercent?: string | null;
  destination?: {
    currency: string;
    paymentRail: string;
    address: string;
  };
};

export type CreateTransferInput = {
  customerId: string;
  currency: string;
  paymentRail: string;
  destinationAddress: string;
  destinationCurrency?: string;
  amount?: string;
  idempotencyKey: string;
};

export type CreateTransferResult = {
  providerTransferId: string;
  currency: string;
  paymentRail: string;
  amount: string | null;
  depositMessage: string;
  depositInstructions: Record<string, unknown>;
  status: string;
  developerFeePercent?: string | null;
  destination?: {
    currency: string;
    paymentRail: string;
    address: string;
  };
};

export interface BankKycProvider {
  readonly provider: BankProvider;
  /** A fresh Bridge terms-of-service page. Bridge appends `signed_agreement_id` to `redirectUri`. */
  createTosLink(input: { redirectUri: string }): Promise<{ url: string }>;
  createCustomer(input: CreateCustomerInput): Promise<CreateCustomerResult>;
  provisionVirtualAccount(
    input: ProvisionVirtualAccountInput,
  ): Promise<ProvisionVirtualAccountResult>;
  createTransfer(input: CreateTransferInput): Promise<CreateTransferResult>;
  registerExternalAccount(
    input: RegisterExternalAccountInput,
  ): Promise<RegisterExternalAccountResult>;
  createLiquidationAddress(
    input: CreateLiquidationAddressInput,
  ): Promise<CreateLiquidationAddressResult>;
}

export type RegisterExternalAccountInput = {
  customerId: string;
  railKey: string;
  bankName: string;
  accountName: string;
  accountOwnerName: string;
  accountOwnerType?: 'business' | 'individual';
  firstName?: string;
  lastName?: string;
  businessName?: string;
  routingNumber?: string;
  accountNumber?: string;
  checkingOrSavings?: 'checking' | 'savings';
  iban?: string;
  bic?: string;
  sortCode?: string;
  destinationCurrency?: string;
  // SWIFT-specific fields
  swiftAccountFormat?: 'iban' | 'other';
  swiftIbanCountry?: string;
  swiftBankAddress?: {
    street_line_1: string;
    city: string;
    postal_code?: string;
    country: string;
    state?: string;
  };
  swiftCategory?: string;
  swiftPurposeOfFunds?: string[];
  swiftBusinessDescription?: string;
  address: {
    street_line_1: string;
    street_line_2?: string;
    city: string;
    subdivision?: string;
    postal_code: string;
    country: string;
  };
  idempotencyKey: string;
};

export type RegisterExternalAccountResult = {
  providerExternalAccountId: string;
  currency: string;
  paymentRail: string;
  active: boolean;
  accountLast4: string | null;
  checkingOrSavings: string | null;
  accountName: string | null;
  bankName: string | null;
  accountOwnerName: string | null;
};

export type CreateLiquidationAddressInput = {
  customerId: string;
  externalAccountId: string;
  sourceCurrency: string;
  destinationPaymentRail: string;
  destinationCurrency: string;
  wireMessage?: string;
  idempotencyKey: string;
};

export type CreateLiquidationAddressResult = {
  providerLiquidationAddressId: string;
  evmAddress: string;
  sourceCurrency: string;
  sourceChain: string;
  destinationPaymentRail: string;
  destinationCurrency: string;
  state: string;
};
