import 'server-only';

import { bridgeGetCustomer } from '../../common/server/bridge-client';
import type { BankCustomer } from '@hypha-platform/storage-postgres';

/**
 * Customer `status` values (Bridge Customers API) and what we do with them.
 * `active` replaces the `approved` of the old kyc_link record.
 */
const KYC_COMPLETE_STATUS = 'active';

/** Submitted and waiting on Bridge: the form must not be opened again. */
const KYC_SUBMITTED_STATUSES = new Set(['under_review', 'paused']);

/** Not actionable from our side (no form to open). Unknown statuses count as "not complete". */
const KYC_NOT_ACTIONABLE_STATUSES = new Set([
  'rejected',
  'offboarded',
  'deposits_restricted',
]);

export type BridgeCustomerSnapshot = {
  /** Bridge customer `status` (`active` when KYC is complete). */
  customerStatus: string;
  hasAcceptedTerms: boolean;
  isKycApproved: boolean;
  isTosApproved: boolean;
  providerCustomerId: string;
};

export function isBridgeKycComplete(status: string | null | undefined) {
  return status === KYC_COMPLETE_STATUS;
}

/** Terms accepted. Comes from the customer flag, not the `terms_of_service_v1` requirement. */
export function toBridgeCustomerSnapshot(customer: {
  id: string;
  status?: string;
  has_accepted_terms_of_service?: boolean;
}): BridgeCustomerSnapshot {
  const hasAcceptedTerms = customer.has_accepted_terms_of_service === true;
  return {
    customerStatus: customer.status ?? 'not_started',
    hasAcceptedTerms,
    isKycApproved: isBridgeKycComplete(customer.status),
    isTosApproved: hasAcceptedTerms,
    providerCustomerId: customer.id,
  };
}

export async function fetchBridgeCustomerSnapshot(
  customer: Pick<BankCustomer, 'providerCustomerId'>,
): Promise<BridgeCustomerSnapshot | null> {
  if (!customer.providerCustomerId) {
    return null;
  }

  return toBridgeCustomerSnapshot(
    await bridgeGetCustomer(customer.providerCustomerId),
  );
}

/**
 * True when Bridge indicates the form is done or in review, so the link should not be re-opened
 * (complete, `under_review`, `awaiting_*`, `paused`).
 */
export function isBridgeKycProcedureSubmitted(
  status: string | null | undefined,
): boolean {
  if (!status) {
    return false;
  }
  return (
    isBridgeKycComplete(status) ||
    KYC_SUBMITTED_STATUSES.has(status) ||
    status.startsWith('awaiting_')
  );
}

/** `rejected`, `offboarded`, `deposits_restricted`: the form cannot help, so no link is offered. */
export function isBridgeKycProcedureNotActionable(
  status: string | null | undefined,
): boolean {
  return Boolean(status && KYC_NOT_ACTIONABLE_STATUSES.has(status));
}
