import 'server-only';

import {
  bridgeGetCustomer,
  bridgeListLiquidationAddresses,
  bridgeListVirtualAccounts,
  type BridgeGetCustomerResponse,
} from '../../../../common/server/bridge-client';
import type { BankCustomer } from '@hypha-platform/storage-postgres';
import {
  BANK_CURRENCY_TO_ENDORSEMENT,
  BANK_TRANSFER_CORRIDORS,
  BANK_VIRTUAL_ACCOUNT_CURRENCIES,
  BRIDGE_LIQUIDATION_SOURCE_CHAIN,
  getPaymentRailForCurrency,
  type BankTransferCorridorKey,
  type BankVirtualAccountCurrency,
} from '../../../constants';
import { BRIDGE_DEFAULT_DESTINATION_CURRENCY } from '../../../bridge-destination-currencies';
import {
  isBridgeEndorsementApproved,
  parseBridgeCustomerEndorsements,
  parseBridgeEndorsementRejections,
} from '../../bridge-customer-endorsements';
import {
  fetchBridgeCustomerSnapshot,
  isBridgeKycComplete,
  isBridgeKycProcedureNotActionable,
  isBridgeKycProcedureSubmitted,
} from '../../fetch-bridge-customer-snapshot';
import type {
  BankRailOperationalStatus,
  BankRailPublicStatus,
  BankValidationRequirement,
} from '../../../types';
import { BankOnboardingError } from '../../errors';

const PENDING_BRIDGE_ENDORSEMENT_STATUSES = new Set([
  'incomplete',
  'not_started',
  'under_review',
  'awaiting_questionnaire',
  'awaiting_ubo',
  'paused',
]);

export type BankingProviderState = {
  customer: BridgeGetCustomerResponse;
  virtualAccountKeys: Set<string>;
  /** Provisioned `${currency}:${destinationCurrency}` pairs — dedup key for account creation. */
  virtualAccountPairs: Set<string>;
  /** Provisioned `${chain}:${sourceCurrency}:${externalAccountId}` liquidation address pairs. */
  liquidationAddressPairs: Set<string>;
};

function vaKey(currency: string, paymentRail: string): string {
  return `${currency.toLowerCase()}:${paymentRail.toLowerCase()}`;
}

export function vaPairKey(
  currency: string,
  destinationCurrency: string,
): string {
  return `${currency.toLowerCase()}:${destinationCurrency.toLowerCase()}`;
}

export function laPairKey(
  chain: string,
  sourceCurrency: string,
  externalAccountId: string,
): string {
  return `${chain.toLowerCase()}:${sourceCurrency.toLowerCase()}:${externalAccountId}`;
}

export async function loadBankingProviderState(
  customer: BankCustomer,
): Promise<BankingProviderState> {
  const customerId = customer.providerCustomerId;
  if (!customerId) {
    // Should not happen: callers only reach here for a row whose Bridge customer exists
    // (#2288 — a pending-confirmation row is handled upstream, before this is called).
    throw new BankOnboardingError(
      'Bank customer has no Bridge customer yet.',
      422,
    );
  }

  const bridgeCustomer = await bridgeGetCustomer(customerId);

  const virtualAccountKeys = new Set<string>();
  const virtualAccountPairs = new Set<string>();
  const liquidationAddressPairs = new Set<string>();
  {
    const listed = await bridgeListVirtualAccounts(customerId, { limit: 100 });
    for (const account of listed.data) {
      const currency =
        account.source?.currency ??
        (typeof account.source_deposit_instructions.currency === 'string'
          ? account.source_deposit_instructions.currency
          : '');
      const paymentRails = account.source_deposit_instructions.payment_rails;
      const rail =
        account.source?.payment_rail ??
        (Array.isArray(paymentRails) && typeof paymentRails[0] === 'string'
          ? paymentRails[0]
          : getPaymentRailForCurrency(currency) ?? '');
      if (currency && rail) {
        virtualAccountKeys.add(vaKey(currency, rail));
      }
      if (currency) {
        const destinationCurrency =
          account.destination?.currency ?? BRIDGE_DEFAULT_DESTINATION_CURRENCY;
        virtualAccountPairs.add(vaPairKey(currency, destinationCurrency));
      }
    }

    const liquidationListed = await bridgeListLiquidationAddresses(customerId, {
      limit: 100,
    });
    for (const liquidation of liquidationListed.data) {
      if (liquidation.external_account_id) {
        liquidationAddressPairs.add(
          laPairKey(
            liquidation.chain ?? BRIDGE_LIQUIDATION_SOURCE_CHAIN,
            liquidation.currency,
            liquidation.external_account_id,
          ),
        );
      }
    }
  }

  return {
    customer: bridgeCustomer,
    virtualAccountKeys,
    virtualAccountPairs,
    liquidationAddressPairs,
  };
}

/** Public KYC status keeps the vocabulary the UI already speaks: Bridge `active` is shown as `approved`. */
function toPublicKycStatus(status: string | null | undefined): string | null {
  if (!status) {
    return null;
  }
  return isBridgeKycComplete(status) ? 'approved' : status;
}

/**
 * Terms and verification state from the Bridge customer. No link is carried: the action asks the
 * client to request a fresh hosted link on click (links are single use and never stored).
 */
export function buildCustomerValidations(
  customer: Pick<
    BridgeGetCustomerResponse,
    'status' | 'has_accepted_terms_of_service'
  >,
): {
  tos: BankValidationRequirement;
  kyc: BankValidationRequirement;
} {
  const tosAccepted = customer.has_accepted_terms_of_service === true;
  const kycComplete = isBridgeKycComplete(customer.status);

  // The verification form needs the terms first (only reachable for rows created before terms
  // came first); a customer Bridge will not take further is not offered a form either.
  const kycLinkDisabled =
    kycComplete ||
    isBridgeKycProcedureSubmitted(customer.status) ||
    isBridgeKycProcedureNotActionable(customer.status) ||
    !tosAccepted;

  return {
    tos: {
      key: 'tos',
      status: tosAccepted ? 'approved' : 'pending',
      isComplete: tosAccepted,
      action: tosAccepted ? undefined : { type: 'request', kind: 'tos' },
      linkDisabled: tosAccepted,
    },
    kyc: {
      key: 'kyc',
      status: toPublicKycStatus(customer.status),
      isComplete: kycComplete,
      action: kycLinkDisabled ? undefined : { type: 'request', kind: 'kyc' },
      linkDisabled: kycLinkDisabled,
    },
  };
}

function resolveRailOperationalStatus(input: {
  endorsementStatus: string | null;
  enabled: boolean;
  isRejected?: boolean;
}): BankRailOperationalStatus {
  if (!input.enabled) {
    return 'not_requested';
  }

  if (isBridgeEndorsementApproved(input.endorsementStatus)) {
    return 'approved';
  }

  if (input.isRejected) {
    return 'rejected';
  }

  if (
    input.endorsementStatus &&
    PENDING_BRIDGE_ENDORSEMENT_STATUSES.has(input.endorsementStatus)
  ) {
    return 'pending';
  }

  if (input.endorsementStatus) {
    return 'not_approved';
  }

  return 'not_requested';
}

export function buildRailStatuses(input: {
  customer: BankCustomer;
  state: BankingProviderState;
}): BankRailPublicStatus[] {
  const endorsementMap = parseBridgeCustomerEndorsements(
    input.state.customer.endorsements,
  );
  const rejectedEndorsements = parseBridgeEndorsementRejections(
    input.state.customer.endorsements,
  );

  const validations = buildCustomerValidations(input.state.customer);
  const enabledSet = new Set(
    (input.customer.requestedRails ?? []).map((r) => r.toLowerCase()),
  );

  const rails: BankRailPublicStatus[] = [];

  for (const currency of BANK_VIRTUAL_ACCOUNT_CURRENCIES) {
    const endorsement =
      BANK_CURRENCY_TO_ENDORSEMENT[currency as BankVirtualAccountCurrency];
    const paymentRail = getPaymentRailForCurrency(currency) ?? endorsement;
    const endorsementStatus = endorsementMap.get(endorsement) ?? null;
    const hasVirtualAccount = input.state.virtualAccountKeys.has(
      vaKey(currency, paymentRail),
    );
    const enabled = enabledSet.has(currency.toLowerCase());

    const operationalStatus = resolveRailOperationalStatus({
      endorsementStatus,
      enabled,
      isRejected: rejectedEndorsements.has(endorsement),
    });

    const needsAction =
      operationalStatus === 'not_approved' || operationalStatus === 'pending';

    rails.push({
      railKey: currency,
      currency,
      paymentRail,
      endorsement,
      endorsementStatus,
      operationalStatus,
      hasVirtualAccount,
      validation: {
        key: endorsement,
        status: endorsementStatus,
        isComplete: operationalStatus === 'approved',
        action:
          needsAction && validations.kyc.action
            ? validations.kyc.action
            : undefined,
        linkDisabled: !needsAction,
      },
    });
  }

  for (const corridorKey of Object.keys(
    BANK_TRANSFER_CORRIDORS,
  ) as BankTransferCorridorKey[]) {
    const corridor = BANK_TRANSFER_CORRIDORS[corridorKey];
    if (
      rails.some(
        (r) =>
          r.currency === corridor.currency &&
          r.paymentRail === corridor.paymentRail,
      )
    ) {
      continue;
    }

    const endorsement =
      BANK_CURRENCY_TO_ENDORSEMENT[
        corridor.currency as BankVirtualAccountCurrency
      ];
    const endorsementStatus = endorsementMap.get(endorsement) ?? null;
    const enabled = enabledSet.has(corridor.currency.toLowerCase());
    const operationalStatus = resolveRailOperationalStatus({
      endorsementStatus,
      enabled,
      isRejected: rejectedEndorsements.has(endorsement),
    });

    const corridorNeedsAction =
      operationalStatus === 'not_approved' || operationalStatus === 'pending';

    rails.push({
      railKey: corridorKey,
      currency: corridor.currency,
      paymentRail: corridor.paymentRail,
      endorsement,
      endorsementStatus,
      operationalStatus,
      hasVirtualAccount: false,
      validation: {
        key: corridorKey,
        status: endorsementStatus,
        isComplete: operationalStatus === 'approved',
        action: corridorNeedsAction ? validations.kyc.action : undefined,
        linkDisabled: !corridorNeedsAction,
      },
    });
  }

  return rails;
}

export async function resolveCustomerApproved(
  customer: BankCustomer,
): Promise<boolean> {
  const live = await fetchBridgeCustomerSnapshot(customer);
  return Boolean(live?.isKycApproved && live?.isTosApproved);
}
